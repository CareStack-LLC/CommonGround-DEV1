/**
 * Schedule page against a LOCAL stack, as a parent in Los Angeles.
 *
 * Seed first (backend):
 *   python -m scripts.e2e.seed_schedule_ui > /tmp/seed.json
 * Then:
 *   SCHED_SEED=/tmp/seed.json E2E_BASE_URL=http://localhost:3402 E2E_API_URL=http://localhost:8402 \
 *     npx playwright test e2e/schedule
 *
 * flags OFF: a weekly Friday 6 PM handoff shows on the right Friday at 6:00 PM,
 * and an event created from the UI lands on its local day at its local time.
 * flags ON (schedule_v2 + custody_tracker_v2, 2-2-3): the custody tracker
 * shows the right parent for each night.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const API = (process.env.E2E_API_URL || 'http://localhost:8402') + '/api/v1';
const seed = JSON.parse(readFileSync(process.env.SCHED_SEED || '/tmp/seed.json', 'utf8'));

test.use({ timezoneId: 'America/Los_Angeles' });

async function signIn(page: Page, refreshToken: string) {
  await page.goto('/');
  const user = await page.evaluate(async ({ api, token }) => {
    const res = await fetch(`${api}/auth/refresh`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: token }),
    });
    const d = await res.json();
    localStorage.setItem('user', JSON.stringify(d.user));
    return d.user;
  }, { api: API, token: refreshToken });
  expect(user, 'parent signed in').toBeTruthy();
}

const dateKey = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}-${m}-${d}`;
};

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function showMonthOf(page: Page, iso: string) {
  // The month grid only has cells (data-date) for its own month.
  const cell = page.locator(`[data-date="${dateKey(iso)}"]`);
  await page.locator('[data-date]').first().waitFor({ timeout: 30_000 });
  for (let i = 0; i < 3 && (await cell.count()) === 0; i += 1) {
    await page.getByRole('button', { name: /next month/i }).first().click();
    await page.waitForTimeout(500);
  }
  await expect(cell).toHaveCount(1);
}

test('flags off: handoffs and a new event land on the right local day and time', async ({ page }) => {
  const s = seed.off;
  await signIn(page, s.refresh_token);
  await page.goto('/schedule');
  await expect(page.getByRole('heading', { name: 'Schedule', exact: true })).toBeVisible({ timeout: 60_000 });

  await showMonthOf(page, s.handoff_friday);
  const friday = page.locator(`[data-date="${dateKey(s.handoff_friday)}"]`);
  await expect(friday.getByRole('button', { name: /Handoff: Friday handoff, 6:00 PM/ })).toBeVisible();
  // Not on the Thursday before (the old UTC-weekday bug put it there).
  const thursday = page.locator(`[data-date="${dateKey(addDays(s.handoff_friday, -1))}"]`);
  await expect(thursday.getByRole('button', { name: /Handoff: Friday handoff/ })).toHaveCount(0);

  // Create an event from the UI: Saturday after the handoff, 4:00-5:00 PM local.
  const sat = addDays(s.handoff_friday, 1);
  const title = `Swim lesson ${Date.now().toString(36)}`;
  await page.getByRole('button', { name: /Add an event/ }).click();
  await page.getByLabel('Event title (required)').fill(title);
  await page.getByLabel('Start time (required)').fill(`${sat}T16:00`);
  await page.getByLabel('End time (required)').fill(`${sat}T17:00`);
  await page.getByRole('button', { name: 'Add event', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });

  await showMonthOf(page, sat);
  const cell = page.locator(`[data-date="${dateKey(sat)}"]`);
  await expect(cell.getByText(title)).toBeVisible();
  await expect(cell.getByText(`4:00 PM`, { exact: false }).first()).toBeVisible();
});

test('flags on: custody tracker shows the 2-2-3 parent for each night', async ({ page }) => {
  const s = seed.on;
  await signIn(page, s.refresh_token);
  await page.goto('/schedule');
  await expect(page.getByRole('heading', { name: 'Schedule', exact: true })).toBeVisible({ timeout: 60_000 });
  const tracker = page.locator('section[aria-labelledby="custody-tracker-title"]');
  await expect(tracker).toBeVisible({ timeout: 30_000 });

  const cycle = 'AABBAAABBAABBB'; // parent A = "you" for this signed-in user
  const anchor = s.anchor_date as string;
  const [ay, am] = anchor.split('-').map(Number);
  let checked = 0;
  for (let k = 0; k < 14; k += 1) {
    const day = addDays(anchor, k);
    const [y, m] = day.split('-').map(Number);
    if (y !== ay || m !== am) break; // stay inside the month the tracker opens on
    const long = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC',
    }).replace(',', '');
    const who = cycle[k] === 'A' ? 'you' : 'Sam';
    await expect(tracker.getByRole('img', { name: new RegExp(`^${long}: (planned with|with) ${who}`) })).toBeVisible();
    checked += 1;
  }
  expect(checked).toBeGreaterThan(5);
});
