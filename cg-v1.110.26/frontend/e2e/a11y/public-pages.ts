/**
 * The public pages the accessibility gate and the visual-regression suite
 * cover.
 *
 * Marketing pages are discovered from the filesystem, so a new page under
 * app/(marketing) is covered automatically. Skipped on purpose:
 *   - help/, blog/ and legal/ (long-form content, checked separately later);
 *   - dynamic routes ([slug], [id]) because they need real data.
 */
import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";

const APP_DIR = path.resolve(__dirname, "../../app");
const MARKETING_DIR = path.join(APP_DIR, "(marketing)");
/** Where the a11y run writes JSON results and screenshots (uploaded as a CI artifact). */
export const RESULTS_DIR = path.resolve(__dirname, "../../a11y-results");

const EXCLUDED_TOP_LEVEL = new Set(["help", "blog", "legal"]);

/** Non-marketing public pages, always included. */
const EXTRA_ROUTES = [
  "/",
  "/login",
  "/register",
  "/early-access",
  "/my-circle/child",
  // legal/ is skipped above, but the accessibility statement itself must pass.
  "/legal/accessibility",
];

function findMarketingRoutes(dir: string, segments: string[] = []): string[] {
  const routes: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      if (entry.name === "page.tsx" && segments.length > 0) {
        routes.push("/" + segments.join("/"));
      }
      continue;
    }
    const name = entry.name;
    // Private folders (_content etc.) and dynamic segments are not routes we can load.
    if (name.startsWith("_") || name.startsWith("[")) continue;
    if (segments.length === 0 && EXCLUDED_TOP_LEVEL.has(name)) continue;
    // Route groups like (foo) don't add a URL segment.
    const next = name.startsWith("(") && name.endsWith(")") ? segments : [...segments, name];
    routes.push(...findMarketingRoutes(path.join(dir, name), next));
  }
  return routes;
}

export const PUBLIC_ROUTES: string[] = Array.from(
  new Set([...EXTRA_ROUTES, ...findMarketingRoutes(MARKETING_DIR)]),
).sort();

/** File-safe name for a route: "/" -> "home", "/pricing/professionals" -> "pricing-professionals". */
export function routeSlug(route: string): string {
  return route === "/" ? "home" : route.replace(/^\//, "").replace(/\//g, "-");
}

/**
 * Load a route and wait until it has settled: network quiet (best effort,
 * there is no backend in CI), web fonts loaded, lazy images triggered.
 * Reduced motion is set in the config so entrance animations don't leave
 * half-faded text for axe's contrast check or the screenshot diff.
 */
export async function gotoAndSettle(page: Page, route: string): Promise<void> {
  const response = await page.goto(route, { waitUntil: "load" });
  if (response && response.status() >= 500) {
    throw new Error(`${route} returned HTTP ${response.status()}`);
  }
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.evaluate(async () => {
    // Scroll through once so lazy images and in-view animations run, then go back up.
    const step = window.innerHeight;
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 50));
    }
    window.scrollTo(0, 0);
    await document.fonts.ready;
  });
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
}
