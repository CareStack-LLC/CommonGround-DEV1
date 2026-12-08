/**
 * KidSpace proof suite. Each test id matches a row in docs/kidspace/PROOF.md.
 * Proven rows must pass. "not yet:" rows are known gaps (test.fail): they
 * pass while the gap is there and fail once it is fixed, so the proof list
 * and this file change in the same PR.
 */
import { expect, test } from '@playwright/test';
import { api, childLogin, parentToken, seed, signInChild, signInParent, stamp, type Seed } from './helpers';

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

  test('KS-G1 a child adds a plan from Home, at the time they picked', async ({ page }) => {
    await signInChild(page, s);
    await page.goto('/my-circle/child/dashboard');
    await page.getByRole('button', { name: /Add something/ }).first().click();
    await page.getByRole('button', { name: 'Reading Time' }).click();
    const title = stamp('Reading Time');
    await page.getByLabel('What is it called?').fill(title);
    // Tomorrow, 5:30 pm on the child's own clock.
    const day = await page.evaluate(() => {
      const d = new Date(Date.now() + 86_400_000);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    await page.getByLabel('Day').fill(day);
    await page.getByLabel('Time').fill('17:30');
    await page.getByRole('button', { name: 'Add it' }).click();
    await expect(page.getByText("It's on your calendar")).toBeVisible();

    // Stored once, and read back at the same local time (no timezone drift).
    const child = await childLogin(s);
    const up = await api('/events/child/upcoming?limit=50', { token: child.access_token });
    expect(up.status).toBe(200);
    const ev = (up.data as Array<{ title: string; start_time: string }>).find((e) => e.title === title);
    expect(ev, 'the plan is on the calendar').toBeTruthy();
    const local = await page.evaluate((iso) => {
      const d = new Date(iso);
      return [d.getHours(), d.getMinutes()];
    }, ev!.start_time);
    expect(local).toEqual([17, 30]);
  });

  test('KS-G2 a child messages a parent from the People page', async ({ page }) => {
    const parent = await parentToken(s);
    await signInChild(page, s);
    await page.goto('/my-circle/child/my-circle-page');
    await page.getByRole('button', { name: `Message ${s.parents[0].name}` }).click();
    await expect(page).toHaveURL(/\/my-circle\/child\/messages/, { timeout: 60_000 });
    const hi = stamp(`Hi ${s.parents[0].name}`);
    await page.getByLabel('Type a message').fill(hi);
    await page.getByLabel('Type a message').press('Enter');
    // Proven only when it arrives in the parent's thread with the child.
    await expect.poll(async () => JSON.stringify((await api(`/family-messaging/threads/${s.child.id}/messages`, { token: parent })).data),
      { timeout: 30_000 }).toContain(hi);
  });

  test('KS-G3 with no wallet, the child is told to ask a parent', async ({ page }) => {
    await signInChild(page, s);
    await page.goto('/my-circle/child/wallet');
    await expect(page.getByText(/ask a parent/i)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/couldn.t open your wallet/i)).toHaveCount(0);
  });

  test('KS-13 "I need help" never covers Send', async ({ page }) => {
    await signInChild(page, s);
    await page.goto('/my-circle/child/messages');
    const send = page.getByRole('button', { name: 'Send message' });
    await expect(send).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'I need help' })).toBeVisible();
    const box = (await send.boundingBox())!;
    const hit = await page.evaluate(([x, y]) =>
      document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label'),
      [box.x + box.width / 2, box.y + box.height / 2]);
    expect(hit).toBe('Send message');
  });

  // ── Safety ────────────────────────────────────────────────────────────

  test('SAFE-01 "I need help" reaches both parents with push off', async ({ page, browser }) => {
    // The seeded parents have no push subscriptions: push delivers nothing.
    const tokens = [await parentToken(s, 0), await parentToken(s, 1)];
    for (const t of tokens) {
      const old = await api('/notifications?unread_only=true&limit=200', { token: t });
      const ids = (old.data.items as Array<{ id: string; notification_type: string }>)
        .filter((n) => n.notification_type === 'child_sos').map((n) => n.id);
      if (ids.length) await api('/notifications/mark-read', { method: 'POST', token: t, body: { notification_ids: ids } });
    }

    await signInChild(page, s);
    await page.goto('/my-circle/child/messages');
    await page.getByRole('button', { name: 'I need help' }).click();
    const sent = page.waitForResponse((r) => r.url().includes('/circle-messages/child/sos'));
    await page.getByRole('button', { name: /Tell my parents now/ }).click();
    const res = await sent;
    expect(res.status()).toBe(202);
    const body = await res.json();
    expect(body.parents_notified).toBe(2);
    expect(body.push_sent).toBe(0);
    await expect(page.getByText('Your parents know')).toBeVisible();

    // Both parents have it in their inbox, saying where the child was.
    for (const t of tokens) {
      const inbox = await api('/notifications?unread_only=true&limit=20', { token: t });
      const sos = (inbox.data.items as Array<{ notification_type: string; title: string; body: string }>)
        .filter((n) => n.notification_type === 'child_sos');
      expect(sos.length).toBe(1);
      expect(sos[0].title).toBe(`${s.child.name} needs help`);
      expect(sos[0].body).toContain('from messages');
    }

    // And a parent sees it on screen in the app, without push.
    const ctx = await browser.newContext();
    const parentPage = await ctx.newPage();
    await signInParent(parentPage, s, 0);
    await parentPage.goto('/dashboard');
    const banner = parentPage.getByRole('alert').filter({ hasText: `${s.child.name} needs help` });
    await expect(banner).toBeVisible({ timeout: 60_000 });
    await parentPage.getByRole('button', { name: "I'm checking on them" }).click();
    await expect(banner).toHaveCount(0);
    await ctx.close();
  });

  test('SAFE-01b the help button shows after PIN sign-in without a reload', async ({ page }) => {
    await page.goto(`/my-circle/child?family=${s.family_file_id}`);
    await page.evaluate(() => localStorage.clear());
    await page.goto(`/my-circle/child?family=${s.family_file_id}`);
    await page.getByLabel('Username').fill(s.child.username);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    for (const d of s.child.pin) await page.getByRole('button', { name: d, exact: true }).click();
    await page.getByRole('button', { name: 'Go', exact: true }).click();
    await expect(page).toHaveURL(/\/my-circle\/child\/dashboard/, { timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'I need help' })).toBeVisible();
  });
});
