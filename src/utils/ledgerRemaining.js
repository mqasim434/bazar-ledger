import { roundMoney } from './calculations';

/**
 * Attach running client udhar `remaining` after each ledger row.
 * Rows should include: kind ('sale'|'credit'|'cash'|'recovery'|'return'), amount, status,
 * and for sales either paymentType or kind that distinguishes credit vs cash.
 *
 * Credit sale / unpaid credit → +amount
 * Recovery (not rejected) → −amount
 * Confirmed/settled credit return with refund → −amount
 * Cash sale / rejected recovery → no balance change
 *
 * Returns rows in the same order as input, with `remaining` set.
 * Chronology uses ascending date then id; display order is preserved from `rows`.
 */
export function withRunningClientRemaining(rows, { paymentTypeOf } = {}) {
  if (!rows?.length) return rows || [];

  const sorted = [...rows].sort((a, b) => {
    const byDate = String(a.date || '').localeCompare(String(b.date || ''));
    if (byDate) return byDate;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  let bal = 0;
  const remainingById = new Map();

  for (const r of sorted) {
    const delta = clientBalanceDelta(r, paymentTypeOf);
    bal = roundMoney(bal + delta);
    remainingById.set(r.id, bal);
  }

  return rows.map((r) => ({
    ...r,
    remaining: remainingById.has(r.id) ? remainingById.get(r.id) : null,
  }));
}

function clientBalanceDelta(r, paymentTypeOf) {
  const status = r.status;
  if (status === 'rejected' || status === 'void') return 0;

  const kind = r.kind;
  const pay =
    typeof paymentTypeOf === 'function'
      ? paymentTypeOf(r)
      : r.paymentType || r.payLabel || r.raw?.paymentType;

  if (kind === 'sale' || kind === 'credit' || kind === 'cash') {
    const isCredit =
      kind === 'credit' ||
      pay === 'credit' ||
      (kind === 'sale' && pay === 'credit');
    // Cash sale does not change udhar; rejected cash-sale bank also no udhar change.
    if (!isCredit) return 0;
    if (status === 'rejected') return 0;
    return Number(r.amount || 0);
  }

  if (kind === 'recovery') {
    if (status === 'rejected') return 0;
    return -Number(r.amount || 0);
  }

  if (kind === 'return') {
    // Only confirmed returns that refund credit affect balance (refundAmount > 0).
    if (status && status !== 'confirmed' && status !== 'approved') return 0;
    return -Number(r.amount || 0);
  }

  return 0;
}

/**
 * When showing a filtered slice, align ending remaining to the client's current balance
 * by shifting the whole running series (so last row matches live balance).
 */
export function alignRemainingToCurrent(rowsWithRemaining, currentBalance) {
  if (!rowsWithRemaining?.length) return rowsWithRemaining || [];
  const chrono = [...rowsWithRemaining].sort((a, b) => {
    const byDate = String(a.date || '').localeCompare(String(b.date || ''));
    if (byDate) return byDate;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
  const last = chrono[chrono.length - 1];
  if (last?.remaining == null) return rowsWithRemaining;
  const shift = roundMoney(Number(currentBalance || 0) - Number(last.remaining || 0));
  if (!shift) return rowsWithRemaining;
  return rowsWithRemaining.map((r) => ({
    ...r,
    remaining: r.remaining == null ? null : roundMoney(Number(r.remaining) + shift),
  }));
}
