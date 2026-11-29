/**
 * Accessibility gate: axe-core (WCAG 2.0/2.1 A + AA rules) on every public
 * page, at 375px and 1280px (one Playwright project per width).
 *
 * - Fails a page on any `serious` or `critical` violation.
 * - `minor` / `moderate` violations are recorded in the JSON but don't fail.
 * - Writes a11y-results/<project>/<page>.json per page; global-teardown.ts
 *   merges them into a11y-results/summary.json (and the GitHub job summary).
 * - Saves a full-page screenshot of every page to a11y-results/screenshots/.
 *
 * Run locally against a production build:
 *   pnpm build && pnpm start          # in one shell
 *   pnpm a11y                         # in another
 */
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { PUBLIC_ROUTES, RESULTS_DIR, gotoAndSettle, routeSlug } from "./public-pages";

const BLOCKING_IMPACTS = new Set(["serious", "critical"]);
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

for (const route of PUBLIC_ROUTES) {
  test(`axe: ${route}`, async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    const slug = routeSlug(route);

    await gotoAndSettle(page, route);

    const screenshotPath = path.join(RESULTS_DIR, "screenshots", project, `${slug}.png`);
    fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await testInfo.attach(`${slug}-${project}.png`, { path: screenshotPath, contentType: "image/png" });

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

    const violations = results.violations.map((v) => ({
      id: v.id,
      impact: v.impact ?? "unknown",
      help: v.help,
      helpUrl: v.helpUrl,
      nodes: v.nodes.length,
      targets: v.nodes.slice(0, 10).map((n) => n.target.join(" ")),
    }));
    const blocking = violations.filter((v) => BLOCKING_IMPACTS.has(v.impact));

    const record = {
      route,
      project,
      url: page.url(),
      blocking: blocking.length,
      total: violations.length,
      violations,
    };
    const jsonPath = path.join(RESULTS_DIR, project, `${slug}.json`);
    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, JSON.stringify(record, null, 2));

    const message = blocking
      .map((v) => `  [${v.impact}] ${v.id}: ${v.help} (${v.nodes} node(s))\n    ${v.targets.join("\n    ")}`)
      .join("\n");
    expect(blocking, `Serious/critical axe violations on ${route} (${project}):\n${message}`).toEqual([]);
  });
}
