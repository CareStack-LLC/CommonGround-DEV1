'use client';

import Link from 'next/link';
import { Moon, Home } from 'lucide-react';

/** Calm, child-facing screen when today's video/reading time is used up. */
export function TimesUp() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-kid-cream p-6">
      <div
        role="status"
        aria-live="polite"
        className="max-w-sm rounded-kid border border-kid-line bg-kid-card p-8 text-center text-kid-ink"
      >
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-kid-info-wash" aria-hidden="true">
          <Moon className="h-10 w-10 text-kid-info" strokeWidth={2} />
        </div>
        <h2 className="mt-4 text-2xl font-bold" style={{ fontFamily: 'var(--portal-font-heading)' }}>
          Time&apos;s up for today
        </h2>
        <p className="mt-2 text-lg">
          You&apos;ve used today&apos;s watching and reading time. You can come back tomorrow.
        </p>
        <p className="mt-2 text-lg text-kid-muted">You can still play games, chat and call.</p>
        <Link
          href="/my-circle/child/dashboard"
          className="kid-target mt-6 inline-flex items-center justify-center gap-2 rounded-kid bg-kid-go px-6 py-3 text-lg font-bold text-white transition-colors hover:bg-kid-go-hover"
        >
          <Home className="h-6 w-6" aria-hidden="true" />
          Back home
        </Link>
      </div>
    </div>
  );
}
