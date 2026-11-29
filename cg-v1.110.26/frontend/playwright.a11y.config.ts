/**
 * Playwright config for the public-page accessibility gate and visual
 * regression suite (e2e/a11y). No backend or login needed.
 *
 * Runs against a production build (`next build && next start`), not
 * `next dev`: dev mode adds overlays and compiles on first hit.
 *
 *   pnpm build && pnpm start                 # shell 1
 *   pnpm a11y                                # shell 2: axe gate
 *   pnpm visual                              # shell 2: screenshot diff
 *   pnpm visual --update-snapshots           # refresh baselines (see visual.spec.ts)
 *
 * Set E2E_MANAGED_SERVER=1 to have Playwright start `pnpm start` itself.
 * Results: a11y-results/ (JSON + full-page screenshots), playwright-report/.
 */
import { defineConfig, devices } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e/a11y",
  testMatch: /.*\.spec\.ts$/,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // The axe and visual runs are separate commands; give each its own HTML report.
  reporter: [
    ["html", { open: "never", outputFolder: process.env.A11Y_REPORT_DIR || "playwright-report-a11y" }],
    ["list"],
  ],
  globalTeardown: "./e2e/a11y/global-teardown.ts",
  snapshotPathTemplate: "{testDir}/{testFileName}-snapshots/{projectName}/{arg}-{platform}{ext}",

  use: {
    baseURL: BASE_URL,
    // Entrance animations otherwise leave half-faded text for axe and the diff.
    contextOptions: { reducedMotion: "reduce" },
    colorScheme: "light",
    trace: "retain-on-failure",
  },

  projects: [
    {
      name: "mobile-375",
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium", viewport: { width: 375, height: 812 } },
    },
    {
      name: "desktop-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
  ],

  webServer: process.env.E2E_MANAGED_SERVER
    ? {
        command: "pnpm start",
        url: BASE_URL,
        timeout: 120_000,
        reuseExistingServer: true,
      }
    : undefined,
});
