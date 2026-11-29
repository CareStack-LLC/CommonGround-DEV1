/**
 * Visual regression: full-page `toHaveScreenshot` of the same public pages
 * as the axe gate, at 375px and 1280px.
 *
 * NON-BLOCKING for now (the CI step has continue-on-error) until baselines
 * are stable across runs.
 *
 * Baselines live next to this file in visual.spec.ts-snapshots/ and are
 * platform-specific (`-linux` in CI). To create or update them, generate them
 * on Linux so they match CI, e.g. in the Playwright container:
 *
 *   docker run --rm --network host -v "$PWD":/work -w /work/cg-v1.110.26/frontend \
 *     mcr.microsoft.com/playwright:v1.59.1-noble \
 *     npx playwright test -c playwright.a11y.config.ts e2e/a11y/visual.spec.ts --update-snapshots
 *
 * (with `pnpm build && pnpm start` running on the host), or run the
 * "Accessibility & visual" job and download the `visual-diff` artifact.
 * Commit the updated PNGs.
 */
import { test, expect } from "@playwright/test";
import { PUBLIC_ROUTES, gotoAndSettle, routeSlug } from "./public-pages";

for (const route of PUBLIC_ROUTES) {
  test(`visual: ${route}`, async ({ page }) => {
    await gotoAndSettle(page, route);
    await expect(page).toHaveScreenshot(`${routeSlug(route)}.png`, {
      fullPage: true,
      animations: "disabled",
      caret: "hide",
      // Small anti-aliasing differences between runs shouldn't fail the diff.
      maxDiffPixelRatio: 0.01,
    });
  });
}
