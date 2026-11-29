'use client';

import Link from 'next/link';
import { ChevronRight, Scale } from 'lucide-react';
import { useFamilyFeatures } from '@/hooks/use-family-features';

/**
 * "Already have a court order?" entry point. Renders nothing unless the
 * family has schedule_v2 (the backend refuses court-order import otherwise).
 */
export function CourtOrderEntryCard({
  familyFileId,
  compact = false,
}: {
  familyFileId: string | null | undefined;
  compact?: boolean;
}) {
  const { isOn } = useFamilyFeatures(familyFileId);
  if (!familyFileId || !isOn('schedule_v2')) return null;

  return (
    <Link
      href={`/agreements/court-order?familyFileId=${encodeURIComponent(familyFileId)}`}
      className={`group flex items-center gap-4 rounded-2xl border-2 border-border bg-card text-left shadow-sm transition-all hover:border-[var(--portal-primary)]/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)] ${
        compact ? 'p-4' : 'p-5'
      }`}
    >
      <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-[var(--portal-primary)]/10">
        <Scale className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-bold text-foreground">Already have a court order?</span>
        <span className="block text-sm text-muted-foreground">
          Upload it and we&apos;ll turn it into your shared calendar. You both check it first.
        </span>
      </span>
      <ChevronRight
        className="h-5 w-5 flex-shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}
