// What GET /api/history and GET /api/sessions/:id return, shared by the Worker and the app.

export type RoundResultCode = 'full' | 'most' | 'half' | 'skipped';

export interface HistorySection { name: string; rounds: RoundResultCode[] }

export interface HistoryItem {
  id: string;
  local_start: string;          // 'YYYY-MM-DD HH:MM:SS', the phone's local time at the start
  local_date: string;           // 'YYYY-MM-DD'
  status: string;               // completed | ended_early
  feel: string | null;
  active_s: number | null;
  sections: HistorySection[];   // only sections with more than one round
}

export interface HistoryMonth {
  month: string;                // 'YYYY-MM'
  workouts: number;
  active_s: number;
  full_pct: number | null;      // share of rounds done in full, 0-100
  sessions: HistoryItem[];      // newest first
  prev: string | null;          // the nearest earlier month with a workout, or null
}

export interface DetailSection { name: string; kind: string; work_s: number; rounds: RoundResultCode[] }

export interface SessionDetail {
  id: string;
  local_start: string;
  local_end: string | null;
  status: string;
  feel: string | null;
  active_s: number | null;
  paused_s: number;
  sections: DetailSection[];
}

export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

/** The month before 'YYYY-MM'. */
export function monthBefore(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}

/** Share of rounds done in full across these workouts, 0-100, or null when there are none. */
export function fullPct(items: { sections: HistorySection[] }[]): number | null {
  let full = 0, total = 0;
  for (const it of items) for (const s of it.sections) for (const r of s.rounds) { total++; if (r === 'full') full++; }
  return total ? Math.round((full / total) * 100) : null;
}
