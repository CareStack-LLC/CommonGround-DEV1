'use client';

import { useEffect } from 'react';
import Link from 'next/link';

/** KidSpace error screen: calm, short, never blames the child. */
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    // No message text or child details: just that a screen failed.
    console.error('KidSpace screen error:', error.name);
  }, [error]);

  return (
    <div className="min-h-screen bg-kid-cream flex items-center justify-center px-4">
      <div
        role="alert"
        className="max-w-md w-full rounded-kid bg-kid-card border border-kid-line p-6 text-center"
      >
        <h2
          className="!text-2xl font-bold text-kid-ink"
          style={{ fontFamily: 'var(--portal-font-heading)' }}
        >
          Oops, this screen got stuck
        </h2>
        <p className="mt-2 text-lg text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>
          It&apos;s not your fault. Try again, or go back home.
        </p>
        <div className="mt-5 flex flex-col gap-3">
          <button
            type="button"
            onClick={reset}
            className="kid-target rounded-kid bg-kid-go hover:bg-kid-go-hover text-white text-xl font-bold"
            style={{ fontFamily: 'var(--portal-font-heading)' }}
          >
            Try again
          </button>
          <Link
            href="/my-circle/child/dashboard"
            className="kid-target rounded-kid border-2 border-kid-line text-lg font-semibold text-kid-ink flex items-center justify-center"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
