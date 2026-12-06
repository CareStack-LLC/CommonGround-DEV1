'use client';

import { useEffect, useState } from 'react';
import { Moon } from 'lucide-react';

interface GoodnightEndScreenProps {
  /** When (ms since epoch, local clock) the goodbye minute is over. */
  goodbyeEndsAtMs: number;
  role: 'parent' | 'child';
  /** Leave now instead of waiting for the goodbye minute. */
  onLeave?: () => void;
}

/**
 * The gentle end of a Goodnight call: "Time for bed", with a minute to say
 * goodbye. The call itself is ended by the server when the minute is over.
 */
export function GoodnightEndScreen({ goodbyeEndsAtMs, role, onLeave }: GoodnightEndScreenProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const left = Math.max(0, Math.round((goodbyeEndsAtMs - now) / 1000));
  const isChild = role === 'child';

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="goodnight-end-title"
      className="fixed inset-x-0 bottom-0 z-[110] flex justify-center p-4 pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-md rounded-3xl bg-slate-900/90 text-white shadow-xl px-6 py-5 text-center backdrop-blur">
        <Moon className="mx-auto h-10 w-10 text-amber-200" aria-hidden="true" />
        <h2
          id="goodnight-end-title"
          className="mt-2 text-2xl font-bold"
          style={isChild ? { fontFamily: 'var(--portal-font-heading)' } : undefined}
        >
          Time for bed
        </h2>
        <p className="mt-1 text-base text-slate-200" aria-live="polite">
          {left > 0
            ? isChild
              ? `Say goodnight! The call ends in ${left} second${left === 1 ? '' : 's'}.`
              : `A minute to say goodnight. The call ends in ${left} second${left === 1 ? '' : 's'}.`
            : 'Goodnight. Sleep well.'}
        </p>
        {onLeave && left > 0 && (
          <button
            type="button"
            onClick={onLeave}
            className="mt-4 min-h-11 rounded-full bg-white/15 px-5 py-2 text-base font-semibold hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
          >
            {isChild ? 'Goodnight!' : 'End call now'}
          </button>
        )}
      </div>
    </div>
  );
}
