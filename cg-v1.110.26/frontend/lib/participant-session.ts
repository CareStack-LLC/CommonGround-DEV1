/**
 * Child (KidSpace) and Circle-contact sessions.
 *
 * The session token lives ONLY in an HttpOnly cookie set by the backend
 * (`cg_child` / `cg_circle`, Path=/api/v1, SameSite=Lax) — JS never sees it,
 * so an XSS can't read it. Requests carry it with `credentials: 'include'`.
 *
 * What JS keeps is a non-secret marker: when the session expires. Every
 * "is the child signed in?" check and the session keeper use that marker.
 * Non-secret profile data (child_user, child_contacts, circle_user) stays in
 * localStorage as before.
 */

export type ParticipantRole = 'child' | 'circle';

const API = process.env.NEXT_PUBLIC_API_URL || '';

const MARKER: Record<ParticipantRole, string> = {
  child: 'child_session_expires_at',
  circle: 'circle_session_expires_at',
};

/** Keys from the pre-cookie scheme. Removed whenever we touch the session. */
const LEGACY: Record<ParticipantRole, string[]> = {
  child: ['child_token', 'child_token_expires_at'],
  circle: ['circle_token'],
};

/** Same-tab listeners (the `storage` event only fires in other tabs). */
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

function safeGet(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null; // storage blocked (private mode)
  }
}

function safeRemove(keys: string[]) {
  try {
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* storage blocked */
  }
}

/** Drop any token a previous version of the app left in localStorage. */
export function purgeLegacyTokens(role: ParticipantRole) {
  if (typeof window === 'undefined') return;
  safeRemove(LEGACY[role]);
}

/** Record a fresh session after login / refresh (the cookie itself is set by the server). */
export function markSignedIn(role: ParticipantRole, expiresInSeconds: number) {
  if (typeof window === 'undefined') return;
  purgeLegacyTokens(role);
  try {
    localStorage.setItem(MARKER[role], String(Date.now() + expiresInSeconds * 1000));
  } catch {
    /* storage blocked: requests still work, the marker just isn't kept */
  }
  emit();
}

/** When the session expires (ms since epoch), or 0 if there is none. */
export function sessionExpiresAt(role: ParticipantRole): number {
  return Number(safeGet(MARKER[role]) || 0);
}

/**
 * Whether this device has a session for `role`. Presence, not expiry: an
 * expired session is caught by the server (401) and the page sends the user
 * back to sign in, as before.
 */
export function hasSession(role: ParticipantRole): boolean {
  return sessionExpiresAt(role) > 0;
}

/** Forget the session locally (marker + legacy keys). Does not touch the cookie. */
export function clearSessionMarker(role: ParticipantRole) {
  if (typeof window === 'undefined') return;
  safeRemove([MARKER[role], ...LEGACY[role]]);
  emit();
}

/**
 * Sign out: the server clears the HttpOnly cookie (and revokes the token),
 * then the local marker is dropped. Never throws — a failed call still signs
 * the device out locally; the cookie then lapses with the token.
 */
export async function signOutParticipant(role: ParticipantRole): Promise<void> {
  const path = role === 'child' ? 'child-users' : 'circle-users';
  try {
    await fetch(`${API}/api/v1/my-circle/${path}/logout`, {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    /* offline: the cookie expires with the token */
  }
  clearSessionMarker(role);
}

/** For useSyncExternalStore: re-render when the marker changes (any tab). */
export function subscribeSession(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === MARKER.child || e.key === MARKER.circle) onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** fetch() for child / contact requests: the session cookie rides along. */
export function participantFetch(input: string, init: RequestInit = {}): Promise<Response> {
  return fetch(input, { ...init, credentials: 'include' });
}
