import { notFound } from 'next/navigation';
import { harnessEnabled } from './_gate';
import { HarnessShell } from './_shell';

// Decided per request: see _gate.ts.
export const dynamic = 'force-dynamic';

/** Dev-only two-player Watch Together harness. 404 in production unless ENABLE_DEV_HARNESS=1. */
export default function WatchTogetherHarnessPage() {
  if (!harnessEnabled()) notFound();
  return <HarnessShell />;
}
