// Sample history for the public demo: three made-up workouts in the current month, kept in memory only.
import type { HistoryItem, HistoryMonth, RoundResultCode, SessionDetail } from '../shared/history';
import { fullPct } from '../shared/history';

const R = (s: string) => [...s].map(c => ({ f: 'full', m: 'most', h: 'half', s: 'skipped' })[c] as RoundResultCode);
const pad = (n: number) => String(n).padStart(2, '0');

function build(): SessionDetail[] {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth() + 1;
  const day = (back: number) => Math.max(1, now.getDate() - back);
  const mk = (back: number, hm: string, mins: number, status: string, feel: string, cindy: string, box: string): SessionDetail => {
    const d = `${y}-${pad(m)}-${pad(day(back))}`;
    const [h, mi] = hm.split(':').map(Number);
    const end = new Date(`${d}T${hm}:00`); end.setMinutes(end.getMinutes() + mins + 1);
    return {
      id: `sample-${back}`, local_start: `${d} ${pad(h)}:${pad(mi)}:00`,
      local_end: `${d} ${pad(end.getHours())}:${pad(end.getMinutes())}:00`,
      status, feel, active_s: mins * 60, paused_s: 60,
      sections: [
        { name: 'Warm up', kind: 'warmup', work_s: 300, rounds: R('f') },
        { name: 'Cindy', kind: 'emom', work_s: 60, rounds: R(cindy) },
        { name: 'Shadowboxing', kind: 'intervals', work_s: 150, rounds: R(box) },
        { name: 'Cool down', kind: 'cooldown', work_s: 300, rounds: R(status === 'ended_early' ? 's' : 'f') },
      ],
    };
  };
  return [
    mk(1, '18:05', 30, 'completed', 'good', 'fffffffmff', 'fff'),
    mk(3, '07:40', 18, 'ended_early', 'wrecked', 'fffffmhsss', 'fss'),
    mk(5, '17:30', 29, 'completed', 'hard', 'ffffffffmm', 'ffm'),
  ];
}

let store: SessionDetail[] | null = null;
const all = () => (store ??= build());

export function sampleMonth(month: string): HistoryMonth {
  const sessions: HistoryItem[] = all().filter(s => s.local_start.startsWith(month)).map(s => ({
    id: s.id, local_start: s.local_start, local_date: s.local_start.slice(0, 10), status: s.status, feel: s.feel,
    active_s: s.active_s, sections: s.sections.filter(x => x.rounds.length > 1).map(x => ({ name: x.name, rounds: x.rounds })),
  }));
  return {
    month, workouts: sessions.length, active_s: sessions.reduce((a, s) => a + (s.active_s ?? 0), 0),
    full_pct: fullPct(sessions), sessions, prev: null,
  };
}
export const sampleDetail = (id: string) => all().find(s => s.id === id) ?? null;
export function sampleDelete(id: string) { store = all().filter(s => s.id !== id); return true; }
export const sampleDays = () => all().map(s => s.local_start.slice(0, 10));
