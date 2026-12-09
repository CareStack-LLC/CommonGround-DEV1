import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { harnessEnabled } from '../_gate';
import { HarnessPeer } from './_peer';

// Decided per request: see _gate.ts.
export const dynamic = 'force-dynamic';

export default function WatchTogetherPeerPage() {
  if (!harnessEnabled()) notFound();
  return (
    <Suspense fallback={null}>
      <HarnessPeer />
    </Suspense>
  );
}
