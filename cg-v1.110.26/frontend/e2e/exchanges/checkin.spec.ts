/**
 * Handoff check-in from the schedule page, with a mocked GPS position.
 *
 * Needs a running backend + frontend on a seeded LOCAL database
 * (backend/scripts/dev/seed_local_family.py prints the two refresh tokens):
 *
 *   E2E_BASE_URL=http://localhost:3403 E2E_API_URL=http://localhost:8403 \
 *   E2E_FAMILY_ID=... E2E_REFRESH_A=... E2E_REFRESH_B=... \
 *     pnpm exec playwright test e2e/exchanges/checkin.spec.ts
 */
import { expect, test } from '@playwright/test';

const API = (process.env.E2E_API_URL || 'http://localhost:8000').replace(/\/$/, '') + '/api/v1';
const FAMILY = process.env.E2E_FAMILY_ID || '';
const REFRESH_A = process.env.E2E_REFRESH_A || '';
const REFRESH_B = process.env.E2E_REFRESH_B || '';
const CENTER = { latitude: 34.052235, longitude: -118.243683 };

async function token(refresh: string): Promise<string> {
  const res = await fetch(`${API}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refresh }),
  });
  expect(res.status, 'sign-in for the test').toBe(200);
  return (await res.json()).access_token;
}

test.skip(!FAMILY || !REFRESH_A || !REFRESH_B, 'needs E2E_FAMILY_ID / E2E_REFRESH_A / E2E_REFRESH_B');

test('parent opens an upcoming handoff and checks in with GPS', async ({ page, context }) => {
  // Alex creates a pickup in 10 minutes at a geofenced location, the way the web form does.
  const title = `E2E handoff ${Date.now().toString(36)}`;
  const alex = await token(REFRESH_A);
  const created = await fetch(`${API}/exchanges/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${alex}` },
    body: JSON.stringify({
      case_id: FAMILY, exchange_type: 'pickup', title,
      scheduled_time: new Date(Date.now() + 10 * 60_000).toISOString(),
      location: 'Library, 630 W 5th St', location_lat: CENTER.latitude, location_lng: CENTER.longitude,
      geofence_radius_meters: 100, silent_handoff_enabled: true,
      check_in_window_before_minutes: 15, check_in_window_after_minutes: 25,
    }),
  });
  expect(created.status, await created.clone().text()).toBe(201);

  // Sam (the parent handing over) is ~40 m from the spot.
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: CENTER.latitude + 40 / 111_195, longitude: CENTER.longitude, accuracy: 8 });

  await page.goto('/');
  await page.evaluate(async ({ apiUrl, refresh }) => {
    const res = await fetch(`${apiUrl}/auth/refresh`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refresh }),
    });
    const d = await res.json();
    localStorage.setItem('user', JSON.stringify(d.user));
  }, { apiUrl: API, refresh: REFRESH_B });

  await page.goto('/schedule');
  const chip = page.getByRole('button', { name: new RegExp(`Handoff: ${title}`) }).first();
  await expect(chip).toBeVisible({ timeout: 60_000 });
  await chip.click();

  await expect(page.getByRole('dialog')).toBeVisible();
  const checkInButton = page.getByRole('button', { name: /Check in with GPS/i });
  await expect(checkInButton).toBeEnabled({ timeout: 30_000 });

  const [request] = await Promise.all([
    page.waitForRequest((r) => /\/exchanges\/instances\/[^/]+\/check-in\/gps$/.test(r.url()) && r.method() === 'POST'),
    checkInButton.click(),
  ]);
  const body = request.postDataJSON();
  expect(body.latitude).toBeCloseTo(CENTER.latitude + 40 / 111_195, 6);
  expect(body.longitude).toBeCloseTo(CENTER.longitude, 6);
  const response = await request.response();
  expect(response?.status()).toBe(200);
  const instance = await response!.json();
  expect(instance.from_parent_checked_in).toBe(true);
  expect(instance.from_parent_in_geofence).toBe(true);

  await expect(page.getByText("You're checked in")).toBeVisible();
  await expect(page.getByText(/At the handoff location/)).toBeVisible();
  await page.screenshot({ path: 'e2e/exchanges/checkin-result.png' });
});
