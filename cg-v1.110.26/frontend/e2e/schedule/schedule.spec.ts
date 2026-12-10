/**
 * Schedule page against a LOCAL stack, as a parent in Los Angeles.
 *
 * Seed first (backend):
 *   python -m scripts.e2e.seed_schedule_ui > /tmp/seed.json
 * Then:
 *   SCHED_SEED=/tmp/seed.json E2E_BASE_URL=http://localhost:3402 E2E_API_URL=http://localhost:8402 \
 *     npx playwright test e2e/schedule
 *
 * flags OFF (an admin turned schedule_v2 off): a weekly Friday 6 PM handoff
 * shows on the right Friday at 6:00 PM, and an event created from the UI lands
 * on its local day at its local time; the creator can edit and cancel it.
 * v2 (the default) in two timezones (browser in the family's zone):
 *   Los Angeles 2-2-3 Mondays 6 PM, New York week-on/week-off Sundays 7:30 PM:
 *   the tracker shows the right parent each night, the calendar shows each
 *   handoff on its local day at its local time.
 * legacy family switched to the default: first visit backfills it; the tracker
 * is filled in and every handoff it had is still on the calendar.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const API = (process.env.E2E_API_URL || 'http://localhost:8402') + '/api/v1';
const seed = JSON.parse(readFileSync(process.env.SCHED_SEED || '/tmp/seed.json', 'utf8'));

test.use({ timezoneId: 'America/Los_Angeles' });

const CYCLES: Record<string, string> = {
  '2-2-3': 'AABBAAABBAABBB',
  week_on_week_off: 'AAAAAAABBBBBBB',
};

const timeLabel = (iso: string) => {
  const [h, m] = iso.slice(11, 16).split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

async function expectTrackerCycle(page: Page, anchor: string, pattern: string) {
  const tracker = page.locator('section[aria-labelledby="custody-tracker-title"]');
  await expect(tracker).toBeVisible({ timeout: 30_000 });
  const cycle = CYCLES[pattern];
  const today = new Date().toLocaleDateString('en-CA');
  const [ty, tm] = today.split('-').map(Number);
  let checked = 0;
  for (let k = 0; k < 28; k += 1) {
    const day = addDays(anchor, k);
    const [y, m] = day.split('-').map(Number);
    if (y !== ty || m !== tm) continue; // the tracker opens on this month
    const long = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC',
    }).replace(',', '');
    const who = cycle[k % cycle.length] === 'A' ? 'you' : 'Sam';
    await expect(tracker.getByRole('img', { name: new RegExp(`^${long}: (planned with|with) ${who}`) })).toBeVisible();
    checked += 1;
  }
  return checked;
}

async function expectHandoffsOnCalendar(page: Page, handoffs: string[]) {
  let checked = 0;
  for (const local of handoffs.slice(0, 6)) {
    const day = local.slice(0, 10);
    await showMonthOf(page, day);
    const cell = page.locator(`[data-date="${dateKey(day)}"]`);
    await expect(cell.getByRole('button', { name: new RegExp(`Handoff: [^,]+, ${timeLabel(local)}`) }).first())
      .toBeVisible();
    // and not on the day before (UTC-date bugs put evening handoffs there)
    const before = page.locator(`[data-date="${dateKey(addDays(day, -1))}"]`);
    if (!handoffs.some((h) => h.startsWith(addDays(day, -1))) && (await before.count())) {
      await expect(before.getByRole('button', { name: new RegExp(`Handoff: [^,]+, ${timeLabel(local)}`) }))
        .toHaveCount(0);
    }
    checked += 1;
  }
  return checked;
}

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
    // the calendar's own button (the custody tracker has a "Next month" too)
    await page.locator('xpath=//button[@aria-label="Next month"][not(ancestor::section[@aria-labelledby="custody-tracker-title"])]').first().click();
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
  await expect(cell.getByText(title)).toBeVisible({ timeout: 20_000 });
  await expect(cell.getByText(`4:00 PM`, { exact: false }).first()).toBeVisible();

  // The creator edits it (new title, 5:00-6:00 PM) ...
  await cell.getByText(title).first().click();
  await page.getByRole('button', { name: 'Edit event' }).click();
  const renamed = `${title} (moved)`;
  await page.getByLabel('Title').fill(renamed);
  await page.getByLabel('Starts').fill(`${sat}T17:00`);
  await page.getByLabel('Ends').fill(`${sat}T18:00`);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
  await showMonthOf(page, sat);
  await expect(cell.getByText(renamed)).toBeVisible({ timeout: 20_000 });
  await expect(cell.getByText('5:00 PM', { exact: false }).first()).toBeVisible();

  // ... and cancels it: it leaves the calendar.
  await cell.getByText(renamed).first().click();
  await page.getByRole('button', { name: 'Cancel event' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
  await showMonthOf(page, sat);
  await expect(cell.getByText(renamed)).toHaveCount(0, { timeout: 20_000 });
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

test('v2 in Los Angeles: handoffs on the calendar at 6:00 PM local', async ({ page }) => {
  const s = seed.on;
  await signIn(page, s.refresh_token);
  await page.goto('/schedule');
  await expect(page.getByRole('heading', { name: 'Schedule', exact: true })).toBeVisible({ timeout: 60_000 });
  expect(await expectHandoffsOnCalendar(page, s.handoffs)).toBeGreaterThan(2);
});

test.describe('v2 in New York', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('tracker and calendar follow week-on/week-off, Sundays 7:30 PM', async ({ page }) => {
    const s = seed.on_ny;
    await signIn(page, s.refresh_token);
    await page.goto('/schedule');
    await expect(page.getByRole('heading', { name: 'Schedule', exact: true })).toBeVisible({ timeout: 60_000 });
    const nights = await expectTrackerCycle(page, s.anchor_date, s.pattern);
    expect(nights).toBeGreaterThan(0);
    expect(s.handoffs.every((h: string) => h.endsWith('T19:30:00'))).toBe(true);
    expect(await expectHandoffsOnCalendar(page, s.handoffs)).toBeGreaterThan(0);
  });
});

test.describe('existing family switched to v2 (Chicago)', () => {
  test.use({ timezoneId: 'America/Chicago' });

  test('first visit fills the tracker and keeps every handoff it had', async ({ page }) => {
    const s = seed.legacy;
    await signIn(page, s.refresh_token);
    await page.goto('/schedule');
    await expect(page.getByRole('heading', { name: 'Schedule', exact: true })).toBeVisible({ timeout: 60_000 });
    const tracker = page.locator('section[aria-labelledby="custody-tracker-title"]');
    await expect(tracker).toBeVisible({ timeout: 30_000 });
    // From today to the end of the month every night has a parent.
    const today = new Date().toLocaleDateString('en-CA');
    const [y, m, d] = today.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (let day = d; day <= last; day += 1) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const long = new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', {
        weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC',
      }).replace(',', '');
      await expect(tracker.getByRole('img', { name: new RegExp(`^${long}: (planned with|with) (you|Sam)`) }))
        .toBeVisible();
    }
    expect(s.handoffs.length).toBeGreaterThan(1);
    expect(await expectHandoffsOnCalendar(page, s.handoffs)).toBeGreaterThan(1);
  });
});
