import { expect, test } from '@playwright/test';

const session = (id: string, updated: number) => ({
  id, plan_id: 'cindy-muaythai', plan_version: 1,
  started_at: 1797490800000, ended_at: 1797492600000, tz: 'Asia/Bangkok', utc_offset_min: 420,
  status: 'completed', feel: 'good', note: null, app_version: 'e2e', created_at: 1797490800000, updated_at: updated,
  rounds: [{ section_idx: 1, round: 1, started_at: 1797491100000, ended_at: 1797491160000, result: 'full', ended_by: 'timer', restarts: 0, updated_at: updated }],
  pauses: [],
  events: [{ id: `${id}-00001`, at: 1797490800000, type: 'start', section_idx: null, round: null }],
});

test('health check reaches the database', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(await res.json()).toEqual({ ok: true, db: true });
});

test('a bad session is rejected with reasons', async ({ request }) => {
  const res = await request.post('/api/sessions', { data: { id: 'x' } });
  expect(res.status()).toBe(400);
  const body = await res.json();
  expect(body.problems.length).toBeGreaterThan(3);
});

test('an unknown plan is rejected', async ({ request }) => {
  const res = await request.post('/api/sessions', { data: { ...session('01JAPITEST0000000000X1', 1), plan_id: 'nope' } });
  expect(res.status()).toBe(400);
});

test('sending the same workout twice is safe, and older copies never win', async ({ request }) => {
  const id = '01JAPITEST0000000000A1';
  expect((await request.post('/api/sessions', { data: session(id, 2000) })).ok()).toBe(true);
  expect((await request.post('/api/sessions', { data: session(id, 2000) })).ok()).toBe(true);
  // an older copy with a different feel must not overwrite the newer one
  expect((await request.post('/api/sessions', { data: { ...session(id, 1000), feel: 'wrecked' } })).ok()).toBe(true);
  const summary = await (await request.get('/api/summary?plan_id=cindy-muaythai&month=2026-12')).json();
  expect(summary.days).toContain('2026-12-17');
  expect(summary.last.feel).toBe('good');
});
