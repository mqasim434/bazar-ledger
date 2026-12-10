import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { requireDb } from '../../config/firebase';

const REF = () => doc(requireDb(), 'settings', 'expenseCategories');

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Fuel',
  'Rent',
  'Utilities',
  'Wages',
  'Packing',
  'Transport',
  'Misc',
];

export async function getExpenseCategories() {
  const snap = await getDoc(REF());
  if (!snap.exists()) return [...DEFAULT_EXPENSE_CATEGORIES];
  const names = snap.data()?.names;
  if (!Array.isArray(names) || names.length === 0) return [...DEFAULT_EXPENSE_CATEGORIES];
  return names.map((n) => String(n).trim()).filter(Boolean);
}

export async function saveExpenseCategories(names, updatedBy) {
  const cleaned = [...new Set(names.map((n) => String(n).trim()).filter(Boolean))];
  if (cleaned.length === 0) throw new Error('Keep at least one category.');
  await setDoc(
    REF(),
    {
      names: cleaned,
      updatedBy: updatedBy || null,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  return cleaned;
}

export async function addExpenseCategory(name, updatedBy) {
  const label = String(name || '').trim();
  if (!label) throw new Error('Category name is required.');
  const current = await getExpenseCategories();
  if (current.some((c) => c.toLowerCase() === label.toLowerCase())) {
    return current;
  }
  return saveExpenseCategories([...current, label], updatedBy);
}
