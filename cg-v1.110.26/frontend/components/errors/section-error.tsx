'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { Button, buttonVariants } from '@/components/ui/button';

/** Shared error screen for a section of the parent/professional app. */
export function SectionError({
  error,
  reset,
  what,
  backHref = '/dashboard',
  backLabel = 'Go to dashboard',
}: {
  error: Error;
  reset: () => void;
  /** What failed to load, e.g. "your schedule". */
  what: string;
  backHref?: string;
  backLabel?: string;
}) {
  useEffect(() => {
    console.error(`Error loading ${what}:`, error);
  }, [error, what]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="text-center max-w-md" role="alert">
        <h2 className="text-2xl font-semibold text-foreground mb-4">We couldn&apos;t load {what}</h2>
        <p className="text-muted-foreground mb-6">
          Something didn&apos;t work on our side. Try again, or go back and come in another way.
        </p>
        <div className="flex flex-wrap gap-4 justify-center">
          <Button onClick={reset}>Try again</Button>
          <Link href={backHref} className={buttonVariants({ variant: 'outline' })}>
            {backLabel}
          </Link>
        </div>
      </div>
    </div>
  );
}
