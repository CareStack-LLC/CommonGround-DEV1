/**
 * KidSpace video-call proof: two (or three) real browsers on a real Daily room.
 *
 * Needs, already running:
 *   - the backend from this branch on CALLS_API_URL (default http://localhost:8010)
 *     with a real DAILY_API_KEY, against a LOCAL database seeded by
 *     backend/scripts/dev/seed_local_calls.py (the spec runs the seed itself)
 *   - a PRODUCTION build of the frontend (`next build && next start`) on
 *     CALLS_BASE_URL (default http://localhost:3010), so the production
 *     security headers (CSP without 'unsafe-eval') are what the calls run under
 *
 * The spec also reads DAILY_API_KEY itself (Daily REST presence and room
 * checks). It is never printed. Without it the spec fails; it never fakes Daily.
 *
 *   cd frontend
 *   DAILY_API_KEY=... npx playwright test -c playwright.calls.config.ts
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/kidspace-calls',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 6 * 60_000,
  expect: { timeout: 30_000 },
  outputDir: './test-results/kidspace-calls',
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-calls' }]],
  use: {
    baseURL: process.env.CALLS_BASE_URL || 'http://localhost:3010',
    ...devices['Desktop Chrome'],
    viewport: { width: 1100, height: 760 },
    permissions: ['camera', 'microphone'],
    launchOptions: {
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    },
    video: 'on',
    screenshot: 'on',
    trace: 'retain-on-failure',
  },
});
