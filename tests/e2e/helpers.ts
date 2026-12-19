import { expect, type Page } from '@playwright/test';

/** Friday 18 Dec 2026, 18:00 in Bangkok. */
export const START_TIME = new Date('2026-12-18T11:00:00Z');

export async function openApp(page: Page) {
  // fonts come from Google; not needed for the tests
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.clock.install({ time: START_TIME });
  await page.goto('/app/');
  await expect(page.getByTestId('screen-ready')).toBeVisible();
}

export async function startWorkout(page: Page) {
  await page.getByRole('button', { name: 'Start workout' }).click();
  await expect(page.getByTestId('screen-countdown')).toBeVisible();
  await page.clock.runFor(3_100);
  await expect(page.getByTestId('phase-word')).toHaveText('WARM UP');
}

/** Moves the fake clock forward and lets the app catch up. */
export async function wait(page: Page, ms: number) {
  await page.clock.fastForward(ms);
  await page.clock.runFor(400);
}

export const timer = (page: Page) => page.getByTestId('timer');
