/**
 * KidSpace video calls on a REAL Daily room, two browsers each, fake camera
 * and microphone, under the production security headers.
 *
 *   A. Child calls a parent → parent answers → both joined, both receive
 *      tracks → a game opens on both (ArcadeMode app messages) → the child
 *      hangs up → the session is ended on the server and the room is gone.
 *   B. Child calls a circle contact (Grandma Rosa) → she answers → the
 *      contact's speech monitor starts its clock on the join and receives
 *      her uploads → a game opens on both → hang-up ends it on the server.
 *   C. Goodnight call (1 minute) → parent answers → timer runs on both →
 *      the server ends the call at the timer ("Time for bed").
 *
 * See playwright.calls.config.ts for what must be running. DAILY_API_KEY is
 * read from the environment and never printed.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  test,
  expect,
  request as pwRequest,
  type Browser,
  type BrowserContext,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

/** The backend's env file (local runs): the seed needs its settings, and the
 * Daily key can come from it. Values are never printed. */
function backendEnv(): Record<string, string> {
  const file = process.env.CALLS_BACKEND_ENV_FILE;
  if (!file) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}
const BACKEND_ENV = backendEnv();

const API = process.env.CALLS_API_URL || 'http://localhost:8010';
const DAILY_KEY = process.env.DAILY_API_KEY || BACKEND_ENV.DAILY_API_KEY || '';
const CHILD_PIN = process.env.KIDSPACE_TEST_CHILD_PIN || '2468';
const CONTACT_PASSWORD = process.env.KIDSPACE_TEST_CONTACT_PASSWORD || 'local-test-only-Rosa-2026';
const BACKEND_DIR = path.resolve(__dirname, '../../../backend');
const PYTHON = process.env.CALLS_PYTHON || 'python3';
const LOCAL_DB = 'postgresql+asyncpg://postgres:postgres@localhost:5432/cg_local_app';
const SHOTS = path.resolve(__dirname, '../../test-results/kidspace-calls/shots');

interface Seed {
  family_file_id: string;
  child_id: string;
  child_username: string;
  contact_email: string;
  parent_a_id: string;
  parent_a_refresh: string;
  parent_b_refresh: string;
}

let seed: Seed;
let daily: APIRequestContext;
let api: APIRequestContext;
let parentToken = '';

test.beforeAll(async () => {
  expect(DAILY_KEY, 'DAILY_API_KEY must be set: this proof never fakes Daily').not.toBe('');
  const dbUrl = process.env.CALLS_DATABASE_URL || LOCAL_DB;
  expect(new URL(dbUrl.replace('+asyncpg', '')).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  const out = execFileSync(PYTHON, ['-m', 'scripts.dev.seed_local_calls'], {
    cwd: BACKEND_DIR,
    env: { ...BACKEND_ENV, ...process.env, DATABASE_URL: dbUrl },
    encoding: 'utf8',
  });
  seed = JSON.parse(out.trim().split('\n').pop() as string);

  daily = await pwRequest.newContext({
    baseURL: 'https://api.daily.co/v1/',
    extraHTTPHeaders: { Authorization: `Bearer ${DAILY_KEY}` },
  });
  api = await pwRequest.newContext({ baseURL: `${API}/api/v1/` });
  // Parent B's sign-in is for server-side checks; parent A uses the browser.
  const r = await api.post('auth/refresh', { data: { refresh_token: seed.parent_b_refresh } });
  expect(r.ok(), `parent B sign-in: ${r.status()}`).toBeTruthy();
  parentToken = (await r.json()).access_token;
  // Short Goodnight calls so the server-side end is observable.
  const s = await api.put(`call-windows/family/${seed.family_file_id}/settings`, {
    headers: { Authorization: `Bearer ${parentToken}` },
    data: { goodnight_minutes: 1 },
  });
  expect(s.ok(), `goodnight settings: ${s.status()}`).toBeTruthy();
});

test.afterAll(async () => {
  await daily?.dispose();
  await api?.dispose();
});

// --- helpers -------------------------------------------------------------

async function newCtx(browser: Browser, name: string): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    permissions: ['camera', 'microphone'],
    recordVideo: { dir: path.resolve(__dirname, `../../test-results/kidspace-calls/video-${name}`) },
    viewport: { width: 1100, height: 760 },
  });
  // The child's on-device wellbeing listener (Web Speech API, processLocally)
  // crashes headless Chrome's renderer once a call with fake media is live.
  // It is hidden here so the call itself can be proven; it stays UNPROVEN.
  // Set CALLS_KEEP_SPEECH=1 to run with it.
  if (process.env.CALLS_KEEP_SPEECH !== '1') {
    await ctx.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      delete w.SpeechRecognition;
      delete w.webkitSpeechRecognition;
    });
  }
  return ctx;
}

/** Fail on any CSP violation or uncaught error in the page. */
function guard(page: Page, who: string, problems: string[]) {
  page.on('console', (m) => {
    const t = m.text();
    if (!/Content Security Policy|Refused to (load|execute|connect)|unsafe-eval/i.test(t)) return;
    // Google Analytics collection is blocked by the CSP on every page; that is
    // a separate, pre-existing gap (reported in the PR), not part of calls.
    if (/google\.com\/g\/collect|google-analytics|googletagmanager/i.test(t)) return;
    problems.push(`${who} CSP: ${t.slice(0, 300)}`);
  });
  page.on('pageerror', (e) => problems.push(`${who} pageerror: ${e.message}`));
  page.on('crash', () => problems.push(`${who} renderer crashed`));
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function childSignIn(page: Page) {
  await page.goto(`/my-circle/child?family=${seed.family_file_id}`);
  await page.locator('#kid-username').fill(seed.child_username);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.locator('#kid-pin').fill(CHILD_PIN);
  await page.getByRole('button', { name: /^\s*Go$/ }).click();
  await page.waitForURL(/\/my-circle\/child\/dashboard/);
}

async function parentSignIn(page: Page) {
  await page.goto('/');
  await page.evaluate(
    async ({ api, token }) => {
      const r = await fetch(`${api}/api/v1/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: token }),
      });
      const d = await r.json();
      localStorage.setItem('user', JSON.stringify(d.user));
    },
    { api: API, token: seed.parent_a_refresh },
  );
}

/** The child's / contact's session token, from the HttpOnly cookie the server set at sign-in. */
async function sessionCookie(page: Page, name: 'cg_child' | 'cg_circle'): Promise<string> {
  return (await page.context().cookies()).find((c) => c.name === name)?.value || '';
}

async function contactSignIn(page: Page) {
  await page.goto('/my-circle/contact');
  await page.locator('#circle-email').fill(seed.contact_email);
  await page.locator('#circle-password').fill(CONTACT_PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL(/\/my-circle\/contact\/dashboard/);
}

/**
 * The other person's media as this page sees it: <video> elements decoding a
 * live REMOTE track (frames have arrived: videoWidth > 0), and <audio>
 * elements playing a live remote track. Chrome's fake camera/mic tracks are
 * labelled "fake_...", tracks received over WebRTC are not, so a local
 * preview never counts.
 */
async function media(page: Page) {
  return page.evaluate(() => {
    const remote = (s: MediaProvider | null, kind: 'audio' | 'video') =>
      !!s && 'getTracks' in s && (s as MediaStream).getTracks()
        .some((t) => t.kind === kind && t.readyState === 'live' && !/fake/i.test(t.label));
    const videos = [...document.querySelectorAll('video')].filter((v) => v.videoWidth > 0 && remote(v.srcObject, 'video'));
    const audios = [...document.querySelectorAll('audio')].filter((a) => !a.paused && remote(a.srcObject, 'audio'));
    return { remoteVideos: videos.length, remoteAudios: audios.length };
  });
}

/** What every <video>/<audio> element is showing (attached to the report on failure). */
async function mediaDetail(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll('video, audio')].map((el) => {
    const m = el as HTMLMediaElement;
    const s = m.srcObject as MediaStream | null;
    return {
      tag: el.tagName, paused: m.paused, w: (el as HTMLVideoElement).videoWidth ?? null,
      tracks: s && 'getTracks' in s ? s.getTracks().map((t) => `${t.kind}:${t.readyState}:${t.muted ? 'muted' : 'unmuted'}:${t.label.slice(0, 12)}`) : null,
    };
  }));
}

async function expectTwoWayMedia(page: Page) {
  try {
    await expect.poll(async () => (await media(page)).remoteVideos, { timeout: 45_000 }).toBeGreaterThanOrEqual(1);
  } catch (e) {
    test.info().annotations.push({ type: 'media-detail', description: JSON.stringify(await mediaDetail(page)) });
    console.log('MEDIA-DETAIL', page.url(), JSON.stringify(await mediaDetail(page)));
    throw e;
  }
  await expect.poll(async () => (await media(page)).remoteAudios, { timeout: 45_000 }).toBeGreaterThanOrEqual(1);
}

/** The element is what a child would actually see there (nothing covers it). */
async function expectOnTop(locator: ReturnType<Page['locator']>) {
  await expect(locator).toBeVisible();
  await expect.poll(() => locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (el === hit || el.contains(hit));
  })).toBe(true);
}

function roomName(roomUrl: string) {
  return new URL(roomUrl).pathname.replace(/^\//, '');
}

async function presence(room: string): Promise<number> {
  const r = await daily.get(`rooms/${room}/presence`);
  if (!r.ok()) return -1;
  return (await r.json()).total_count ?? 0;
}

async function sessionStatus(sessionId: string): Promise<string> {
  try {
    const r = await api.get(`kidcoms/sessions/${sessionId}`, { headers: { Authorization: `Bearer ${parentToken}` } });
    return (await r.json()).status;
  } catch {
    return 'unreachable'; // a dropped local connection; the poll asks again
  }
}

async function childSession(page: Page): Promise<{ sessionId: string; roomUrl: string }> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('child_call_session') || '{}'));
}

async function openGameOnBoth(opener: Page, other: Page, openButton: RegExp) {
  await opener.getByRole('button', { name: openButton }).click();
  const games = opener.getByRole('dialog', { name: 'Games' });
  await expect(games.getByText(/Play together with/)).toBeVisible();
  await games.getByRole('button', { name: /Tic Tac Toe/ }).first().click();
  await expect(opener.getByRole('heading', { name: 'Tic Tac Toe' })).toBeVisible();
  // The app message reaches the other side and opens the same game there.
  await expect(other.getByRole('dialog', { name: 'Games' })).toBeVisible();
  await expect(other.getByRole('heading', { name: 'Tic Tac Toe' })).toBeVisible();
}

async function closeGames(page: Page) {
  const games = page.getByRole('dialog', { name: 'Games' });
  const leave = games.getByRole('button', { name: 'Leave game' });
  if (await leave.isVisible()) await leave.click();
  await games.getByRole('button', { name: 'Close games' }).click();
  await expect(games).toBeHidden();
}

/** The parent is already on the Family File page when the child calls. */
async function parentWaits(parent: Page) {
  await parent.goto(`/family-files/${seed.family_file_id}`);
  await expect(parent.getByRole('heading').first()).toBeVisible();
}

async function parentAnswers(parent: Page) {
  // The ring must show up while the page is open (the banner polls every 5 s).
  await parent.getByRole('button', { name: /Join Call/ }).click({ timeout: 12_000 });
  await parent.waitForURL(/\/kidcoms\/session\//);
  await expect(parent.getByText('Connected')).toBeVisible({ timeout: 45_000 });
}

// --- the proof -------------------------------------------------------------

test('production headers: CSP has no unsafe-eval and allows Daily', async ({ request }) => {
  const res = await request.get('/my-circle/child');
  const csp = res.headers()['content-security-policy'] || '';
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toContain('unsafe-eval');
  expect(csp).toContain('https://*.daily.co');
});

test('A: child calls a parent, both see and hear each other, play a game, hang-up ends it', async ({ browser }) => {
  const problems: string[] = [];
  const childCtx = await newCtx(browser, 'A-child');
  const parentCtx = await newCtx(browser, 'A-parent');
  const child = await childCtx.newPage();
  const parent = await parentCtx.newPage();
  guard(child, 'child', problems);
  guard(parent, 'parent', problems);

  await childSignIn(child);
  await parentSignIn(parent);
  await parentWaits(parent);

  await child.goto('/my-circle/child/my-circle-page');
  await child.getByRole('button', { name: 'Video call Alex' }).click();
  await child.waitForURL(/\/my-circle\/child\/call\?session=/);
  const { sessionId, roomUrl } = await childSession(child);
  const room = roomName(roomUrl);

  await parentAnswers(parent);
  await expect(child.getByText('Talking with Alex')).toBeVisible({ timeout: 45_000 });

  await expect.poll(() => presence(room), { timeout: 30_000 }).toBe(2);
  await expectTwoWayMedia(child);
  await expectTwoWayMedia(parent);
  expect(await sessionStatus(sessionId)).toBe('active');
  await shot(child, 'A-1-child-in-call');
  await shot(parent, 'A-1-parent-in-call');

  await openGameOnBoth(child, parent, /Play games/);
  await shot(child, 'A-2-child-game');
  await shot(parent, 'A-2-parent-game');

  await closeGames(child);
  await child.getByRole('button', { name: 'Hang up' }).click();
  await expect(child.getByText('Call finished')).toBeVisible();
  await expect.poll(() => sessionStatus(sessionId), { timeout: 20_000 }).toBe('completed');
  // The room was deleted: the parent is taken out and back to KidSpace.
  await expect.poll(async () => (await daily.get(`rooms/${room}`)).status(), { timeout: 20_000 }).toBe(404);
  await parent.waitForURL(new RegExp(`/family-files/${seed.family_file_id}/kidcoms$`), { timeout: 30_000 });
  await shot(child, 'A-3-child-ended');

  expect(problems, problems.join('\n')).toEqual([]);
  await childCtx.close();
  await parentCtx.close();
});

test('B: child calls a circle contact with the speech monitor running', async ({ browser }) => {
  const problems: string[] = [];
  const childCtx = await newCtx(browser, 'B-child');
  const contactCtx = await newCtx(browser, 'B-contact');
  const child = await childCtx.newPage();
  const contact = await contactCtx.newPage();
  guard(child, 'child', problems);
  guard(contact, 'contact', problems);

  await childSignIn(child);
  await contactSignIn(contact);

  await child.goto('/my-circle/child/my-circle-page');
  await child.getByRole('button', { name: 'Video call Grandma Rosa' }).click();
  await child.waitForURL(/\/my-circle\/child\/call\?session=/);
  const { sessionId, roomUrl } = await childSession(child);
  const room = roomName(roomUrl);
  const childToken = await sessionCookie(child, 'cg_child');
  const monitorState = async () => {
    const r = await api.get(`kidcoms/sessions/${sessionId}/monitor/status`, {
      headers: { Authorization: `Bearer ${childToken}` },
    });
    return (await r.json()).state as string;
  };

  // The contact's uploads go to the KidComs monitor (not /circle-calls).
  const firstUpload = contact.waitForResponse(
    (r) => r.url().includes(`/kidcoms/sessions/${sessionId}/monitor/audio`) && r.request().method() === 'POST',
    { timeout: 60_000 },
  );

  const dialog = contact.getByRole('dialog').filter({ hasText: 'Incoming call' });
  await dialog.getByRole('button', { name: /Answer call/ }).click({ timeout: 30_000 });
  await contact.waitForURL(new RegExp(`/my-circle/contact/circle-call/${sessionId}`));

  await expect(child.getByText('Talking with Grandma Rosa')).toBeVisible({ timeout: 45_000 });
  await expect.poll(() => presence(room), { timeout: 30_000 }).toBe(2);
  await expectTwoWayMedia(child);
  await expectTwoWayMedia(contact);

  // Monitor: exists from the answer, sees the join (no longer "waiting"),
  // and receives the contact's own microphone uploads.
  await expect.poll(monitorState, { timeout: 45_000 }).not.toBe('waiting');
  const upload = await firstUpload;
  expect(upload.status(), 'monitor upload accepted').toBe(200);
  await shot(child, 'B-1-child-in-call');
  await shot(contact, 'B-1-contact-in-call');

  await openGameOnBoth(child, contact, /Play games/);
  await shot(contact, 'B-2-contact-game');
  test.info().annotations.push({ type: 'monitor-state-at-game', description: await monitorState() });

  await closeGames(child);
  await child.getByRole('button', { name: 'Hang up' }).click();
  await expect.poll(() => sessionStatus(sessionId), { timeout: 20_000 }).toBe('completed');
  await expect.poll(monitorState, { timeout: 20_000 }).toBe('ended');
  await expect.poll(async () => (await daily.get(`rooms/${room}`)).status(), { timeout: 20_000 }).toBe(404);

  expect(problems, problems.join('\n')).toEqual([]);
  await childCtx.close();
  await contactCtx.close();
});

test('C: Goodnight call runs on the timer and the server ends it', async ({ browser }) => {
  const problems: string[] = [];
  const childCtx = await newCtx(browser, 'C-child');
  const parentCtx = await newCtx(browser, 'C-parent');
  const child = await childCtx.newPage();
  const parent = await parentCtx.newPage();
  guard(child, 'child', problems);
  guard(parent, 'parent', problems);

  await childSignIn(child);
  await parentSignIn(parent);
  await parentWaits(parent);

  await child.goto('/my-circle/child/my-circle-page');
  await child.getByRole('button', { name: /Goodnight call with Alex/ }).click();
  await child.getByRole('radio', { name: /Memory match/ }).check();
  await child.getByRole('button', { name: 'Start Goodnight call' }).click();
  await child.waitForURL(/\/my-circle\/child\/call\?session=.*goodnight=1/);
  const { sessionId, roomUrl } = await childSession(child);
  const room = roomName(roomUrl);

  await parentAnswers(parent);
  await expect.poll(() => presence(room), { timeout: 30_000 }).toBe(2);
  await expectTwoWayMedia(child);
  await expectTwoWayMedia(parent);

  // The calm game opens on the child's side, and the timer stays visible over it.
  await expect(child.getByRole('heading', { name: 'Memory Match' })).toBeVisible();
  await expect(child.getByRole('timer')).toBeVisible({ timeout: 30_000 });
  await expectOnTop(child.getByRole('timer'));
  await expectOnTop(parent.getByRole('timer'));
  await shot(child, 'C-1-child-goodnight');
  await shot(parent, 'C-1-parent-goodnight');

  // 1 minute + the goodbye minute: "Time for bed", then the server ends it.
  await expect(child.getByRole('dialog').filter({ hasText: 'Time for bed' })).toBeVisible({ timeout: 100_000 });
  await expectOnTop(child.getByRole('button', { name: 'Goodnight!' }));
  // It stays up across the next status poll (no flicker back to the timer).
  await child.waitForTimeout(12_000);
  await expect(child.getByRole('dialog').filter({ hasText: 'Time for bed' })).toBeVisible();
  await expect(child.getByRole('timer')).toHaveCount(0);
  await shot(child, 'C-2-child-time-for-bed');
  await expect.poll(() => sessionStatus(sessionId), { timeout: 120_000, intervals: [5_000] }).toBe('completed');
  await expect.poll(async () => (await daily.get(`rooms/${room}`)).status(), { timeout: 30_000 }).toBe(404);

  expect(problems, problems.join('\n')).toEqual([]);
  await childCtx.close();
  await parentCtx.close();
});

test('D: parent calls the child; the ring reaches a child who just signed in', async ({ browser }) => {
  const problems: string[] = [];
  const childCtx = await newCtx(browser, 'D-child');
  const parentCtx = await newCtx(browser, 'D-parent');
  const child = await childCtx.newPage();
  const parent = await parentCtx.newPage();
  guard(child, 'child', problems);
  guard(parent, 'parent', problems);

  // Signed in through the form, no reload afterwards (how a phone is used).
  await childSignIn(child);
  await parentSignIn(parent);

  // The parent in the browser (Alex) starts a call to Maya and opens the call screen.
  const ra = await api.post('auth/refresh', { data: { refresh_token: seed.parent_a_refresh } });
  const alexToken = (await ra.json()).access_token as string;
  const r = await api.post('kidcoms/sessions', {
    headers: { Authorization: `Bearer ${alexToken}` },
    data: { family_file_id: seed.family_file_id, child_id: seed.child_id, session_type: 'video_call', title: 'Alex' },
  });
  expect(r.status(), `start call: ${r.status()}`).toBe(201);
  const sessionId = (await r.json()).id as string;
  await parent.goto(`/family-files/${seed.family_file_id}/kidcoms/session/${sessionId}`);

  // The ring reaches the child's screen (polls every 3 s) and the child answers.
  const ring = child.getByRole('dialog').filter({ hasText: 'wants to talk to you' });
  await expect(ring).toBeVisible({ timeout: 15_000 });
  await shot(child, 'D-1-child-ring');
  await ring.getByRole('button', { name: /Answer/ }).click();
  await child.waitForURL(new RegExp(`/my-circle/child/call\\?session=${sessionId}`));

  await expect(parent.getByText('Connected')).toBeVisible({ timeout: 45_000 });
  await expectTwoWayMedia(child);
  await expectTwoWayMedia(parent);
  expect(await sessionStatus(sessionId)).toBe('active');
  await shot(child, 'D-2-child-in-call');

  // The parent hangs up: ended on the server, and the child's call closes.
  await parent.getByRole('button', { name: 'End call' }).click();
  await expect.poll(() => sessionStatus(sessionId), { timeout: 20_000 }).toBe('completed');
  await expect(child.getByText('Call finished')).toBeVisible({ timeout: 30_000 });

  expect(problems, problems.join('\n')).toEqual([]);
  await childCtx.close();
  await parentCtx.close();
});

test('E: a grandparent device that claims "muted" while talking is caught by the child\'s device', async ({ browser }) => {
  const problems: string[] = [];
  const childCtx = await newCtx(browser, 'E-child');
  const contactCtx = await newCtx(browser, 'E-contact');
  const child = await childCtx.newPage();
  const contact = await contactCtx.newPage();
  guard(child, 'child', problems);
  guard(contact, 'contact', problems);

  await childSignIn(child);
  await contactSignIn(contact);

  // A tampered contact device: its real mic uploads never reach the server...
  await contact.route('**/monitor/audio', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"action":"none"}' }));

  await child.goto('/my-circle/child/my-circle-page');
  await child.getByRole('button', { name: 'Video call Grandma Rosa' }).click();
  await child.waitForURL(/\/my-circle\/child\/call\?session=/);
  const { sessionId } = await childSession(child);
  const dialog = contact.getByRole('dialog').filter({ hasText: 'Incoming call' });
  await dialog.getByRole('button', { name: /Answer call/ }).click({ timeout: 30_000 });
  await contact.waitForURL(new RegExp(`/my-circle/contact/circle-call/${sessionId}`));
  await expect(child.getByText('Talking with Grandma Rosa')).toBeVisible({ timeout: 45_000 });
  await expectTwoWayMedia(child);

  // ...and instead it keeps telling the server "my microphone is off",
  // while her (fake) microphone is in fact still sending sound to the child.
  const contactToken = await sessionCookie(contact, 'cg_circle');
  const childToken = await sessionCookie(child, 'cg_child');
  const monitorState = async () => {
    const r = await api.get(`kidcoms/sessions/${sessionId}/monitor/status`, { headers: { Authorization: `Bearer ${childToken}` } });
    return (await r.json()).state as string;
  };
  const lie = setInterval(() => {
    void api.post(`kidcoms/sessions/${sessionId}/monitor/audio`, {
      headers: { Authorization: `Bearer ${contactToken}` },
      multipart: { state: 'muted' },
    }).catch(() => undefined);
  }, 4000);
  try {
    // The child's device hears her speaking, so "muted" can't be true: checks
    // fail, the server mutes her through Daily, and the child sees the break.
    await expect.poll(monitorState, { timeout: 90_000, intervals: [3_000] }).toBe('paused');
    await expect(child.getByText('Taking a little break. Back soon!')).toBeVisible({ timeout: 20_000 });
    await shot(child, 'E-1-child-break');
  } finally {
    clearInterval(lie);
  }

  // Either the child hangs up, or (once no checkable audio arrives) the server
  // ends the call itself and its end screen covers the buttons. Both must
  // leave the session ended on the server.
  await child.getByRole('button', { name: 'Hang up' }).click({ timeout: 5_000 }).catch(() => undefined);
  await expect.poll(() => sessionStatus(sessionId), { timeout: 180_000, intervals: [5_000] }).toBe('completed');
  expect(problems, problems.join('\n')).toEqual([]);
  await childCtx.close();
  await contactCtx.close();
});

test('F: a swearing nudge is shown privately to the adult, never to the child', async ({ browser }) => {
  const problems: string[] = [];
  const childCtx = await newCtx(browser, 'F-child');
  const parentCtx = await newCtx(browser, 'F-parent');
  const child = await childCtx.newPage();
  const parent = await parentCtx.newPage();
  guard(child, 'child', problems);
  guard(parent, 'parent', problems);

  await childSignIn(child);
  await parentSignIn(parent);
  await parentWaits(parent);

  // The server's reply to the parent's next mic clip is a swearing nudge
  // (the server side of this is covered by the backend unit tests; there is
  // no speech-to-text in this local run).
  const nudge = 'A gentle reminder: a child is on this call, so please keep your language child-friendly. This reminder is only for you.';
  await parent.route('**/monitor/audio', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ state: 'active', protected: true, action: 'nudge', label: 'language not suited to a call with a child', message: nudge }),
  }));

  await child.goto('/my-circle/child/my-circle-page');
  await child.getByRole('button', { name: 'Video call Alex' }).click();
  await child.waitForURL(/\/my-circle\/child\/call\?session=/);
  const { sessionId } = await childSession(child);
  await parentAnswers(parent);
  await expect(child.getByText('Talking with Alex')).toBeVisible({ timeout: 45_000 });

  await expect(parent.getByText(nudge)).toBeVisible({ timeout: 45_000 });
  await shot(parent, 'F-1-parent-nudge');
  await expect(child.getByText(/gentle reminder|language/i)).toHaveCount(0);
  await shot(child, 'F-2-child-sees-nothing');

  await child.getByRole('button', { name: 'Hang up' }).click();
  await expect.poll(() => sessionStatus(sessionId), { timeout: 20_000 }).toBe('completed');
  expect(problems, problems.join('\n')).toEqual([]);
  await childCtx.close();
  await parentCtx.close();
});
