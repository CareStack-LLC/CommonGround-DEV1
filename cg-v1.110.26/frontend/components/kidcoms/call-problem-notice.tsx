'use client';

import { RefreshCw, WifiOff } from 'lucide-react';
import type { CallProblem, DailyCallStatus } from '@/hooks/use-daily-call';

interface Props {
  problem: CallProblem | null;
  status: DailyCallStatus;
  networkWeak?: boolean;
  onRetryDevices: () => void;
  onRejoin: () => void;
  onDismiss?: () => void;
}

/**
 * What went wrong with the call, in words a child can follow, plus the one
 * thing to do about it. Device problems keep the call going; a lost
 * connection offers "Try again". Shared by every call screen.
 */
export function CallProblemNotice({ problem, status, networkWeak, onRetryDevices, onRejoin, onDismiss }: Props) {
  if (!problem && status === 'reconnecting') {
    return (
      <div
        role="status"
        data-testid="call-reconnecting"
        className="fixed top-4 left-1/2 z-[110] -translate-x-1/2 rounded-full bg-white/95 px-4 py-2 text-base font-semibold text-slate-800 shadow-lg"
      >
        <WifiOff className="mr-2 inline h-5 w-5" aria-hidden="true" />
        Reconnecting…
      </div>
    );
  }
  if (!problem) {
    if (!networkWeak || status !== 'joined') return null;
    return (
      <div
        role="status"
        data-testid="call-network-weak"
        className="fixed top-4 left-1/2 z-[110] -translate-x-1/2 rounded-full bg-white/90 px-4 py-2 text-sm text-slate-700 shadow"
      >
        The internet is slow, so the picture may be wobbly.
      </div>
    );
  }
  const retry = problem.retry === 'devices' ? onRetryDevices : problem.retry === 'rejoin' ? onRejoin : null;
  return (
    <div
      role="alert"
      data-testid="call-problem"
      data-problem={problem.kind}
      className="fixed inset-x-4 top-4 z-[110] mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl"
    >
      <p className="text-xl font-bold">{problem.title}</p>
      <p className="mt-1 text-lg text-slate-700">{problem.message}</p>
      <div className="mt-4 flex gap-3">
        {retry && (
          <button
            type="button"
            onClick={retry}
            className="inline-flex min-h-12 items-center rounded-full bg-emerald-600 px-5 text-lg font-semibold text-white"
          >
            <RefreshCw className="mr-2 h-5 w-5" aria-hidden="true" />
            Try again
          </button>
        )}
        {problem.inCall && onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-12 rounded-full border border-slate-300 px-5 text-lg font-semibold"
          >
            Keep going
          </button>
        )}
      </div>
    </div>
  );
}
