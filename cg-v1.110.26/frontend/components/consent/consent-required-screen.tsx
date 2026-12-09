'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { CONSENT_REQUIRED_CODE } from './consent-api';
import { bodyHasCode } from '@/lib/error-code';
import { hasSession, participantFetch, signOutParticipant } from '@/lib/participant-session';

const API = process.env.NEXT_PUBLIC_API_URL || '';
const CHECK_EVERY_MS = 60_000;

/**
 * What a child sees when KidSpace isn't set up yet (or a parent withdrew
 * permission). Calm, no blame, nothing to do but find a grown-up.
 */
export function ConsentRequiredScreen() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-cg-sage-subtle px-6">
      <div className="max-w-sm text-center space-y-4" role="status">
        {/* Decorative: a friendly wave, not an icon with meaning. */}
        <p className="text-6xl" aria-hidden="true">👋</p>
        <h1 className="text-2xl font-bold text-cg-ink">Ask a grown-up to finish setting up KidSpace</h1>
        <p className="text-lg text-cg-ink/80">
          A grown-up needs to do one more thing before you can use KidSpace. You didn&apos;t do anything wrong.
        </p>
      </div>
    </main>
  );
}

/**
 * Wraps child-facing KidSpace pages. If the server answers a child request
 * with 403 parental_consent_required, show ConsentRequiredScreen instead of
 * the page. Checks on load and every minute, so a withdrawal shows up fast.
 */
export function ChildConsentGate({ children }: { children: ReactNode }) {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    let stopped = false;
    const check = async () => {
      if (!hasSession('child')) return; // not signed in yet: the sign-in screen handles it
      try {
        // Authenticated by the child's HttpOnly session cookie.
        const res = await participantFetch(`${API}/api/v1/parental-consent/me`);
        if (stopped) return;
        if (res.status === 403) {
          const body = await res.json().catch(() => null);
          if (bodyHasCode(body, CONSENT_REQUIRED_CODE)) {
            void signOutParticipant('child');
            setBlocked(true);
            return;
          }
        }
        if (res.ok) setBlocked(false);
      } catch {
        // offline: leave the page as it is and try again next tick
      }
    };
    void check();
    const id = window.setInterval(check, CHECK_EVERY_MS);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, []);

  if (blocked) return <ConsentRequiredScreen />;
  return <>{children}</>;
}
