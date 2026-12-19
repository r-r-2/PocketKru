import { defineConfig, devices } from '@playwright/test';

const PORT = 8799;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1, // the tests share one local D1 database
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    ...devices['Pixel 7'],
    browserName: 'chromium',
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Bangkok',
    locale: 'en-GB',
    trace: 'retain-on-failure',
  },
  webServer: {
    // a fresh local D1 for every run: build, migrate, serve
    command: [
      'rm -rf .wrangler/e2e',
      'npm run build',
      'npx wrangler d1 migrations apply pocketkru --local --persist-to .wrangler/e2e',
      `npx wrangler dev --port ${PORT} --ip 127.0.0.1 --persist-to .wrangler/e2e`,
    ].join(' && '),
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', CI: process.env.CI ?? '' },
  },
});
