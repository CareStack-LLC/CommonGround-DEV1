'use client';

import { useEffect } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '';
const CHECK_EVERY_MS = 60_000;
const REFRESH_WHEN_LEFT_MS = 10 * 60_000;

/**
 * Keeps a child signed in while they're using KidSpace: shortly before the
 * 1-hour token expires (and only while the page is open), swap it for a
 * fresh one. Children were being sent back to the PIN screen mid-game.
 */
export function ChildSessionKeeper() {
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const token = localStorage.getItem('child_token');
        const expiresAt = Number(localStorage.getItem('child_token_expires_at') || 0);
        if (!token || !expiresAt || expiresAt - Date.now() > REFRESH_WHEN_LEFT_MS) return;
        if (expiresAt <= Date.now()) return; // already expired: sign in again
        const res = await fetch(`${API}/api/v1/my-circle/child-users/refresh`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || stopped) return;
        const data = await res.json();
        localStorage.setItem('child_token', data.access_token);
        localStorage.setItem('child_token_expires_at', String(Date.now() + data.expires_in * 1000));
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
