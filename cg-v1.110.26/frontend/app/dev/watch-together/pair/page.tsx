import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { harnessEnabled } from '../_gate';
import { HarnessPeer } from '../peer/_peer';

// Decided per request: see _gate.ts.
export const dynamic = 'force-dynamic';

/**
 * Both harness peers side by side in one tab, so real-time games (Puck
 * Pond, Solar Sprint) keep animating on both: a background tab pauses its
 * animation frames. Each half is its own containing block (the transform),
 * so the full-screen game dialogs stay inside their half.
 *
 * /dev/watch-together/pair?activity=games
 */
export default async function WatchTogetherPairPage({ searchParams }: { searchParams: Promise<{ activity?: string }> }) {
  if (!harnessEnabled()) notFound();
  const a = (await searchParams).activity;
  const activity = a === 'movie' || a === 'book' || a === 'draw' ? a : 'games';
  return (
    <Suspense fallback={null}>
      <div className="flex h-screen gap-2 bg-neutral-700 p-2">
        <div className="relative flex-1 overflow-hidden rounded-lg bg-white" style={{ transform: 'translateZ(0)' }}>
          <HarnessPeer id="parent-a" presenter activity={activity} />
        </div>
        <div className="relative flex-1 overflow-hidden rounded-lg bg-white" style={{ transform: 'translateZ(0)' }}>
          <HarnessPeer id="child-b" presenter={false} activity={activity} />
        </div>
      </div>
    </Suspense>
  );
}
