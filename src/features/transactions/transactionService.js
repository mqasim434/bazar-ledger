import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { requireDb } from '../../config/firebase';
import {
  calcDiscountAmount,
  calcGrossAmount,
  calcNetAmount,
  computeSaleFromRates,
  roundMoney,
  roundYards,
} from '../../utils/calculations';
import { docToEntity, docsToEntities } from '../../utils/firestore';
import { readOfficeBalance, writeOfficeBalanceDelta } from '../../utils/officeBalance';
import { salesmanInventoryId } from '../inventory/stockIssueService';

/** Legacy percent-based (kept for older callers). Prefer computeSaleFromRates. */
export function computeSaleAmounts({ yards, ratePerYard, discountPercent, givenRatePerYard }) {
  if (givenRatePerYard != null && givenRatePerYard !== '') {
    return computeSaleFromRates({
      yards,
      givenRatePerYard,
      soldRatePerYard: ratePerYard,
    });
  }
  const grossAmount = calcGrossAmount(yards, ratePerYard);
  const discountAmount = calcDiscountAmount(grossAmount, discountPercent);
  const netAmount = calcNetAmount(grossAmount, discountAmount);
  return { grossAmount, discountAmount, netAmount, discountPercent: Number(discountPercent || 0) };
}

export async function createTransaction(data, createdBy) {
  const yards = roundYards(data.yards);
  if (yards <= 0) throw new Error('Yards must be greater than zero.');
  const amounts = computeSaleAmounts(data);
  const { grossAmount, discountAmount, netAmount } = amounts;
  const discountPercent = Number(amounts.discountPercent || data.discountPercent || 0);
  const givenRate = Number(data.givenRatePerYard ?? data.ratePerYard);
  const soldRate = Number(data.ratePerYard);
  const db = requireDb();
  let createdId = null;

  await runTransaction(db, async (tx) => {
    const clientRef = doc(db, 'clients', data.clientId);
    const salesmanRef = doc(db, 'salesmen', data.salesmanId);
    const invRef = doc(db, 'salesmanInventory', salesmanInventoryId(data.salesmanId, data.itemId));
    const itemRef = doc(db, 'inventory', data.itemId);

    const [clientSnap, salesmanSnap, invSnap, itemSnap] = await Promise.all([
      tx.get(clientRef),
      tx.get(salesmanRef),
      tx.get(invRef),
      tx.get(itemRef),
    ]);

    if (!clientSnap.exists()) throw new Error('Client not found.');
    if (!salesmanSnap.exists()) throw new Error('Salesman not found.');
    if (!invSnap.exists()) throw new Error('This salesman has no stock of that item.');

    const client = clientSnap.data();
    const salesman = salesmanSnap.data();
    const inv = invSnap.data();
    const item = itemSnap.exists()
      ? itemSnap.data()
      : { itemName: inv.itemName, ratePerYard: givenRate };
    const available = Number(inv.yards || 0);
    if (yards > available) {
      throw new Error(`Not enough salesman stock. Available: ${available} yd.`);
    }

    const unitCost = available > 0 ? Number(inv.valueAtCost || 0) / available : 0;
    const valueOut = roundMoney(unitCost * yards);
    const nextInvYards = roundYards(available - yards);
    const nextInvValue = roundMoney(Number(inv.valueAtCost || 0) - valueOut);

    tx.update(invRef, {
      yards: nextInvYards,
      valueAtCost: Math.max(0, nextInvValue),
      updatedAt: serverTimestamp(),
    });
    const isCash = data.paymentType === 'cash';
    const cashMode = data.cashMode === 'bank' ? 'bank' : 'cash';
    const salesmanUpdate = {
      inventoryValue: roundMoney(Number(salesman.inventoryValue || 0) - valueOut),
      totalSales: roundMoney(Number(salesman.totalSales || 0) + netAmount),
      updatedAt: serverTimestamp(),
    };
    // Cash / POS sale money stays with the salesman until office deposit/confirm.
    // Never posts to officeBalances here.
    if (isCash) {
      if (cashMode === 'bank') {
        salesmanUpdate.bankInHand = roundMoney(Number(salesman.bankInHand || 0) + netAmount);
      } else {
        salesmanUpdate.cashInHand = roundMoney(Number(salesman.cashInHand || 0) + netAmount);
      }
    }
    tx.update(salesmanRef, salesmanUpdate);

    const clientUpdate = {
      totalPurchase: roundMoney(Number(client.totalPurchase || 0) + netAmount),
      updatedAt: serverTimestamp(),
    };
    if (data.paymentType === 'credit') {
      clientUpdate.totalCredit = roundMoney(Number(client.totalCredit || 0) + netAmount);
      clientUpdate.balance = roundMoney(Number(client.balance || 0) + netAmount);
    }
    tx.update(clientRef, clientUpdate);

    const txnRef = doc(collection(db, 'transactions'));
    createdId = txnRef.id;
    tx.set(txnRef, {
      clientId: data.clientId,
      clientName: client.shopName,
      salesmanId: data.salesmanId,
      salesmanName: salesman.name,
      itemId: data.itemId,
      itemName: item.itemName || inv.itemName,
      yards,
      givenRatePerYard: givenRate,
      ratePerYard: soldRate,
      discountPercent,
      discountAmount,
      grossAmount,
      netAmount,
      paymentType: data.paymentType,
      cashMode: isCash ? cashMode : null,
      // Bank/POS cash sale awaits office confirm (same idea as bank recovery).
      bankStatus: isCash && cashMode === 'bank' ? 'pending' : null,
      notes: (data.notes || '').trim(),
      date: data.date,
      createdBy: createdBy || null,
      receiptSent: false,
      status: 'active',
      returnedYards: 0,
      createdAt: serverTimestamp(),
    });
  });

  return getTransactionById(createdId);
}

/**
 * Confirm a pending bank/POS cash sale: salesman.bankInHand → office cashInBank.
 * Physical cash sales stay on salesman until recordDeposit().
 */
export async function confirmCashSaleBank(transactionId, confirmedBy) {
  const db = requireDb();
  await runTransaction(db, async (tx) => {
    const txnRef = doc(db, 'transactions', transactionId);
    const txnSnap = await tx.get(txnRef);
    if (!txnSnap.exists()) throw new Error('Sale not found.');
    const txn = txnSnap.data();
    if (txn.paymentType !== 'cash' || txn.cashMode !== 'bank') {
      throw new Error('Only bank/POS cash sales need this confirmation.');
    }
    if (txn.bankStatus === 'confirmed') throw new Error('Already confirmed.');
    if (txn.bankStatus === 'rejected') throw new Error('This sale was rejected.');

    const amount = roundMoney(txn.netAmount);
    const salesmanRef = doc(db, 'salesmen', txn.salesmanId);
    const [salesmanSnap, office] = await Promise.all([
      tx.get(salesmanRef),
      readOfficeBalance(tx, db),
    ]);
    if (!salesmanSnap.exists()) throw new Error('Salesman not found.');
    const salesman = salesmanSnap.data();
    const bank = Number(salesman.bankInHand || 0);
    if (amount > bank + 0.001) {
      throw new Error(`Salesman bank balance (${bank}) is less than this sale.`);
    }
    tx.update(salesmanRef, {
      bankInHand: roundMoney(bank - amount),
      updatedAt: serverTimestamp(),
    });
    writeOfficeBalanceDelta(tx, office, 'cashInBank', amount);
    tx.update(txnRef, {
      bankStatus: 'confirmed',
      bankConfirmedBy: confirmedBy || null,
      bankConfirmedAt: serverTimestamp(),
    });
  });
}

/**
 * Reject a pending bank/POS cash sale:
 * - mark sale as rejected (stays visible on accounts)
 * - reverse salesman bankInHand (payment never cleared)
 * Does not touch office balances (money never reached office).
 * Does not change client udhar (cash sale never hit credit balance).
 */
export async function rejectCashSaleBank(transactionId, reason, rejectedBy) {
  const db = requireDb();
  await runTransaction(db, async (tx) => {
    const txnRef = doc(db, 'transactions', transactionId);
    const txnSnap = await tx.get(txnRef);
    if (!txnSnap.exists()) throw new Error('Sale not found.');
    const txn = txnSnap.data();
    if (txn.paymentType !== 'cash' || txn.cashMode !== 'bank') {
      throw new Error('Only bank/POS cash sales can be rejected this way.');
    }
    if (txn.bankStatus === 'confirmed') {
      throw new Error('Already confirmed — cannot reject.');
    }
    if (txn.bankStatus === 'rejected') throw new Error('Already rejected.');

    const amount = roundMoney(txn.netAmount);
    const salesmanRef = doc(db, 'salesmen', txn.salesmanId);
    const salesmanSnap = await tx.get(salesmanRef);
    if (!salesmanSnap.exists()) throw new Error('Salesman not found.');
    const salesman = salesmanSnap.data();
    const bank = Number(salesman.bankInHand || 0);
    if (amount > bank + 0.001) {
      throw new Error(`Salesman bank balance (${bank}) is less than this sale.`);
    }

    tx.update(salesmanRef, {
      bankInHand: roundMoney(bank - amount),
      updatedAt: serverTimestamp(),
    });
    tx.update(txnRef, {
      bankStatus: 'rejected',
      rejectReason: (reason || '').trim(),
      bankRejectedBy: rejectedBy || null,
      bankRejectedAt: serverTimestamp(),
    });
  });
}

export async function getTransactionById(id) {
  return docToEntity(await getDoc(doc(requireDb(), 'transactions', id)));
}

export async function getTransactions({ clientId, salesmanId } = {}) {
  const col = collection(requireDb(), 'transactions');
  let q = col;
  if (clientId) q = query(col, where('clientId', '==', clientId));
  else if (salesmanId) q = query(col, where('salesmanId', '==', salesmanId));
  return docsToEntities(await getDocs(q));
}

export async function markReceiptSent(id) {
  await updateDoc(doc(requireDb(), 'transactions', id), { receiptSent: true });
}
