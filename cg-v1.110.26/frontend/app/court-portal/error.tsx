'use client';

import { SectionError } from '@/components/errors/section-error';

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return <SectionError error={error} reset={reset} what="the court portal" backHref="/" backLabel="Go home" />;
}
