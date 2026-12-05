import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { HarnessPeer } from './_peer';

export default function WatchTogetherPeerPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return (
    <Suspense fallback={null}>
      <HarnessPeer />
    </Suspense>
  );
}
