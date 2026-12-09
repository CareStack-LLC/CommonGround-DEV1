'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { hasSession, subscribeSession } from '@/lib/participant-session';

const CHILD_USER_KEY = 'child_user';
const SIGN_IN_PATH = '/my-circle/child';

function readChildUserRaw(): string | null {
  try {
    return localStorage.getItem(CHILD_USER_KEY);
  } catch {
    return null; // storage blocked (private mode)
  }
}

function readSignedIn(): boolean {
  return hasSession('child');
}

const subscribeNothing = () => () => {};
const onClient = () => true;
const onServer = () => false;

type Parsed<T> = { user: T | null; unreadable: boolean };

function parseChildUser<T extends { familyFileId?: string }>(raw: string | null): Parsed<T> {
  if (!raw) return { user: null, unreadable: false };
  try {
    const user = JSON.parse(raw) as T | null;
    return user?.familyFileId ? { user, unreadable: false } : { user: null, unreadable: true };
  } catch (error) {
    console.error('Failed to load user:', error);
    return { user: null, unreadable: true };
  }
}

/**
 * The signed-in child's saved profile, read from storage during render.
 *
 * Returns null until it is known to be valid. With no session or no saved
 * profile the child goes back to sign in; a profile that can't be used (bad
 * JSON, no family file) wipes local storage first, as the pages always did.
 */
export function useChildUser<T extends { familyFileId?: string }>(): T | null {
  const router = useRouter();
  // False for the server render and the hydration pass, which have no storage.
  const isClient = useSyncExternalStore(subscribeNothing, onClient, onServer);
  const signedIn = useSyncExternalStore(subscribeSession, readSignedIn, onServer);
  const raw = useSyncExternalStore(subscribeSession, readChildUserRaw, () => null);
  const { user, unreadable } = useMemo(
    () => (signedIn ? parseChildUser<T>(raw) : { user: null, unreadable: false }),
    [signedIn, raw],
  );

  useEffect(() => {
    if (!isClient || user) return;
    if (unreadable) {
      try {
        localStorage.clear();
      } catch {
        // storage unavailable — nothing to clear
      }
    }
    router.push(SIGN_IN_PATH);
  }, [isClient, user, unreadable, router]);

  return user;
}
