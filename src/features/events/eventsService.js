import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { requireDb } from '../../config/firebase';
import { docsToEntities } from '../../utils/firestore';
import { todayKey } from '../../utils/formatters';

export async function addEvent(data, createdBy) {
  const title = String(data.title || '').trim();
  if (!title) throw new Error('Title is required.');
  if (!data.date) throw new Error('Date is required.');
  const ref = await addDoc(collection(requireDb(), 'events'), {
    title,
    date: data.date,
    time: (data.time || '').trim(),
    notes: (data.notes || '').trim(),
    done: false,
    createdBy: createdBy || null,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function getEvents() {
  return docsToEntities(await getDocs(collection(requireDb(), 'events')));
}

export async function markEventDone(id, done = true) {
  await updateDoc(doc(requireDb(), 'events', id), {
    done: Boolean(done),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteEvent(id) {
  await deleteDoc(doc(requireDb(), 'events', id));
}

/** Upcoming / overdue incomplete events, soonest first. */
export function sortUpcoming(events, { includeDone = false } = {}) {
  const today = todayKey();
  return [...events]
    .filter((e) => includeDone || !e.done)
    .sort((a, b) => {
      const byDate = String(a.date || '').localeCompare(String(b.date || ''));
      if (byDate) return byDate;
      return String(a.time || '').localeCompare(String(b.time || ''));
    })
    .map((e) => ({
      ...e,
      overdue: !e.done && e.date && e.date < today,
      isToday: e.date === today,
    }));
}
