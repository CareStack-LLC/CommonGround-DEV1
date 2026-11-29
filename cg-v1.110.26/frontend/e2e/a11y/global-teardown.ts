/**
 * Merge the per-page axe results into a11y-results/summary.json and, in
 * GitHub Actions, write a short table to the job summary.
 */
import fs from "node:fs";
import path from "node:path";
import { RESULTS_DIR } from "./public-pages";

type PageRecord = {
  route: string;
  project: string;
  blocking: number;
  total: number;
  violations: { id: string; impact: string; help: string; nodes: number }[];
};

function readRecords(): PageRecord[] {
  if (!fs.existsSync(RESULTS_DIR)) return [];
  const records: PageRecord[] = [];
  for (const project of fs.readdirSync(RESULTS_DIR, { withFileTypes: true })) {
    if (!project.isDirectory() || project.name === "screenshots") continue;
    const dir = path.join(RESULTS_DIR, project.name);
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".json")) continue;
      records.push(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")));
    }
  }
  return records.sort((a, b) => a.route.localeCompare(b.route) || a.project.localeCompare(b.project));
}

export default async function globalTeardown(): Promise<void> {
  // `pnpm a11y` clears a11y-results/ first, so an existing summary means this
  // is a later run (e.g. the visual suite) and the summary is already written.
  if (fs.existsSync(path.join(RESULTS_DIR, "summary.json"))) return;
  const pages = readRecords();
  if (pages.length === 0) return; // visual-only run

  const byRule: Record<string, { impact: string; help: string; pages: number; nodes: number }> = {};
  for (const p of pages) {
    for (const v of p.violations) {
      const r = (byRule[v.id] ??= { impact: v.impact, help: v.help, pages: 0, nodes: 0 });
      r.pages += 1;
      r.nodes += v.nodes;
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    pagesChecked: pages.length,
    pagesWithBlocking: pages.filter((p) => p.blocking > 0).length,
    blockingViolations: pages.reduce((n, p) => n + p.blocking, 0),
    totalViolations: pages.reduce((n, p) => n + p.total, 0),
    byRule,
    pages,
  };
  fs.writeFileSync(path.join(RESULTS_DIR, "summary.json"), JSON.stringify(summary, null, 2));

  const stepSummary = process.env.GITHUB_STEP_SUMMARY;
  if (stepSummary) {
    const rows = Object.entries(byRule)
      .sort(([, a], [, b]) => b.pages - a.pages)
      .map(([id, r]) => `| ${id} | ${r.impact} | ${r.pages} | ${r.nodes} |`);
    const md = [
      "## Accessibility (axe)",
      "",
      `${summary.pagesChecked} page/width runs · ${summary.pagesWithBlocking} with serious/critical violations · ${summary.totalViolations} violations in total`,
      "",
      rows.length ? "| Rule | Impact | Page runs | Nodes |\n|---|---|---|---|\n" + rows.join("\n") : "No violations.",
      "",
    ].join("\n");
    fs.appendFileSync(stepSummary, md);
  }
}
