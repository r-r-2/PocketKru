// Everything is saved on the phone first; finished workouts wait in an outbox
// until the server confirms it has them.
import type { State } from '../shared/engine';
import type { SessionPayload } from '../shared/session';

// The demo keeps its own keys, so it can never mix with real workouts on the same phone.
let prefix = 'pk.';
export function useStorePrefix(p: string) { prefix = p; }
const key = (name: string) => prefix + name;
const ACTIVE = 'active';
const OUTBOX = 'outbox';
const SUMMARY = 'summary';

function read<T>(name: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key(name));
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(name: string, value: unknown) {
  try {
    localStorage.setItem(key(name), JSON.stringify(value));
  } catch { /* storage full or blocked: the workout keeps running in memory */ }
}

export const loadActive = () => read<State | null>(ACTIVE, null);
export const saveActive = (s: State | null) => (s ? write(ACTIVE, s) : localStorage.removeItem(key(ACTIVE)));

export const outbox = () => read<SessionPayload[]>(OUTBOX, []);
export function queue(p: SessionPayload) {
  const list = outbox().filter(x => x.id !== p.id);
  list.push(p);
  write(OUTBOX, list);
}

/** Sends every waiting workout. Returns how many are still waiting. */
export async function flushOutbox(): Promise<number> {
  const list = outbox();
  const left: SessionPayload[] = [];
  for (const p of list) {
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(p),
      });
      // 4xx means the server will never accept it as is; keep it so nothing is lost
      if (!res.ok) left.push(p);
    } catch {
      left.push(p);
    }
  }
  write(OUTBOX, left);
  return left.length;
}

export interface Summary {
  last: null | {
    local_start: string;
    local_date: string;
    feel: string | null;
    status: string;
    sections: { name: string; full: number; total: number }[];
  };
  aim: string | null;
  days: string[];
}

export async function fetchSummary(planId: string, month: string): Promise<Summary | null> {
  try {
    const res = await fetch(`/api/summary?plan_id=${encodeURIComponent(planId)}&month=${month}`);
    if (!res.ok) throw new Error(String(res.status));
    const s = (await res.json()) as Summary;
    write(SUMMARY, s);
    return s;
  } catch {
    return read<Summary | null>(SUMMARY, null);
  }
}

/** Time-sortable unique id (ULID-style), made on the phone so offline saves never clash. */
export function newId(now = Date.now()): string {
  const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let t = now, time = '';
  for (let i = 0; i < 10; i++) { time = A[t % 32] + time; t = Math.floor(t / 32); }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let rand = '';
  for (const b of bytes) rand += A[b % 32];
  return time + rand;
}

export const seenKey = () => key('seen');
