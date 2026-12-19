import { expect, test } from '@playwright/test';

// Google's script is blocked in tests; what matters is what the page queues for it.
const layer = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window.dataLayer ?? []).map(a => Array.from(a as ArrayLike<unknown>)));

test('landing and demo use Google Analytics without cookies, and count a few steps', async ({ page }) => {
  await page.route(/googletagmanager\.com|google-analytics\.com/, r => r.abort());
  await page.goto('/');
  let l = await layer(page);
  expect(l[0]).toEqual(['consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }]);
  expect(l.some(a => a[0] === 'config' && a[1] === 'G-1FXFN1QNGG')).toBe(true);
  await page.getByRole('button', { name: "I'd use this" }).click();
  l = await layer(page);
  expect(l.some(a => a[0] === 'event' && a[1] === 'form_open')).toBe(true);

  await page.getByRole('link', { name: 'Try the demo' }).click();
  await expect(page).toHaveURL(/\/demo\/$/);
  await page.getByRole('button', { name: 'Start the demo' }).click();
  l = await layer(page);
  expect(l.some(a => a[0] === 'event' && a[1] === 'demo_start' && (a[2] as { plan: string }).plan === 'taster')).toBe(true);
  expect(await page.evaluate(() => document.cookie)).toBe('');
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
});

test('the app itself loads no analytics', async ({ page }) => {
  const google: string[] = [];
  page.on('request', r => { if (/google/.test(new URL(r.url()).hostname)) google.push(r.url()); });
  await page.goto('/app/');
  await expect(page.getByTestId('screen-ready')).toBeVisible();
  expect(await page.evaluate(() => window.dataLayer === undefined)).toBe(true);
  expect(google).toEqual([]);
});
