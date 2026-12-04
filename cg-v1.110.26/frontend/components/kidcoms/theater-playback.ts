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

const API = process.env.NEXT_PUBLIC_API_URL || '';

export type PlaybackKind = 'movie' | 'book';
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

/** A library id as the server issues it. Anything else is never sent on. */
const TITLE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isLibraryTitleId(value: unknown): value is string {
  return typeof value === 'string' && TITLE_ID.test(value);
}

export function isPlaybackKind(value: unknown): value is PlaybackKind {
  return value === 'movie' || value === 'book';
}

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

function mediaToken(): string | null {
  const role = mediaRole();
  if (role === 'child') return stored('child_token');
  if (role === 'contact') return stored('circle_token');
  return getAccessToken() || stored('child_token') || stored('circle_token');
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
  return fetch(`${API}${path}`, { ...init, headers });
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
// Peers send a library title id, never an address. Each device resolves the id
// with its own sign-in, so the child's limits apply on the child's device
// whatever the other side sends.

export type TheaterAction = 'start' | 'stop' | 'play' | 'pause' | 'seek' | 'page' | 'sync_request';

export interface TheaterMessage {
  type: 'theater_control';
  data: {
    v: 2;
    action: TheaterAction;
    contentKind?: PlaybackKind;
    contentId?: string;
    currentTime?: number;
    currentPage?: number;
    isPlaying?: boolean;
    senderId: string;
    senderName?: string;
  };
}

export function theaterMessage(
  action: TheaterAction,
  senderId: string,
  options: Omit<TheaterMessage['data'], 'v' | 'action' | 'senderId'> = {},
): TheaterMessage {
  return { type: 'theater_control', data: { v: 2, action, senderId, ...options } };
}

const ACTIONS: TheaterAction[] = ['start', 'stop', 'play', 'pause', 'seek', 'page', 'sync_request'];

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * Read a message from a peer. Returns null for anything that is not a
 * well-formed library message; address fields from older clients
 * (`contentUrl`, `contentType`) are dropped, never played.
 */
export function readTheaterMessage(raw: unknown): TheaterMessage['data'] | null {
  const message = raw as { type?: unknown; data?: Record<string, unknown> } | null;
  if (!message || message.type !== 'theater_control' || typeof message.data !== 'object') return null;
  const d = message.data || {};
  if (!ACTIONS.includes(d.action as TheaterAction) || typeof d.senderId !== 'string') return null;
  const action = d.action as TheaterAction;
  const hasTitle = isPlaybackKind(d.contentKind) && isLibraryTitleId(d.contentId);
  if (action === 'start' && !hasTitle) return null;
  return {
    v: 2,
    action,
    senderId: d.senderId,
    contentKind: hasTitle ? (d.contentKind as PlaybackKind) : undefined,
    contentId: hasTitle ? (d.contentId as string) : undefined,
    currentTime: finite(d.currentTime),
    currentPage: finite(d.currentPage),
    isPlaying: typeof d.isPlaying === 'boolean' ? d.isPlaying : undefined,
  };
}
