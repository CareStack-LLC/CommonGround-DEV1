'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Phone, Video, Clock, AlertTriangle, Shield, ChevronRight } from 'lucide-react';
import { circleCallsAPI, CircleCallHistoryItem } from '@/lib/api';
import { cn } from '@/lib/utils';

interface CircleCallsWidgetProps {
  familyFileId: string;
  className?: string;
}

export default function CircleCallsWidget({ familyFileId, className }: CircleCallsWidgetProps) {
  const router = useRouter();
  const [calls, setCalls] = useState<CircleCallHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    circleCallsAPI
      .getCallHistory(familyFileId, { limit: 5 })
      .then((callHistory) => {
        if (!alive) return;
        setCalls(callHistory);
        setError(null);
      })
      .catch((err) => {
        console.error('Failed to load circle calls:', err);
        if (alive) setError("We couldn't load recent Circle calls. Refresh the page to try again.");
      })
      .finally(() => {
        if (alive) setIsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [familyFileId]);

  function formatDuration(seconds?: number): string {
    if (!seconds) return '0s';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins === 0) return `${secs}s`;
    return `${mins}m ${secs}s`;
  }

  function formatDate(dateStr: string): string {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const hours = Math.floor(diff / (1000 * 60 * 60));

    if (hours < 1) {
      const mins = Math.floor(diff / (1000 * 60));
      return mins < 1 ? 'Just now' : `${mins}m ago`;
    }
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'Yesterday';
    if (days < 7) return `${days}d ago`;
    return date.toLocaleDateString();
  }

  function getStatusColor(status: string, hasFlags: boolean): string {
    if (hasFlags) return 'text-cg-amber-dark dark:text-cg-amber bg-cg-amber-subtle dark:bg-foreground/30';
    if (status === 'completed') return 'text-cg-sage-dark dark:text-cg-sage-light bg-cg-sage-subtle dark:bg-foreground/30';
    if (status === 'missed') return 'text-muted-foreground bg-muted';
    if (status === 'terminated') return 'text-cg-error dark:text-cg-error-light bg-cg-error-subtle dark:bg-cg-error-deep/30';
    return 'text-cg-slate dark:text-cg-slate-light bg-cg-slate-subtle dark:bg-foreground/30';
  }

  if (isLoading) {
    return (
      <div className={cn('bg-card rounded-2xl border border-border p-6', className)} role="status" aria-label="Loading recent Circle calls">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Phone className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Circle calls
          </h3>
        </div>
        <div className="space-y-3" aria-hidden="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="animate-pulse flex items-center gap-3 p-3 bg-muted rounded-xl">
              <div className="w-10 h-10 bg-muted rounded-full" />
              <div className="flex-1 space-y-2">
                <div className="h-4 bg-muted rounded w-3/4" />
                <div className="h-3 bg-muted rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={cn('bg-card rounded-2xl border border-border p-6', className)}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Phone className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Circle calls
          </h3>
        </div>
        <div className="text-center py-6">
          <p className="text-sm text-muted-foreground" role="alert">{error}</p>
        </div>
      </div>
    );
  }

  if (calls.length === 0) {
    return (
      <div className={cn('bg-card rounded-2xl border border-border p-6', className)}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Phone className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Circle calls
          </h3>
        </div>
        <div className="text-center py-8">
          <Phone className="h-8 w-8 text-cg-slate mx-auto mb-3" aria-hidden="true" />
          <p className="text-sm text-foreground">No Circle calls yet</p>
          <p className="text-sm text-muted-foreground mt-1">When an approved Circle contact calls your children, the call shows up here.</p>
        </div>
      </div>
    );
  }

  // Calculate stats
  const totalCalls = calls.length;
  const totalDuration = calls.reduce((sum, call) => sum + (call.duration_seconds || 0), 0);
  const flaggedCalls = calls.filter(c => c.aria_intervention_count > 0).length;

  return (
    <div className={cn('bg-card rounded-2xl border border-border p-6', className)}>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Phone className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Circle calls
          </h3>
          <p className="text-sm text-muted-foreground mt-0.5">
            {totalCalls} {totalCalls === 1 ? 'call' : 'calls'} • {formatDuration(totalDuration)} total
          </p>
        </div>
        <button
          type="button"
          onClick={() => router.push(`/family-files/${familyFileId}/circle-calls`)}
          className="min-h-[44px] text-sm text-cg-slate hover:text-cg-slate-dark font-medium flex items-center gap-1"
        >
          View all calls
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Safety Notice if flags */}
      {flaggedCalls > 0 && (
        <div className="mb-4 p-3 bg-cg-amber-subtle dark:bg-foreground/20 border border-cg-amber-subtle dark:border-foreground/40 rounded-xl flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 text-cg-amber-dark dark:text-cg-amber mt-0.5 flex-shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <p className="text-sm font-medium text-foreground dark:text-cg-amber">
              {flaggedCalls} {flaggedCalls === 1 ? 'call has' : 'calls have'} safety notices
            </p>
            <p className="text-sm text-cg-amber-dark dark:text-cg-amber mt-0.5">
              ARIA noted something worth reviewing. Open the call to see the details.
            </p>
          </div>
        </div>
      )}

      {/* Recent Calls List */}
      <div className="space-y-2">
        {calls.map((call) => (
          <button
            type="button"
            key={call.id}
            onClick={() => router.push(`/family-files/${familyFileId}/circle-calls/${call.id}`)}
            className="w-full p-3 rounded-xl hover:bg-muted transition-colors border border-border hover:border-border"
          >
            <div className="flex items-center gap-3">
              {/* Call Type Icon */}
              <div className={cn(
                'w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0',
                call.call_type === 'video' ? 'bg-cg-slate-subtle dark:bg-foreground/30' : 'bg-muted'
              )}>
                {call.call_type === 'video' ? (
                  <Video className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                ) : (
                  <Phone className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                )}
              </div>

              {/* Call Info */}
              <div className="flex-1 min-w-0 text-left">
                <div className="flex items-center gap-2">
                  <p className="font-medium text-foreground text-sm truncate">
                    {call.circle_contact_name} <span aria-hidden="true">→</span><span className="sr-only">called</span> {call.child_name}
                  </p>
                  {call.aria_intervention_count > 0 && (
                    <div className="flex items-center gap-1 px-1.5 py-0.5 bg-cg-amber-subtle dark:bg-foreground/30 rounded-full">
                      <Shield className="h-3 w-3 text-cg-amber-dark dark:text-cg-amber" aria-hidden="true" />
                      <span className="text-xs font-medium text-cg-amber-dark dark:text-cg-amber">
                        {call.aria_intervention_count}
                        <span className="sr-only"> safety notices</span>
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <span className="text-xs text-muted-foreground flex items-center gap-1">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    {formatDate(call.initiated_at)}
                  </span>
                  {(call.duration_seconds ?? 0) > 0 && (
                    <>
                      <span className="text-xs text-muted-foreground">•</span>
                      <span className="text-xs text-muted-foreground">
                        {formatDuration(call.duration_seconds)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Status Badge */}
              <div className={cn(
                'px-2 py-1 rounded-full text-xs font-medium flex-shrink-0',
                getStatusColor(call.status, call.aria_intervention_count > 0)
              )}>
                {call.aria_terminated_call
                  ? 'Ended by ARIA'
                  : call.status === 'completed'
                    ? 'Completed'
                    : call.status.charAt(0).toUpperCase() + call.status.slice(1)}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
