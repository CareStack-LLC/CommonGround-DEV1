/**
 * KidSpace playback client.
 *
 * The library only ever gives out a title's id. To watch or read, the device
 * asks the server to start playback with ITS OWN sign-in; the server checks
 * the age band, the titles the parents hid and today's screen time, and only
 * then returns something playable, for a short time. This file holds no
 * rules: it asks, and shows what the server answered.
 */
import { getAccessToken } from '@/lib/api';
import { errorCodeFromBody } from '@/lib/error-code';
import { isLibraryTitleId, isPlaybackKind, type PlaybackKind } from './theater-protocol';

// The peer message protocol lives in theater-protocol.ts (no app imports, so
// it can be unit tested); re-exported here for existing callers.
export * from './theater-protocol';

const API = process.env.NEXT_PUBLIC_API_URL || '';

export type MediaRole = 'child' | 'contact' | 'parent';

export interface PlaybackUsage {
  used_minutes: number;
  limit_minutes: number | null;
  remaining_minutes: number | null;
  locked: boolean;
}

export interface PlaybackSource {
  provider: 'mux' | 'direct' | 'pdf';
  mux_playback_id?: string;
  mux_token?: string | null;
  media_path?: string;
}

export interface PlaybackGrant {
  grant: string;
  expires_in: number;
  renew_after: number;
  kind: PlaybackKind;
  id: string;
  title: string;
  usage: PlaybackUsage | null;
  /** Present on start only; a renewal keeps the same stream. */
  playback?: PlaybackSource;
}

/** Why the server said no. `time_up` and `unavailable` are shown calmly. */
export type PlaybackRefusal = 'time_up' | 'unavailable' | 'expired' | 'signed_out' | 'error';

export type PlaybackResult =
  | { ok: true; data: PlaybackGrant }
  | { ok: false; reason: PlaybackRefusal };


function stored(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null; // storage unavailable (private mode)
  }
}

/** Which portal this page belongs to, so the right sign-in is used. */
export function mediaRole(): MediaRole {
  const path = typeof window !== 'undefined' ? window.location.pathname : '';
  if (path.startsWith('/my-circle/child')) return 'child';
  if (path.startsWith('/my-circle/contact')) return 'contact';
  return 'parent';
}

/** The parent's Bearer token. Children and Circle contacts have none in JS:
 * their HttpOnly session cookie goes with `credentials: 'include'`. */
function mediaToken(): string | null {
  return mediaRole() === 'parent' ? getAccessToken() : null;
}

/** The call this page is in, if any (so a contact gets the child's filter). */
export function currentCallSessionId(explicit?: string | null): string | null {
  if (explicit) return explicit;
  const role = mediaRole();
  const raw = stored(role === 'contact' ? 'circle_call_session' : 'child_call_session');
  if (!raw || role === 'parent') return null;
  try {
    const id = JSON.parse(raw)?.sessionId;
    return isLibraryTitleId(id) ? id : null;
  } catch {
    return null;
  }
}

/** Fetch with this portal's sign-in. Library endpoints refuse anyone else. */
export function mediaFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = mediaToken();
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
  return fetch(`${API}${path}`, { ...init, headers, credentials: 'include' });
}

/** Full address of a granted stream (the API serves it; never a file URL). */
export function mediaUrl(source: PlaybackSource | null | undefined): string | null {
  return source?.media_path ? `${API}${source.media_path}` : null;
}

async function refusal(res: Response): Promise<PlaybackRefusal> {
  let code = '';
  try {
    const body = await res.json();
    // The refusal code arrives as a top-level `code` (see errorCodeFromBody).
    code = errorCodeFromBody(body);
  } catch {
    code = '';
  }
  if (code === 'time_up') return 'time_up';
  if (code === 'grant_expired' || code === 'grant_invalid') return 'expired';
  if (['hidden', 'age', 'not_available', 'not_in_session', 'no_child'].includes(code)) {
    return 'unavailable';
  }
  if (res.status === 401) return 'signed_out';
  if (res.status === 403 || res.status === 404) return 'unavailable';
  return 'error';
}

async function post(path: string, body: unknown): Promise<PlaybackResult> {
  try {
    const res = await mediaFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { ok: false, reason: await refusal(res) };
    return { ok: true, data: (await res.json()) as PlaybackGrant };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

export function startPlayback(
  kind: PlaybackKind,
  id: string,
  sessionId?: string | null,
  /** A parent reading with one of their children: that child's limits apply. */
  childId?: string | null,
): Promise<PlaybackResult> {
  if (!isPlaybackKind(kind) || !isLibraryTitleId(id)) {
    return Promise.resolve({ ok: false, reason: 'unavailable' });
  }
  return post('/api/v1/kidspace/playback/start', {
    kind,
    id,
    session_id: currentCallSessionId(sessionId) || undefined,
    child_id: childId && isLibraryTitleId(childId) ? childId : undefined,
  });
}

export function renewPlayback(grant: string): Promise<PlaybackResult> {
  return post('/api/v1/kidspace/playback/renew', { grant });
}

// ---------------------------------------------------------------------------
// Watch Together messages
// ---------------------------------------------------------------------------
