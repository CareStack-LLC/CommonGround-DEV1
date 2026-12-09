'use client';

import { SectionError } from '@/components/errors/section-error';

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return <SectionError error={error} reset={reset} what="your agreements" backHref="/dashboard" backLabel="Go to dashboard" />;
}
