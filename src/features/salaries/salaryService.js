import {
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { requireDb } from '../../config/firebase';
import { roundMoney } from '../../utils/calculations';
import { docsToEntities } from '../../utils/firestore';
import { readOfficeBalance, writeOfficeBalanceDelta } from '../../utils/officeBalance';

/** Record salary payment — deducts from office cash or bank. */
export async function addSalary(data, paidBy) {
  const amount = roundMoney(data.amount);
  if (amount <= 0) throw new Error('Amount must be greater than zero.');
  const personName = String(data.personName || '').trim();
  if (!personName) throw new Error('Person name is required.');
  const source = data.source === 'bank' ? 'bank' : 'cash';
  const db = requireDb();

  await runTransaction(db, async (tx) => {
    const office = await readOfficeBalance(tx, db);
    const field = source === 'bank' ? 'cashInBank' : 'cashInHand';
    const available = Number(office.data[field] || 0);
    if (amount > available) {
      throw new Error(
        `Amount exceeds office ${source === 'bank' ? 'bank' : 'cash'} (${available}).`,
      );
    }
    writeOfficeBalanceDelta(tx, office, field, -amount);
    tx.set(doc(collection(db, 'salaries')), {
      personName,
      role: (data.role || '').trim(),
      amount,
      source,
      periodLabel: (data.periodLabel || '').trim(),
      date: data.date,
      notes: (data.notes || '').trim(),
      paidBy: paidBy || null,
      createdAt: serverTimestamp(),
    });
  });
}

export async function getSalaries() {
  return docsToEntities(await getDocs(collection(requireDb(), 'salaries')));
}
