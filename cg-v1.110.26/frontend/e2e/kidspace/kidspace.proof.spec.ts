/**
 * KidSpace proof suite. Each test id matches a row in docs/kidspace/PROOF.md.
 * Proven rows must pass. "not yet:" rows are known gaps (test.fail): they
 * pass while the gap is there and fail once it is fixed, so the proof list
 * and this file change in the same PR.
 */
import { expect, test } from '@playwright/test';
import { api, childLogin, parentToken, seed, signInChild, stamp, type Seed } from './helpers';

let s: Seed;
test.beforeAll(() => { s = seed(); });

// Not serial: each test stands alone, so one failure doesn't hide the rest.
test.describe('KidSpace proof', () => {
  test('KS-01 a child signs in with their username and PIN', async ({ page }) => {
    await page.goto(`/my-circle/child?family=${s.family_file_id}`);
    await page.getByLabel('Username').fill(s.child.username);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    for (const d of s.child.pin) await page.getByRole('button', { name: d, exact: true }).click();
    await page.getByRole('button', { name: 'Go', exact: true }).click();
    await expect(page).toHaveURL(/\/my-circle\/child\/dashboard/, { timeout: 60_000 });
    await expect(page.getByText(s.child.name, { exact: true }).first()).toBeVisible();
  });

  test('KS-02 a wrong PIN is refused', async () => {
    const r = await api('/my-circle/child-users/login', {
      method: 'POST',
      body: { family_file_id: s.family_file_id, username: s.child.username, pin: '0000' },
    });
    expect([401, 403]).toContain(r.status);
    // Clear the failed attempt so later sign-ins aren't affected.
    await childLogin(s, { fresh: true });
  });

  test('KS-03 a parent message reaches the child, and the child can reply', async ({ page }) => {
    const parent = await parentToken(s);
    const hello = stamp('Hi Maya, story at 7?');
    const sent = await api(`/family-messaging/threads/${s.child.id}/messages`, { method: 'POST', token: parent, body: { content: hello } });
    expect(sent.status).toBe(201);

    await signInChild(page, s);
    await page.goto('/my-circle/child/messages');
    await expect(page.getByText(hello)).toBeVisible({ timeout: 60_000 });
    const reply = stamp('Yes please!');
    await page.getByLabel('Type a message').fill(reply);
    await page.getByLabel('Type a message').press('Enter');
    await expect(page.getByText(reply)).toBeVisible();

    // The reply is checked by ARIA before it's stored, so give the server a moment.
    await expect.poll(async () => JSON.stringify((await api(`/family-messaging/threads/${s.child.id}/messages`, { token: parent })).data),
      { timeout: 30_000 }).toContain(reply);
  });

  test('KS-04 a child can message an approved contact', async ({ page }) => {
    const token = await signInChild(page, s);
    await page.goto('/my-circle/child/my-circle-page');
    await page.getByRole('button', { name: `Message ${s.contact.name}` }).click();
    await expect(page).toHaveURL(new RegExp(`/chat/${s.contact.id}`), { timeout: 60_000 });
    const hi = stamp('Hi Grandma!');
    await page.getByLabel('Type a message').fill(hi);
    await page.getByLabel('Type a message').press('Enter');
    await expect(page.getByText(hi)).toBeVisible();

    await expect.poll(async () => JSON.stringify((await api(`/circle-messages/child/${s.child.id}/contact/${s.contact.id}`, { token })).data),
      { timeout: 30_000 }).toContain(hi);
  });

  // KS-05 and KS-06 use the same title: Blender's full 1080p film, streamed from
  // the Internet Archive (other hosts refuse CI runners).
  const FILM = 'Big Buck Bunny';
  async function playFilm(page: import('@playwright/test').Page) {
    await signInChild(page, s);
    await page.goto(`/my-circle/child/movies/${s.movies[FILM]}`);
    await page.getByRole('button', { name: 'Play video' }).click();
    const video = page.locator('video').first();
    await expect(video).toBeVisible({ timeout: 60_000 });
    // Muted so autoplay is allowed; then prove the picture is moving.
    await video.evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play().catch(() => undefined); });
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 60_000 }).toBeGreaterThan(2);
    const info = await video.evaluate((v: HTMLVideoElement) => ({ h: v.videoHeight, d: v.duration, src: v.currentSrc }));
    expect(info.src).toContain('/api/v1/kidspace/playback/media/');
    return info;
  }

  test('KS-05 movies play in full HD through KidSpace\'s own media stream', async ({ page }) => {
    expect((await playFilm(page)).h).toBeGreaterThanOrEqual(1080);
  });

  test('KS-06 a full-length film plays', async ({ page }) => {
    expect((await playFilm(page)).d).toBeGreaterThan(9 * 60); // the whole 10-minute film
  });

  test('KS-07 watching counts toward the daily screen time', async () => {
    const child = await childLogin(s);
    const usage = await api('/kidspace/usage/today', { token: child.access_token });
    expect(usage.status).toBe(200);
    expect(usage.data.used_minutes).toBeGreaterThanOrEqual(1);
  });

  test('KS-08 when the daily limit is used up, a movie will not start', async ({ page }) => {
    const parent = await parentToken(s);
    const child = await childLogin(s);
    const used = (await api('/kidspace/usage/today', { token: child.access_token })).data.used_minutes;
    const set = await api(`/kidcoms/settings/${s.family_file_id}`, { method: 'PUT', token: parent, body: { media_daily_minutes: Math.max(1, used) } });
    expect(set.status).toBe(200);
    try {
      const start = await api('/kidspace/playback/start', {
        method: 'POST', token: child.access_token, body: { kind: 'movie', id: s.movies[FILM] },
      });
      expect(start.status).toBe(403);
      expect(JSON.stringify(start.data)).toContain('time_up');

      await signInChild(page, s);
      await page.goto(`/my-circle/child/movies/${s.movies[FILM]}`);
      await page.getByRole('button', { name: 'Play video' }).click();
      await expect(page.getByText(/time/i).filter({ hasText: /up|tomorrow|done/i }).first()).toBeVisible({ timeout: 30_000 });
    } finally {
      await api(`/kidcoms/settings/${s.family_file_id}`, { method: 'PUT', token: parent, body: { media_daily_minutes: null } });
    }
  });

  test('KS-09 a child can open a book and turn the page', async ({ page }) => {
    await signInChild(page, s);
    await page.goto(`/my-circle/child/library/${s.book_id}`);
    await expect(page.getByText('1 / 6')).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByText('2 / 6')).toBeVisible();
  });

  test('KS-10 a child marks a chore done and a parent approves it', async ({ page }) => {
    const parent = await parentToken(s);
    const token = await signInChild(page, s);
    const mine = await api('/chores/mine', { token });
    const chore = (mine.data.items ?? mine.data).find((c: { status: string }) => c.status === 'pending');
    test.skip(!chore, 'No pending chore left: re-run the seed.');

    await page.goto('/my-circle/child/chores');
    const card = page.locator('div').filter({ hasText: chore.title }).filter({ has: page.getByRole('button', { name: /I did it/ }) }).last();
    await card.getByRole('button', { name: /I did it/ }).click();
    await page.getByRole('button', { name: 'Mark done' }).click();
    await page.getByRole('tab', { name: 'All' }).click();
    await expect(page.locator('div').filter({ hasText: chore.title }).getByText('Waiting on parent').first()).toBeVisible();

    const ok = await api(`/chores/${chore.id}/approve`, { method: 'POST', token: parent, body: {} });
    expect(ok.status).toBe(200);
    expect(ok.data.status).toBe('approved');
  });

  test('KS-11 the rewards shop shows the rewards parents set up', async ({ page }) => {
    await signInChild(page, s);
    await page.goto('/my-circle/child/rewards');
    for (const t of ['Pick the movie night film', 'Extra 15 minutes of games', 'Pancake breakfast']) {
      await expect(page.getByText(t)).toBeVisible({ timeout: 60_000 });
    }
  });

  test('KS-12 "I need help" tells the child their parents know', async ({ page }) => {
    await signInChild(page, s);
    await page.goto('/my-circle/child/rewards');
    await page.getByRole('button', { name: /I need help/ }).click();
    const sent = page.waitForResponse((r) => r.url().includes('/circle-messages/child/sos'));
    await page.getByRole('button', { name: /Tell my parents now/ }).click();
    expect((await sent).status()).toBe(202);
    await expect(page.getByText('Your parents know')).toBeVisible();
  });

  // ── Known gaps (Phase 1). These pass while the gap exists. ────────────

  test('KS-G1 not yet: a child adds a plan from Home', async () => {
    test.fail(true, 'POST /events/child/create returns 500 (timezone-aware time into a naive column)');
    const child = await childLogin(s);
    const start = new Date(Date.now() + 86_400_000);
    const r = await api('/events/child/create', {
      method: 'POST', token: child.access_token,
      body: { title: 'Reading Time', event_type: 'reading_time', start_time: start.toISOString(), end_time: new Date(start.getTime() + 3_600_000).toISOString(), invite_parents: 'both' },
    });
    expect(r.status).toBe(201);
  });

  test('KS-G2 not yet: a child messages a parent from the People page', async ({ page }) => {
    test.fail(true, 'The chat page sends parents as circle contacts, which the API refuses');
    const parent = await parentToken(s);
    await signInChild(page, s);
    await page.goto('/my-circle/child/my-circle-page');
    await page.getByRole('button', { name: 'Message Alex' }).click();
    const hi = stamp('Hi Alex');
    await page.getByLabel('Type a message').fill(hi);
    await page.getByLabel('Type a message').press('Enter');
    // Proven only when it arrives in Alex's inbox with Maya.
    await expect.poll(async () => JSON.stringify((await api(`/family-messaging/threads/${s.child.id}/messages`, { token: parent })).data),
      { timeout: 30_000 }).toContain(hi);
  });

  test('KS-G3 not yet: with no wallet, the child sees "ask a parent"', async ({ page }) => {
    test.fail(true, 'The wallet page shows a generic error instead of the API\'s friendly message');
    await signInChild(page, s);
    await page.goto('/my-circle/child/wallet');
    await expect(page.getByText(/ask a parent/i)).toBeVisible({ timeout: 30_000 });
  });
});
