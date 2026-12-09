/**
 * KidSpace parent proofs (docs/kidspace/PROOF.md: PAR-03, PAR-04).
 *
 * PAR-04: what a child watched and read is recorded per child by the playback
 * grants (title id and times only) and shown to both parents, and to nobody
 * else. Calls in the same list come from the call records; that part, other
 * families and the 90-day retention are proved in
 * backend/tests/security/test_kidspace_child_activity.py.
 *
 * PAR-03: the guided setup page lists the existing setup steps for each child,
 * in order, with what is done, and each step opens the page where it's done.
 */
import { expect, test } from '@playwright/test';
import { api, childLogin, parentToken, seed, signInParent, type Seed } from './helpers';

const API_V1 = (process.env.E2E_API_URL || 'http://localhost:8000').replace(/\/$/, '') + '/api/v1';
const FILM = 'Big Buck Bunny';

let s: Seed;
let otherChildId: string;
test.beforeAll(() => {
  s = seed();
  otherChildId = (s as Seed & { safety: { other_family_child: { id: string } } }).safety.other_family_child?.id;
  expect(otherChildId, 'seed has the other family child (re-run seed_local_kidspace)').toBeTruthy();
});

/** Calls the API as the child, the way the app does (the HttpOnly session cookie). */
async function asChild(path: string, cookie: string, body?: unknown) {
  const res = await fetch(`${API_V1}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `cg_child=${cookie}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = text;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data: data as Record<string, unknown> };
}

test.describe('KidSpace parent proof', () => {
  test('PAR-04 parents see what their child watched and read, per child, and nobody else can', async ({ page }) => {
    const parentA = await parentToken(s, 0);
    const parentB = await parentToken(s, 1);
    // Screen time must not stop the film (KS-08 may have set a limit).
    await api(`/kidcoms/settings/${s.family_file_id}`, { method: 'PUT', token: parentA, body: { media_daily_minutes: null } });

    // The child watches the film (start + a renewal) and opens the book.
    const child = await childLogin(s);
    const film = await asChild('/kidspace/playback/start', child.access_token, { kind: 'movie', id: s.movies[FILM] });
    expect(film.status, JSON.stringify(film.data)).toBe(200);
    const renew = await asChild('/kidspace/playback/renew', child.access_token, { grant: film.data.grant });
    expect(renew.status, JSON.stringify(renew.data)).toBe(200);
    const book = await asChild('/kidspace/playback/start', child.access_token, { kind: 'book', id: s.book_id });
    expect(book.status, JSON.stringify(book.data)).toBe(200);
    const bookTitle = String(book.data.title);

    // Both parents get the child's own history: title, kind, when, how long.
    for (const token of [parentA, parentB]) {
      const r = await api(`/kidspace-activity/children/${s.child.id}`, { token });
      expect(r.status).toBe(200);
      expect(r.data.child_name).toBe(s.child.name);
      expect(r.data.window_days).toBe(90);
      const items = r.data.items as { kind: string; title: string; at: string; duration_seconds: number }[];
      const movie = items.find((i) => i.kind === 'movie' && i.title === FILM);
      const read = items.find((i) => i.kind === 'book' && i.title === bookTitle);
      expect(movie, 'the film is in the history').toBeTruthy();
      expect(read, 'the book is in the history').toBeTruthy();
      expect(movie!.duration_seconds).toBeGreaterThanOrEqual(60);
      expect(Math.abs(Date.parse(`${movie!.at}Z`) - Date.now())).toBeLessThan(10 * 60 * 1000);
    }

    // Nobody else: the child itself, another family's child, no sign-in.
    const childTry = await asChild(`/kidspace-activity/children/${s.child.id}`, child.access_token);
    expect([401, 403]).toContain(childTry.status);
    const childBearer = await api(`/kidspace-activity/children/${s.child.id}`, { token: child.access_token });
    expect([401, 403]).toContain(childBearer.status);
    expect((await api(`/kidspace-activity/children/${otherChildId}`, { token: parentA })).status).toBe(404);
    expect((await api(`/kidspace-activity/children/${s.child.id}`)).status).toBe(401);

    // The parent page shows it under the child's name.
    await signInParent(page, s, 1);
    await page.goto(`/family-files/${s.family_file_id}/kidcoms`);
    await page.getByRole('link', { name: 'Activity', exact: true }).click();
    await expect(page).toHaveURL(/\/kidspace\/activity$/);
    const section = page.getByRole('region', { name: `What ${s.child.name} watched, read and who they called` });
    await expect(section).toBeVisible();
    const list = section.getByRole('list', { name: `${s.child.name}'s activity` });
    await expect(list.getByText(FILM).first()).toBeVisible();
    await expect(list.getByText(bookTitle).first()).toBeVisible();
    await expect(list.getByText('Watched').first()).toBeVisible();
    await expect(list.getByText('Read').first()).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('par-04-activity.png'), fullPage: true });
  });

  test('PAR-03 parents set up KidSpace in one guided flow', async ({ page }) => {
    const parent = await parentToken(s, 0);
    await api(`/kidcoms/settings/${s.family_file_id}`, { method: 'PUT', token: parent, body: { media_daily_minutes: null } });

    // The seeded child has consent and a sign-in; screen time is the next step.
    const before = await api(`/kidspace-setup/${s.family_file_id}`, { token: parent });
    expect(before.status).toBe(200);
    const maya = (before.data.children as { child_id: string; next_step: string; complete: boolean; steps: { key: string; done: boolean }[] }[])
      .find((c) => c.child_id === s.child.id)!;
    expect(maya.steps.map((st) => st.key)).toEqual(['consent', 'login', 'screen_time', 'contacts', 'content']);
    expect(maya.steps.slice(0, 2).every((st) => st.done)).toBe(true);
    expect(maya.next_step).toBe('screen_time');
    expect(maya.complete).toBe(false);
    // Only the family's parents.
    expect((await api(`/kidspace-setup/${s.family_file_id}`)).status).toBe(401);

    await signInParent(page, s, 0);
    await page.goto(`/family-files/${s.family_file_id}/kidcoms`);
    await page.getByRole('link', { name: 'Set up KidSpace', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Set up KidSpace' })).toBeVisible();
    const card = page.getByRole('region', { name: s.child.name });
    await expect(card.getByText('2 of 3 steps done')).toBeVisible();
    await expect(card.getByRole('link', { name: /^Step 1: Give permission for KidSpace\. Done/ })).toBeVisible();
    await expect(card.getByRole('link', { name: /^Step 2: Create a sign-in name and PIN\. Done/ })).toBeVisible();
    const next = card.getByRole('link', { name: /^Step 3: Set a daily screen-time limit\. Next/ });
    await expect(next).toHaveAttribute('aria-current', 'step');
    await page.screenshot({ path: test.info().outputPath('par-03-setup-before.png'), fullPage: true });

    // Each step opens the page where it's done.
    await next.click();
    await expect(page).toHaveURL(/\/kidcoms\/settings#ks-media-title$/);
    await expect(page.getByRole('heading', { name: 'KidSpace videos and books' })).toBeVisible();
    await page.goBack();
    await card.getByRole('link', { name: /^Step 2: / }).click();
    await expect(page).toHaveURL(/\/my-circle\?setup=login/);
    await expect(page.getByRole('dialog', { name: 'Set up a child account' })).toBeVisible();

    // Doing the step (here through the same settings API the page uses) completes the flow.
    await api(`/kidcoms/settings/${s.family_file_id}`, { method: 'PUT', token: parent, body: { media_daily_minutes: 60 } });
    try {
      await page.goto(`/family-files/${s.family_file_id}/kidspace/setup`);
      await expect(card.getByText(`${s.child.name} is ready for KidSpace`)).toBeVisible();
      await expect(card.getByRole('link', { name: /^Step 3: Set a daily screen-time limit\. Done\. 60 minutes a day/ })).toBeVisible();
      await page.screenshot({ path: test.info().outputPath('par-03-setup-done.png'), fullPage: true });
    } finally {
      await api(`/kidcoms/settings/${s.family_file_id}`, { method: 'PUT', token: parent, body: { media_daily_minutes: null } });
    }
  });
});
