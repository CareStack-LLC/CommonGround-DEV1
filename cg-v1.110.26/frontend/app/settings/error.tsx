'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error('Settings error:', error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="text-center max-w-md">
        <h2 className="text-2xl font-semibold text-foreground mb-4">We couldn&apos;t load your settings</h2>
        <p className="text-muted-foreground mb-6">
          Something didn&apos;t work on our side and we&apos;ve been told about it. Try again, or go back to your dashboard.
        </p>
        <div className="flex flex-wrap gap-4 justify-center">
          <Button type="button" onClick={reset}>Try again</Button>
          <Button asChild variant="outline">
            <Link href="/dashboard">Go to dashboard</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
