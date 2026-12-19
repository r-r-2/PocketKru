// Everything is saved on the phone first; finished workouts wait in an outbox
// until the server confirms it has them.
import type { State } from '../shared/engine';
import type { SessionPayload } from '../shared/session';
import type { HistoryMonth, SessionDetail } from '../shared/history';

// The public demo keeps everything in memory only: nothing is written to the visitor's browser,
// so there is nothing to consent to and nothing left behind. A new tab or a reload starts fresh.
let memory: Map<string, string> | null = null;
export function useMemoryOnly() { memory = new Map(); }
const key = (name: string) => 'pk.' + name;
function getRaw(name: string): string | null {
  return memory ? memory.get(name) ?? null : localStorage.getItem(key(name));
}
function setRaw(name: string, value: string) {
  if (memory) memory.set(name, value); else localStorage.setItem(key(name), value);
}
function removeRaw(name: string) {
  if (memory) memory.delete(name); else localStorage.removeItem(key(name));
}
const ACTIVE = 'active';
const OUTBOX = 'outbox';
const SUMMARY = 'summary';

function read<T>(name: string, fallback: T): T {
  try {
    const raw = getRaw(name);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(name: string, value: unknown) {
  try {
    setRaw(name, JSON.stringify(value));
  } catch { /* storage full or blocked: the workout keeps running in memory */ }
}

export const loadActive = () => read<State | null>(ACTIVE, null);
export const saveActive = (s: State | null) => (s ? write(ACTIVE, s) : removeRaw(ACTIVE));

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

/** The last moment the app was seen running, so a closed app resumes paused at that moment. */
export function markSeen(at: number) { try { setRaw('seen', String(at)); } catch { /* ignore */ } }
export function lastSeen(): number { try { return Number(getRaw('seen')) || 0; } catch { return 0; } }

// ------------------------------------------------------------------ history


/** One month of past workouts. Falls back to the last copy seen when offline. */
export async function fetchHistory(month: string): Promise<HistoryMonth | null> {
  try {
    const res = await fetch(`/api/history?month=${month}`);
    if (!res.ok) throw new Error(String(res.status));
    const h = (await res.json()) as HistoryMonth;
    write(`history.${month}`, h);
    return h;
  } catch {
    return read<HistoryMonth | null>(`history.${month}`, null);
  }
}

export async function fetchDetail(id: string): Promise<SessionDetail | null> {
  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error(String(res.status));
    const d = (await res.json()) as SessionDetail;
    write(`detail.${id}`, d);
    return d;
  } catch {
    return read<SessionDetail | null>(`detail.${id}`, null);
  }
}

/** Deletes one workout on the server. Needs a connection: returns false when it could not. */
export async function deleteWorkout(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) return false;
    removeRaw(`detail.${id}`);
    return true;
  } catch {
    return false;
  }
}
