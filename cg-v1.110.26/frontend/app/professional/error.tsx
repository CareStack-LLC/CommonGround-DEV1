'use client';

import { useEffect } from 'react';
import { AlertTriangle, RefreshCw, LayoutDashboard } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function ProfessionalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Report to Sentry if available
    const sentry = (window as Window & { Sentry?: { captureException: (e: unknown) => void } }).Sentry;
    if (sentry) {
      sentry.captureException(error);
    }
    console.error('[Professional Portal Error]', error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="max-w-md w-full text-center">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-cg-amber-subtle flex items-center justify-center mb-6">
          <AlertTriangle className="w-8 h-8 text-cg-amber" aria-hidden="true" />
        </div>

        <h2 className="text-2xl font-semibold text-foreground mb-2">
          This page didn&apos;t load
        </h2>
        <p className="text-muted-foreground mb-8">
          We couldn&apos;t load this part of the professional portal. Try again, or go back to the dashboard. The problem has been reported to our team.
        </p>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Button type="button" onClick={reset}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Try again
          </Button>
          <Link
            href="/professional/dashboard"
            className="inline-flex items-center justify-center gap-2 h-11 px-5 bg-card text-foreground rounded-[var(--portal-radius-md)] font-medium border border-border hover:bg-muted transition-colors"
          >
            <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
            Go to dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
