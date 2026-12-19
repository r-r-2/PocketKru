import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

const H = 3600_000;
function workout(id: string, start: number, cindy: string[], feel: string) {
  const rounds = [
    { section_idx: 0, round: 1, result: 'full' },
    ...cindy.map((r, i) => ({ section_idx: 1, round: i + 1, result: r })),
    ...['full', 'full', 'full'].map((r, i) => ({ section_idx: 2, round: i + 1, result: r })),
    { section_idx: 3, round: 1, result: 'full' },
  ].map(r => ({ ...r, started_at: start, ended_at: start + 60_000, ended_by: 'timer', restarts: 0, updated_at: start + H }));
  return {
    id, plan_id: 'cindy-muaythai', plan_version: 1, started_at: start, ended_at: start + 30 * 60_000,
    tz: 'Asia/Bangkok', utc_offset_min: 420, status: 'completed', feel, note: null, app_version: 'e2e',
    created_at: start, updated_at: start + H, rounds, pauses: [],
    events: [{ id: `${id}-00001`, at: start, type: 'start', section_idx: null, round: null }],
  };
}
const full10 = Array(10).fill('full');

test('history: this month first, an older month only when asked, open one, delete it', async ({ page, request }) => {
  const dec = workout('01JHISTDEC000000000000001', Date.UTC(2026, 11, 10, 11), [...full10.slice(0, 9), 'most'], 'hard');
  const nov = workout('01JHISTNOV000000000000001', Date.UTC(2026, 10, 20, 11), full10, 'easy');
  for (const w of [dec, nov]) expect((await request.post('/api/sessions', { data: w })).ok()).toBe(true);

  const asked: string[] = [];
  page.on('request', r => { const u = new URL(r.url()); if (u.pathname === '/api/history') asked.push(u.searchParams.get('month')!); });

  await openApp(page);
  await page.getByRole('button', { name: /Open history/ }).click();
  await expect(page.getByTestId('screen-history')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'December' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Thu 10 Dec/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'November' })).toHaveCount(0);
  expect(asked).toEqual(['2026-12']);

  await page.getByRole('button', { name: '‹ November' }).click();
  await expect(page.getByRole('heading', { name: 'November' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Fri 20 Nov/ })).toBeVisible();
  expect(asked).toEqual(['2026-12', '2026-11']);

  await page.getByRole('button', { name: /^Thu 10 Dec/ }).click();
  await expect(page.getByTestId('screen-detail')).toBeVisible();
  await expect(page.getByText('9 full, 1 most')).toBeVisible();
  await expect(page.getByText('6:00 pm to 6:30 pm')).toBeVisible();

  // asks first; Keep it changes nothing
  await page.getByRole('button', { name: 'Delete workout' }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByTestId('screen-detail')).toBeVisible();
  await page.getByRole('button', { name: 'Delete workout' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page.getByTestId('screen-history')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Thu 10 Dec/ })).toHaveCount(0);
  expect((await request.get(`/api/sessions/${dec.id}`)).status()).toBe(404);
  const again = await (await request.get('/api/history?month=2026-12')).json();
  expect(again.sessions.some((s: { id: string }) => s.id === dec.id)).toBe(false);

  await page.getByRole('button', { name: '‹ History' }).click();
  await expect(page.getByTestId('screen-ready')).toBeVisible();
});

test('history api checks its input', async ({ request }) => {
  expect((await request.get('/api/history?month=2026-13')).status()).toBe(400);
  expect((await request.get('/api/sessions/01JNOSUCHSESSION000000000')).status()).toBe(404);
  expect((await request.delete('/api/sessions/01JNOSUCHSESSION000000000')).status()).toBe(404);
});

test('demo history is sample data, kept in the page only', async ({ page }) => {
  const api: string[] = [];
  page.on('request', r => { if (new URL(r.url()).pathname.startsWith('/api')) api.push(r.url()); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.goto('/demo/');
  await page.getByRole('button', { name: /Open history/ }).click();
  await expect(page.getByText('Sample workouts')).toBeVisible();
  const rows = page.locator('.hist-row');
  const before = await rows.count();
  expect(before).toBeGreaterThan(0);
  await rows.first().click();
  await page.getByRole('button', { name: 'Delete workout' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(rows).toHaveCount(before - 1);
  expect(api).toEqual([]);
});
