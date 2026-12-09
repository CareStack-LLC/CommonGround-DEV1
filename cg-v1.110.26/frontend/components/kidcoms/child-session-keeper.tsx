'use client';

import { useEffect } from 'react';
import {
  markSignedIn,
  participantFetch,
  purgeLegacyTokens,
  sessionExpiresAt,
} from '@/lib/participant-session';

const API = process.env.NEXT_PUBLIC_API_URL || '';
const CHECK_EVERY_MS = 60_000;
const REFRESH_WHEN_LEFT_MS = 10 * 60_000;

/**
 * Keeps a child signed in while they're using KidSpace: shortly before the
 * 1-hour session expires (and only while the page is open), swap it for a
 * fresh one. Children were being sent back to the PIN screen mid-game.
 *
 * The session itself is an HttpOnly cookie; the server rotates it on
 * refresh. JS only tracks the non-secret expiry marker.
 */
export function ChildSessionKeeper() {
  useEffect(() => {
    // A token left in localStorage by an older version of the app is
    // readable by any script: drop it.
    purgeLegacyTokens('child');
    let stopped = false;
    const tick = async () => {
      try {
        const expiresAt = sessionExpiresAt('child');
        if (!expiresAt || expiresAt - Date.now() > REFRESH_WHEN_LEFT_MS) return;
        if (expiresAt <= Date.now()) return; // already expired: sign in again
        const res = await participantFetch(`${API}/api/v1/my-circle/child-users/refresh`, {
          method: 'POST',
        });
        if (!res.ok || stopped) return;
        const data = await res.json();
        markSignedIn('child', data.expires_in);
      } catch {
        // offline or storage blocked: try again next tick
      }
    };
    void tick();
    const id = window.setInterval(tick, CHECK_EVERY_MS);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, []);
  return null;
}
