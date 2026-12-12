import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';
import { api, ApiError } from './api';

/**
 * Sales made without internet are kept on the phone and sent to Pending Sales
 * once the connection is back. The server then prices them and checks stock
 * when an admin acknowledges them, so nothing is billed from stale data.
 */
export interface QueuedNote {
  id: string;
  createdAt: string;
  transcript: string;
  /** Omitted for a voice note recorded offline: it is matched to the catalogue when sent */
  items?: { spokenText: string; medicineId: string | null; qty: number; matchScore?: number | null }[];
}

interface ParsedLine { spokenText: string; qty: number; match: { id: string; score: number } | null }

const KEY = 'ps.offlineQueue';
let listeners: ((n: number) => void)[] = [];

export async function getQueue(): Promise<QueuedNote[]> {
  try { return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]'); } catch { return []; }
}

async function setQueue(q: QueuedNote[]) {
  await AsyncStorage.setItem(KEY, JSON.stringify(q));
  listeners.forEach((l) => l(q.length));
}

export function onQueueChange(fn: (n: number) => void) {
  listeners.push(fn);
  getQueue().then((q) => fn(q.length));
  return () => { listeners = listeners.filter((l) => l !== fn); };
}

export async function enqueue(note: Omit<QueuedNote, 'id' | 'createdAt'>) {
  const q = await getQueue();
  q.push({ ...note, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, createdAt: new Date().toISOString() });
  await setQueue(q);
}

export async function isOnline() {
  const s = await Network.getNetworkStateAsync();
  return !!(s.isConnected && s.isInternetReachable !== false);
}

/** Send everything queued; keeps the ones that fail for a later try */
export async function flushQueue(): Promise<number> {
  const q = await getQueue();
  if (!q.length || !(await isOnline())) return 0;
  const left: QueuedNote[] = [];
  let sent = 0;
  for (const n of q) {
    try {
      const items = n.items?.length ? n.items
        : (await api<ParsedLine[]>('/pending-sales/parse', { body: { text: n.transcript } }))
          .map((l) => ({ spokenText: l.spokenText, medicineId: l.match?.id ?? null, qty: l.qty, matchScore: l.match?.score ?? null }));
      // The note id doubles as the idempotency key: a sync interrupted after the server saved it is not saved twice
      await api('/pending-sales', { idempotencyKey: `offline-${n.id}`, body: { transcript: `${n.transcript} (offline ${new Date(n.createdAt).toLocaleString('en-IN')})`, items } });
      sent += 1;
    } catch (e) {
      // Network trouble: keep it. A validation error would never succeed, so drop it.
      if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) left.push(n);
    }
  }
  await setQueue(left);
  return sent;
}
