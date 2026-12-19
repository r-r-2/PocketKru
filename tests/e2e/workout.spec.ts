import { expect, test } from '@playwright/test';
import { openApp, startWorkout, timer, wait } from './helpers';

test.describe.configure({ mode: 'serial' });

test('a whole workout: warm-up, rounds, skipping ahead, ending, logging and saving', async ({ page }) => {
  await openApp(page);
  await startWorkout(page);
  await expect(timer(page)).toHaveText('5:00');

  // warm-up runs out on its own and Cindy round 1 starts
  await wait(page, 5 * 60_000);
  await expect(page.getByTestId('phase-word')).toHaveText('WORK');
  await expect(page.getByText('1 of 10')).toBeVisible();
  await expect(page.getByText('backpack rows')).toBeVisible();

  // EMOM: finishing the reps early rests until the minute is up
  await wait(page, 35_000);
  await page.getByRole('button', { name: 'Round done' }).click();
  await expect(page.getByTestId('phase-word')).toHaveText('REST');
  await wait(page, 25_000);
  await expect(page.getByTestId('phase-word')).toHaveText('WORK');
  await expect(page.getByText('2 of 10')).toBeVisible();

  // too tired: pause and skip ahead to shadowboxing
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByTestId('screen-paused')).toBeVisible();
  await page.getByRole('button', { name: 'Skip to Shadowboxing' }).click();
  await expect(page.getByTestId('screen-countdown')).toBeVisible();
  await page.clock.runFor(3_100);
  await expect(page.getByText('Jab, cross, keep your guard up.')).toBeVisible();
  await expect(timer(page)).toHaveText('2:30');

  // intervals: round done starts the rest; "I am ready" ends it early
  await page.getByRole('button', { name: 'Round done' }).click();
  await expect(page.getByTestId('phase-word')).toHaveText('REST');
  await page.getByRole('button', { name: 'I am ready' }).click();
  await expect(page.getByText('2 of 3')).toBeVisible();

  // end early and log it
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'End workout and log it' }).click();
  await expect(page.getByTestId('screen-done')).toBeVisible();
  await expect(page.getByText('Ended early')).toBeVisible();

  // fix round 1 of Cindy to "most", say how it felt, save
  await page.getByRole('button', { name: 'Cindy round 1: full' }).click();
  await page.getByRole('button', { name: 'Most' }).click();
  await expect(page.getByRole('button', { name: 'Cindy round 1: most' })).toBeVisible();
  await page.getByRole('button', { name: 'Hard' }).click();
  await expect(page.getByRole('button', { name: 'Hard' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save workout' }).click();

  // back on the ready screen, with last time pulled from the database
  await expect(page.getByTestId('screen-ready')).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await expect(page.getByTestId('last-time')).toContainText('felt hard');
  await expect(page.getByText(/^\d+ workouts? · History ›$/)).toBeVisible();
});

test('leaving the app pauses the workout at that moment', async ({ page }) => {
  await openApp(page);
  await startWorkout(page);
  await wait(page, 20_000);
  await expect(timer(page)).toHaveText('4:40');

  // simulate a phone call: the page is hidden
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByTestId('screen-paused')).toBeVisible();

  // ten minutes later the clock has not moved
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await wait(page, 10 * 60_000);
  await expect(timer(page)).toHaveText('4:40');

  // resume counts down 3-2-1, then carries on from where it stopped
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByText('BACK IN')).toBeVisible();
  await page.clock.runFor(3_100);
  await expect(page.getByTestId('phase-word')).toHaveText('WARM UP');
  await expect(timer(page)).toHaveText('4:40');
});

test('closing and reopening the app keeps the workout, paused', async ({ page }) => {
  await openApp(page);
  await startWorkout(page);
  await wait(page, 5 * 60_000 + 15_000); // into Cindy round 1
  await expect(page.getByText('1 of 10')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('screen-paused')).toBeVisible();
  await expect(page.getByText('1 of 10')).toBeVisible();
  await page.getByRole('button', { name: 'End workout and log it' }).click();
  await expect(page.getByTestId('screen-done')).toBeVisible();
});

test('with no signal the workout is kept on the phone and synced later', async ({ page }) => {
  await openApp(page);
  await startWorkout(page);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'End workout and log it' }).click();

  await page.route('**/api/sessions', r => r.abort('internetdisconnected'));
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved on this phone. It will sync when you are online.');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pk.outbox') ?? '[]').length)).toBe(1);

  await page.unroute('**/api/sessions');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('pk.outbox') ?? '[]').length)).toBe(0);
});

test('coming back hours later: says how long ago, and offers to start over', async ({ page }) => {
  await openApp(page);
  await startWorkout(page);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByTestId('paused-meta')).toHaveText('Pause time is not counted');
  await expect(page.getByRole('button', { name: 'Start over' })).toHaveCount(0);
  await page.clock.fastForward(20 * 60_000);
  await page.clock.runFor(400);
  await expect(page.getByTestId('paused-meta')).toContainText('Paused 20 min ago');
  await page.clock.fastForward(4 * 60 * 60_000);
  await page.clock.runFor(400);
  await expect(page.getByTestId('paused-meta')).toContainText('Paused 4 h ago');
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(page.getByTestId('screen-ready')).toBeVisible();
});
