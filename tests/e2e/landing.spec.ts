import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
});

test('landing page: form stays closed until asked, then sends and thanks', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'A coach in your pocket.' })).toBeVisible();
  await expect(page.getByText('Kru means coach in Thai')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Would you pay for PocketKru?' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/app/');
  await expect(page.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', 'https://github.com/r-r-2/pocketkru');
  await expect(page.getByRole('link', { name: 'Rahul' })).toHaveAttribute('href', 'https://rr2.dev');

  await page.getByRole('button', { name: "I'd use this" }).click();
  await expect(page.getByRole('heading', { name: 'Would you pay for PocketKru?' })).toBeVisible();

  const send = page.getByRole('button', { name: 'Send' });
  await expect(send).toBeDisabled();
  await page.getByRole('button', { name: 'Yes', exact: true }).click();

  // free only: no price question
  await page.getByRole('button', { name: 'Free only' }).click();
  await expect(page.getByText('How much feels fair?')).toBeHidden();
  // monthly shows monthly prices, one-time shows one-time prices
  await page.getByRole('button', { name: 'Monthly' }).click();
  await expect(page.getByRole('button', { name: '$2' })).toBeVisible();
  await page.getByRole('button', { name: 'One-time' }).click();
  await page.getByRole('button', { name: '$5' }).click();

  await page.getByLabel(/What would make it worth paying for/).fill('More plans');
  await expect(send).toBeDisabled(); // no email yet
  await page.getByRole('textbox', { name: /Email/ }).fill('not-an-email');
  await expect(send).toBeDisabled();
  await page.getByRole('textbox', { name: /Email/ }).fill('tester@example.com');
  await expect(send).toBeEnabled();
  await send.click();

  await expect(page.getByRole('heading', { name: 'Got it. Your kru is pleased.' })).toBeVisible();
});

test('closing the form hides it again', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: "I'd use this" }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('heading', { name: 'Would you pay for PocketKru?' })).toBeHidden();
});

test('interest endpoint validates, ignores bots, and limits repeats', async ({ request }) => {
  const good = { would_use: 'maybe', pay_model: 'monthly', price_usd: 2, price_other: null, worth_it: null, email: 'api@example.com' };
  expect((await request.post('/interest', { data: { ...good, email: 'nope' } })).status()).toBe(400);
  expect((await request.post('/interest', { data: { ...good, pay_model: 'weekly' } })).status()).toBe(400);
  expect((await request.get('/interest')).status()).toBe(404);
  // honeypot: says ok, stores nothing (so it does not count toward the limit below)
  expect((await request.post('/interest', { data: { ...good, website: 'spam.example' } })).ok()).toBe(true);
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) statuses.push((await request.post('/interest', { data: good })).status());
  expect(statuses.filter(s => s === 200).length).toBeGreaterThanOrEqual(1);
  expect(statuses.at(-1)).toBe(429);
});

test('unknown pages show the not-found page', async ({ page }) => {
  const res = await page.goto('/nope');
  expect(res?.status()).toBe(404);
  await expect(page.getByText('Nothing here.')).toBeVisible();
});
