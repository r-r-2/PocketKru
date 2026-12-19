import { expect, test } from '@playwright/test';
import { START_TIME, timer, wait } from './helpers';

test('the public demo runs the taster, sends nothing, and ends at the interest form', async ({ page }) => {
  const api: string[] = [];
  page.on('request', r => { if (new URL(r.url()).pathname.startsWith('/api')) api.push(r.url()); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.clock.install({ time: START_TIME });

  // from the landing page
  await page.goto('/');
  await page.getByRole('link', { name: 'Try the demo' }).click();
  await expect(page).toHaveURL(/\/demo\/$/);
  await expect(page.getByText('nothing is saved')).toBeVisible();
  await expect(page.getByTestId('demo-note')).toContainText('3-minute taster');
  await expect(page.getByText('3 rounds of 0:30')).toBeVisible();

  await page.getByRole('button', { name: 'Start the demo' }).click();
  await page.clock.runFor(3_100);
  await expect(page.getByTestId('phase-word')).toHaveText('WARM UP');
  await expect(timer(page)).toHaveText('0:20');
  await wait(page, 20_000);
  await expect(page.getByText('1 of 3', { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId('phase-word')).toHaveText('WORK');

  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'End workout and log it' }).click();
  await expect(page.getByTestId('screen-done')).toBeVisible();
  await expect(page.getByText('That was the demo')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save workout' })).toHaveCount(0);

  // real workouts are untouched: the demo keeps its own storage
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.every(k => k.startsWith('pk.demo.'))).toBe(true);

  await page.getByRole('button', { name: "I'd use this" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Would you pay for PocketKru?' })).toBeVisible();
  expect(api).toEqual([]);
});

test('the demo offers the full workout, and Exit goes home', async ({ page }) => {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.goto('/demo/');
  await page.getByRole('link', { name: 'Or run the full 30-minute workout' }).click();
  await expect(page.getByText('10 rounds, one a minute')).toBeVisible();
  await expect(page.getByTestId('demo-note')).toContainText('full workout');
  await page.getByRole('link', { name: 'Exit' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'A coach in your pocket.' })).toBeVisible();
});
