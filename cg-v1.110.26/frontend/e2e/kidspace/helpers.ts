import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';

export const API = (process.env.E2E_API_URL || 'http://localhost:8000').replace(/\/$/, '') + '/api/v1';

export interface Seed {
  family_file_id: string;
  child: { id: string; child_user_id: string; name: string; username: string; pin: string };
  contact: { id: string; name: string };
  parents: { id: string; name: string; refresh_token: string }[];
  movies: Record<string, string>;
  book_id: string;
}

/** Written by backend/scripts/dev/seed_local_kidspace.py. */
export function seed(): Seed {
  return JSON.parse(readFileSync(join(__dirname, '.seed.json'), 'utf8'));
}

async function json(res: Response) {
  const text = await res.text();
  try { return JSON.parse(text); } catch { return text; }
}

export async function api(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, data: await json(res) };
}

export async function parentToken(s: Seed, which = 0): Promise<string> {
  const r = await api('/auth/refresh', { method: 'POST', body: { refresh_token: s.parents[which].refresh_token } });
  expect(r.status, 'parent sign-in for the test').toBe(200);
  return r.data.access_token;
}

// PIN sign-in is rate-limited (auth bucket), so the suite signs Maya in once
// and reuses the session; `fresh` forces a real sign-in (KS-02 uses it).
//
// The server no longer returns the child's token in the body: it sets the
// HttpOnly `cg_child` cookie. The helper reads it from Set-Cookie so tests can
// still call the API as the child (Bearer), and signInChild puts it in the
// browser exactly where the server would.
export interface ChildSession {
  access_token: string; expires_in: number; user_id: string; child_id: string; child_name: string;
  avatar_id: string; family_file_id: string; contacts?: unknown[];
}
let childSession: { data: ChildSession; until: number } | undefined;

export const CHILD_COOKIE = 'cg_child';

function cookieFrom(res: Response, name: string): string | undefined {
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(';');
    const eq = pair.indexOf('=');
    if (pair.slice(0, eq).trim() === name) return pair.slice(eq + 1).trim();
  }
  return undefined;
}

export async function childLogin(s: Seed, opts: { fresh?: boolean } = {}): Promise<ChildSession> {
  if (!opts.fresh && childSession && Date.now() < childSession.until) return childSession.data;
  const res = await fetch(`${API}/my-circle/child-users/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ family_file_id: s.family_file_id, username: s.child.username, pin: s.child.pin }),
  });
  const data = await json(res);
  expect(res.status, 'child sign-in').toBe(200);
  expect(data.access_token ?? null, 'the token is never handed to JS').toBeNull();
  const token = cookieFrom(res, CHILD_COOKIE);
  expect(token, 'child sign-in sets the HttpOnly session cookie').toBeTruthy();
  const session: ChildSession = { ...data, access_token: token as string };
  childSession = { data: session, until: Date.now() + (data.expires_in - 60) * 1000 };
  return session;
}

/**
 * Signs the child in the way the app does: the session is the HttpOnly
 * `cg_child` cookie on the API host (Path=/api/v1, SameSite=Lax), and the page
 * keeps only the non-secret expiry marker and profile. Returns the token so a
 * test can also call the API as the child.
 */
export async function signInChild(page: Page, s: Seed) {
  const r = await childLogin(s);
  const api = new URL(API);
  await page.context().addCookies([{
    name: CHILD_COOKIE,
    value: r.access_token,
    domain: api.hostname,
    path: '/api/v1',
    httpOnly: true,
    secure: api.protocol === 'https:',
    sameSite: 'Lax',
    expires: Math.floor(Date.now() / 1000) + r.expires_in,
  }]);
  await page.goto('/my-circle/child');
  await page.evaluate((d) => {
    localStorage.setItem('child_session_expires_at', String(Date.now() + d.expires_in * 1000));
    localStorage.setItem('child_user', JSON.stringify({
      userId: d.user_id, childId: d.child_id, childName: d.child_name, avatarId: d.avatar_id, familyFileId: d.family_file_id,
    }));
    localStorage.setItem('child_contacts', JSON.stringify(d.contacts || []));
  }, r);
  return r.access_token as string;
}

/** Signs a seeded parent in (refresh cookie + cached user), like the app does. */
export async function signInParent(page: Page, s: Seed, which = 0) {
  await page.goto('/');
  const user = await page.evaluate(async ({ apiUrl, token }) => {
    const res = await fetch(`${apiUrl}/auth/refresh`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: token }),
    });
    const d = await res.json();
    localStorage.setItem('user', JSON.stringify(d.user));
    return d.user;
  }, { apiUrl: API, token: s.parents[which].refresh_token });
  expect(user, 'parent signed in').toBeTruthy();
}

/** A unique, readable marker for messages a test sends. */
export const stamp = (label: string) => `${label} ${Date.now().toString(36)}`;
