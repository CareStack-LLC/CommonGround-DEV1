'use client';

import Link from 'next/link';

/** Calm, child-facing screen when today's video/reading time is used up. */
export function TimesUp() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-cg-sand p-6">
      <div role="status" aria-live="polite" className="max-w-sm rounded-2xl bg-white p-8 text-center text-cg-ink shadow-sm">
        <p className="text-5xl" aria-hidden="true">🌙</p>
        <h2 className="mt-3 text-2xl font-bold">That&apos;s all for today</h2>
        <p className="mt-2 text-lg">You used today&apos;s watching and reading time. You can still play games, chat and call.</p>
        <Link href="/my-circle/child/dashboard"
              className="mt-5 inline-block rounded-xl bg-cg-sage px-6 py-3 text-lg font-bold text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cg-amber-bright">
          Back home
        </Link>
      </div>
    </div>
  );
}
