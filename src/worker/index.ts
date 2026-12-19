// PocketKru Worker: serves the app and a small JSON API on top of D1.
//
//   GET  /api/health                       is the Worker up and can it reach D1
//   GET  /api/plans                        the plans bundled with this deploy
//   POST /api/sessions                     save or update one workout (safe to resend)
//   GET  /api/summary?plan_id=&month=      last time, a suggestion for today, days trained this month
//   GET  /api/history?month=YYYY-MM        that month's workouts, newest first, and the month before with any
//   GET  /api/sessions/:id                 one workout in full
//   DELETE /api/sessions/:id               delete one workout (kept as deleted_at, hidden everywhere)
//   POST /interest                         public: one answer from the landing page form
//
// Cloudflare Access protects /app and /api. The landing page (/) and /interest are public.

import { PLANS, findPlan } from '../shared/plans';
import type { Plan } from '../shared/plan';
import { validatePayload, type SessionPayload } from '../shared/session';
import { validateInterest, type InterestPayload } from '../shared/interest';
import { fullPct, isMonth, type DetailSection, type HistoryItem, type RoundResultCode, type SessionDetail } from '../shared/history';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/interest') {
      if (request.method !== 'POST') return json({ error: 'Not found' }, 404);
      try { return await saveInterest(request, env); } catch (err) {
        console.error(err);
        return json({ error: 'Could not save that. Please try again in a minute.' }, 500);
      }
    }
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (url.pathname === '/api/health' && request.method === 'GET') {
        const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM result_types').first<{ n: number }>();
        return json({ ok: true, db: row?.n === 4 });
      }
      if (url.pathname === '/api/plans' && request.method === 'GET') return json({ plans: PLANS });
      if (url.pathname === '/api/sessions' && request.method === 'POST') return await saveSession(request, env);
      if (url.pathname === '/api/summary' && request.method === 'GET') return await summary(url, env);
      if (url.pathname === '/api/history' && request.method === 'GET') return await history(url, env);
      const one = url.pathname.match(/^\/api\/sessions\/([0-9A-Za-z_-]{8,64})$/);
      if (one && request.method === 'GET') return await sessionDetail(one[1], env);
      if (one && request.method === 'DELETE') return await deleteSession(one[1], env);
      return json({ error: 'Not found' }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: 'Something went wrong on the server. Your workout is still saved on your phone and will sync later.' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

// ------------------------------------------------------------------ saving

async function saveSession(request: Request, env: Env): Promise<Response> {
  let body: SessionPayload;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Body is not valid JSON.' }, 400);
  }
  const problems = validatePayload(body);
  if (problems.length) return json({ error: 'Session is not valid.', problems }, 400);
  const plan = findPlan(body.plan_id, body.plan_version);
  if (!plan) return json({ error: `Unknown plan ${body.plan_id} v${body.plan_version}.` }, 400);

  const db = env.DB;
  const stmts: D1PreparedStatement[] = [...planStatements(db, plan)];

  // the newer copy of the session wins
  stmts.push(db.prepare(
    `INSERT INTO sessions (id, plan_id, plan_version, started_at, ended_at, tz, utc_offset_min, status,
                           feel, note, app_version, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
     ON CONFLICT (id) DO UPDATE SET
       ended_at = excluded.ended_at, status = excluded.status, feel = excluded.feel, note = excluded.note,
       app_version = excluded.app_version, updated_at = excluded.updated_at
     WHERE excluded.updated_at > sessions.updated_at`,
  ).bind(body.id, body.plan_id, body.plan_version, body.started_at, body.ended_at, body.tz, body.utc_offset_min,
    body.status, body.feel, body.note, body.app_version, body.created_at, body.updated_at));

  for (const r of body.rounds) {
    stmts.push(db.prepare(
      `INSERT INTO rounds (session_id, section_idx, round, started_at, ended_at, result, ended_by, restarts, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
       ON CONFLICT (session_id, section_idx, round) DO UPDATE SET
         started_at = excluded.started_at, ended_at = excluded.ended_at, result = excluded.result,
         ended_by = excluded.ended_by, restarts = excluded.restarts, updated_at = excluded.updated_at
       WHERE excluded.updated_at > rounds.updated_at`,
    ).bind(body.id, r.section_idx, r.round, r.started_at, r.ended_at, r.result, r.ended_by, r.restarts, r.updated_at));
  }
  for (const p of body.pauses) {
    stmts.push(db.prepare(
      `INSERT INTO pauses (session_id, started_at, ended_at, reason, section_idx, round)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (session_id, started_at) DO UPDATE SET ended_at = COALESCE(excluded.ended_at, pauses.ended_at)`,
    ).bind(body.id, p.started_at, p.ended_at, p.reason, p.section_idx, p.round));
  }
  for (const e of body.events) {
    stmts.push(db.prepare(
      `INSERT INTO events (id, session_id, at, type, section_idx, round, payload)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (id) DO NOTHING`,
    ).bind(e.id, body.id, e.at, e.type, e.section_idx, e.round, e.payload ? JSON.stringify(e.payload) : null));
  }

  await db.batch(stmts); // one transaction: all of it is saved, or none of it
  return json({ ok: true, id: body.id });
}

/** Makes sure the plan this session used is in the database (no-op after the first time). */
function planStatements(db: D1Database, plan: Plan): D1PreparedStatement[] {
  const s: D1PreparedStatement[] = [];
  for (const e of plan.exercises) {
    s.push(db.prepare(
      'INSERT INTO exercises (id, name, category, unit, equipment) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (id) DO NOTHING',
    ).bind(e.id, e.name, e.category, e.unit, e.equipment ?? null));
  }
  s.push(db.prepare('INSERT INTO plans (id, name, created_at) VALUES (?1, ?2, ?3) ON CONFLICT (id) DO NOTHING')
    .bind(plan.id, plan.name, Date.now()));
  s.push(db.prepare(
    'INSERT INTO plan_versions (plan_id, version, created_at, source_json) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING',
  ).bind(plan.id, plan.version, Date.now(), JSON.stringify(plan)));
  plan.sections.forEach((sec, i) => {
    s.push(db.prepare(
      `INSERT INTO plan_sections (plan_id, version, section_idx, name, kind, rounds, work_s, rest_s)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT DO NOTHING`,
    ).bind(plan.id, plan.version, i, sec.name, sec.kind, sec.rounds, sec.work_s, sec.rest_s));
    for (const t of sec.targets) {
      s.push(db.prepare(
        `INSERT INTO plan_targets (plan_id, version, section_idx, exercise_id, target_reps, target_s)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT DO NOTHING`,
      ).bind(plan.id, plan.version, i, t.exercise, t.reps ?? null, t.seconds ?? null));
    }
  });
  return s;
}

// ------------------------------------------------------------------ reading

interface SectionResult { section_idx: number; name: string; full: number; total: number }

async function summary(url: URL, env: Env): Promise<Response> {
  const planId = url.searchParams.get('plan_id') ?? '';
  const month = url.searchParams.get('month') ?? ''; // 'YYYY-MM', local
  if (!findPlan(planId)) return json({ error: 'Unknown plan.' }, 400);
  if (!/^\d{4}-\d{2}$/.test(month)) return json({ error: 'month must look like 2026-12.' }, 400);

  const last = await env.DB.prepare(
    `SELECT id, local_start, local_date, feel, status, active_s FROM v_session_summary
     WHERE plan_id = ?1 AND status != 'in_progress' ORDER BY local_start DESC LIMIT 1`,
  ).bind(planId).first<{ id: string; local_start: string; local_date: string; feel: string | null; status: string; active_s: number | null }>();

  let sections: SectionResult[] = [];
  if (last) {
    const rows = await env.DB.prepare(
      `SELECT section_idx, section_name AS name, SUM(result = 'full') AS full, COUNT(*) AS total
       FROM v_rounds WHERE session_id = ?1 GROUP BY section_idx ORDER BY section_idx`,
    ).bind(last.id).all<SectionResult>();
    sections = rows.results.filter(r => r.total > 1);
  }

  const days = await env.DB.prepare(
    `SELECT DISTINCT local_date FROM v_sessions
     WHERE substr(local_date, 1, 7) = ?1 AND status != 'in_progress' ORDER BY local_date`,
  ).bind(month).all<{ local_date: string }>();

  return json({
    last: last ? { ...last, sections } : null,
    aim: suggestion(last?.feel ?? null, sections),
    days: days.results.map(d => d.local_date),
  });
}

// ------------------------------------------------------------------ history

async function roundsBySession(env: Env, ids: string[]) {
  const out = new Map<string, { section_idx: number; name: string; kind: string; work_s: number; result: RoundResultCode }[]>();
  if (!ids.length) return out;
  const rows = await env.DB.prepare(
    `SELECT session_id, section_idx, section_name AS name, section_kind AS kind, planned_s AS work_s, round, result
     FROM v_rounds WHERE session_id IN (SELECT value FROM json_each(?1)) ORDER BY session_id, section_idx, round`,
  ).bind(JSON.stringify(ids)).all<{ session_id: string; section_idx: number; name: string; kind: string; work_s: number; round: number; result: RoundResultCode }>();
  for (const r of rows.results) {
    const list = out.get(r.session_id) ?? [];
    list.push(r);
    out.set(r.session_id, list);
  }
  return out;
}

function groupSections(rows: { section_idx: number; name: string; kind: string; work_s: number; result: RoundResultCode }[]): DetailSection[] {
  const by = new Map<number, DetailSection>();
  for (const r of rows) {
    const sec = by.get(r.section_idx) ?? { name: r.name, kind: r.kind, work_s: r.work_s, rounds: [] };
    sec.rounds.push(r.result);
    by.set(r.section_idx, sec);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}

async function history(url: URL, env: Env): Promise<Response> {
  const month = url.searchParams.get('month') ?? '';
  if (!isMonth(month)) return json({ error: 'month must look like 2026-12.' }, 400);
  const list = await env.DB.prepare(
    `SELECT id, local_start, local_date, status, feel, active_s FROM v_session_summary
     WHERE substr(local_date, 1, 7) = ?1 AND status != 'in_progress' ORDER BY local_start DESC`,
  ).bind(month).all<Omit<HistoryItem, 'sections'>>();
  const rounds = await roundsBySession(env, list.results.map(r => r.id));
  const sessions: HistoryItem[] = list.results.map(r => ({
    ...r,
    sections: groupSections(rounds.get(r.id) ?? []).filter(s => s.rounds.length > 1).map(s => ({ name: s.name, rounds: s.rounds })),
  }));
  const prev = await env.DB.prepare(
    `SELECT substr(MAX(local_date), 1, 7) AS m FROM v_sessions WHERE local_date < ?1 AND status != 'in_progress'`,
  ).bind(`${month}-01`).first<{ m: string | null }>();
  return json({
    month,
    workouts: sessions.length,
    active_s: sessions.reduce((a, s) => a + (s.active_s ?? 0), 0),
    full_pct: fullPct(sessions),
    sessions,
    prev: prev?.m ?? null,
  });
}

async function sessionDetail(id: string, env: Env): Promise<Response> {
  const s = await env.DB.prepare(
    `SELECT id, local_start, status, feel, active_s, paused_s,
            CASE WHEN ended_at IS NULL THEN NULL ELSE datetime(ended_at/1000 + utc_offset_min*60, 'unixepoch') END AS local_end
     FROM v_sessions WHERE id = ?1`,
  ).bind(id).first<Omit<SessionDetail, 'sections'>>();
  if (!s) return json({ error: 'No such workout.' }, 404);
  const rounds = await roundsBySession(env, [id]);
  return json({ ...s, sections: groupSections(rounds.get(id) ?? []) } satisfies SessionDetail);
}

async function deleteSession(id: string, env: Env): Promise<Response> {
  const now = Date.now();
  const res = await env.DB.prepare(
    'UPDATE sessions SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NULL',
  ).bind(id, now).run();
  if (!res.meta.changes) return json({ error: 'No such workout.' }, 404);
  return json({ ok: true, id });
}

/**
 * Proposed progression rule (not final): if every round was full and it felt
 * easy or good, add a round; otherwise aim for one more full round than last time
 * in the section with the most room.
 */
export function suggestion(feel: string | null, sections: SectionResult[]): string | null {
  if (!sections.length) return null;
  const allFull = sections.every(s => s.full === s.total);
  if (allFull) return feel === 'easy' || feel === 'good' ? 'Ready for a harder plan' : 'Match it again today';
  const weakest = sections.reduce((a, b) => (b.total - b.full > a.total - a.full ? b : a));
  return `Aim for ${Math.min(weakest.total, weakest.full + 1)} of ${weakest.total} full in ${weakest.name}`;
}

// ------------------------------------------------------------------ interest form

const MAX_PER_DAY = 5; // answers per visitor per day

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function saveInterest(request: Request, env: Env): Promise<Response> {
  const type = request.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) return json({ error: 'Send JSON.' }, 415);
  const raw = await request.text();
  if (raw.length > 5000) return json({ error: 'That is too long.' }, 413);
  let body: InterestPayload;
  try { body = JSON.parse(raw); } catch { return json({ error: 'Body is not valid JSON.' }, 400); }

  // honeypot filled in: pretend it worked, store nothing
  if (typeof body.website === 'string' && body.website.trim() !== '') return json({ ok: true });

  const problems = validateInterest(body);
  if (problems.length) return json({ error: problems[0], problems }, 400);

  const now = Date.now();
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const day = new Date(now).toISOString().slice(0, 10);
  const clientKey = await sha256(`${ip}|${day}`);
  const recent = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM interest WHERE client_key = ?1 AND created_at > ?2',
  ).bind(clientKey, now - 24 * 3600 * 1000).first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_PER_DAY) return json({ error: 'Thanks, we already have your answers for today.' }, 429);

  const country = (request as Request & { cf?: { country?: string } }).cf?.country ?? null;
  await env.DB.prepare(
    `INSERT INTO interest (id, created_at, would_use, pay_model, price_usd, price_other, worth_it, email, country, client_key)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
  ).bind(
    crypto.randomUUID(), now, body.would_use, body.pay_model,
    body.pay_model === 'free' ? null : body.price_usd,
    body.pay_model === 'free' ? null : (body.price_other?.trim() || null),
    body.worth_it?.trim() || null, body.email.trim().toLowerCase(), country, clientKey,
  ).run();
  return json({ ok: true });
}
