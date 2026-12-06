/**
 * KidSpace proof suite: each test proves one row of docs/kidspace/PROOF.md
 * and keeps a video and screenshot as evidence.
 *
 * Needs a running backend and frontend on a seeded local database:
 *   cd backend && DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_local_app \
 *     python -m scripts.dev.seed_local_kidspace
 *   cd frontend && E2E_BASE_URL=http://localhost:3000 E2E_API_URL=http://localhost:8000 \
 *     pnpm exec playwright test -c playwright.kidspace.config.ts
 *
 * Tests named "not yet:" are known gaps (test.fail): they pass while the bug
 * is still there and turn red the moment it is fixed, so the proof list has
 * to be updated in the same PR.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/kidspace',
  outputDir: './e2e/kidspace/results/artifacts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [
    ['list'],
    ['json', { outputFile: './e2e/kidspace/results/results.json' }],
    ['html', { outputFolder: './e2e/kidspace/results/report', open: 'never' }],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:3000',
    video: 'on',
    screenshot: 'on',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      // KidSpace is tablet-first.
      name: 'tablet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 }, hasTouch: true },
    },
  ],
});
