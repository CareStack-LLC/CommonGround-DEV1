import { notFound } from 'next/navigation';
import { HarnessShell } from './_shell';

/** Dev-only two-player Watch Together harness. 404 in production. */
export default function WatchTogetherHarnessPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <HarnessShell />;
}
