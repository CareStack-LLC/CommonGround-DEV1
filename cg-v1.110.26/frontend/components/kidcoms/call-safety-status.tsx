'use client';

import { Coffee, Shield, ShieldAlert, ShieldOff } from 'lucide-react';
import type { CallMonitorState } from '@/hooks/use-call-monitor';

/**
 * Honest safety status for call screens. Everything here is driven by what
 * the server reports (see hooks/use-call-monitor.ts): the shield only shows
 * as "on" while the server confirmed a check in the last 30 seconds.
 */

type Variant = 'child' | 'adult';

interface BadgeCopy {
  text: string;
  tone: 'on' | 'wait' | 'off';
}

// KidSpace voice: short, plain, never scary, never the child's fault.
const CHILD_COPY: Record<CallMonitorState, BadgeCopy | null> = {
  active: { text: 'Safety check is on', tone: 'on' },
  starting: { text: 'Safety check is starting', tone: 'wait' },
  waiting: null, // nobody to check yet: say nothing rather than promise
  paused: { text: 'Little break', tone: 'wait' },
  unavailable: { text: 'Safety check is off right now', tone: 'off' },
  unknown: null,
  off: null,
  ended: null,
};

const ADULT_COPY: Record<CallMonitorState, BadgeCopy | null> = {
  active: { text: 'Safety checks on', tone: 'on' },
  starting: { text: 'Starting safety checks', tone: 'wait' },
  waiting: { text: 'Safety checks start when the adult joins', tone: 'wait' },
  paused: { text: 'Paused by safety checks', tone: 'wait' },
  unavailable: { text: 'Not being checked right now', tone: 'off' },
  unknown: { text: 'Safety check status unknown', tone: 'off' },
  off: { text: 'Not monitored', tone: 'off' },
  ended: null,
};

interface BadgeProps {
  state: CallMonitorState;
  variant: Variant;
  /** Extra classes for size / colour context (dark or light header). */
  className?: string;
  onDark?: boolean;
}

/** Small inline status for the call header. */
export function CallSafetyBadge({ state, variant, className = '', onDark = false }: BadgeProps) {
  const copy = (variant === 'child' ? CHILD_COPY : ADULT_COPY)[state];
  if (!copy) return null;
  const Icon = copy.tone === 'on' ? Shield : copy.tone === 'wait' ? (state === 'paused' ? Coffee : Shield) : ShieldOff;
  const tone =
    variant === 'child'
      ? copy.tone === 'on' ? 'text-kid-go' : copy.tone === 'wait' ? 'text-kid-muted' : 'text-kid-warm'
      : onDark
        ? copy.tone === 'on' ? 'text-green-300' : copy.tone === 'wait' ? 'text-gray-300' : 'text-amber-300'
        : copy.tone === 'on' ? 'text-cg-sage-deep' : copy.tone === 'wait' ? 'text-muted-foreground' : 'text-cg-amber-deep';
  return (
    <span role="status" className={`inline-flex items-center gap-1 ${tone} ${className}`}>
      <Icon className={variant === 'child' ? 'h-4 w-4' : 'h-3.5 w-3.5'} aria-hidden="true" />
      {copy.text}
    </span>
  );
}

interface ChildBreakProps {
  state: CallMonitorState;
  /** Fixed text from the server ("Taking a little break. Back soon!"). */
  childText: string | null;
}

/**
 * The child's screen while the other person is paused, or after the server
 * ended the call. Calm, no reasons, nothing the child did.
 */
export function ChildBreakScreen({ state, childText }: ChildBreakProps) {
  const paused = state === 'paused';
  const ended = state === 'ended' && !!childText;
  if (!paused && !ended) return null;
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: 'var(--portal-overlay, rgba(30, 58, 74, 0.55))' }}
    >
      <div
        role="status"
        aria-live="polite"
        className="bg-kid-card rounded-kid border border-kid-line p-8 max-w-md w-full text-center shadow-md"
      >
        <div className="w-16 h-16 rounded-full bg-kid-wash flex items-center justify-center mx-auto mb-4" aria-hidden="true">
          <Coffee className="h-8 w-8 text-kid-warm" />
        </div>
        <h2 className="text-xl font-bold text-kid-ink mb-2" style={{ fontFamily: 'var(--portal-font-heading)' }}>
          {paused ? 'Little break' : 'All done for now'}
        </h2>
        <p className="text-lg text-kid-ink">
          {childText || (paused ? 'Taking a little break. Back soon!' : 'This call is done for now.')}
        </p>
        <p className="mt-3 text-base text-kid-muted">You didn&apos;t do anything wrong.</p>
      </div>
    </div>
  );
}

interface AdultProps {
  state: CallMonitorState;
  pauseKind: 'violation' | 'monitoring' | 'unchecked' | null;
  /** Shown while this device relays its microphone. */
  notice: string | null;
  warning: string | null;
  onDismissWarning: () => void;
  message: string | null;
  onAcknowledge: () => void;
  /** True when this device's microphone is the one being checked. */
  isRelaying: boolean;
}

/**
 * Adult-side notices: the standing "your microphone is checked" line, private
 * reminders, and the pause dialog. Plain language, announced to screen readers.
 */
export function CallSafetyNotices({
  state, pauseKind, notice, warning, onDismissWarning, message, onAcknowledge, isRelaying,
}: AdultProps) {
  const showGap = isRelaying && (state === 'unavailable' || state === 'unknown');
  return (
    <>
      {isRelaying && notice && state !== 'ended' && (
        <details className="mx-4 mt-3 rounded-lg border border-[var(--portal-border,rgba(45,106,143,0.3))] bg-[var(--portal-surface,#FFFFFF)] px-4 py-2 text-sm text-[var(--portal-text,#1E3A4A)]">
          <summary className="cursor-pointer font-medium">What you say on this call is checked</summary>
          <p className="mt-1">{notice}</p>
        </details>
      )}

      {showGap && (
        <div role="status" className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-cg-amber-deep bg-amber-50 px-4 py-3 text-sm text-cg-ink">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{message || "Safety checks aren't running right now. This part of the call is not being monitored."}</p>
        </div>
      )}

      {warning && state !== 'paused' && state !== 'ended' && (
        <div role="alert" className="mx-4 mt-3 flex items-start justify-between gap-3 rounded-lg border-2 border-cg-amber-deep bg-amber-50 px-4 py-3 text-sm text-cg-ink">
          <p>{warning}</p>
          <button type="button" onClick={onDismissWarning} className="shrink-0 rounded-md border border-cg-ink/30 px-3 py-1.5 font-medium">
            OK
          </button>
        </div>
      )}

      {isRelaying && state === 'paused' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--portal-overlay, rgba(30, 58, 74, 0.55))' }}>
          <div
            role="alertdialog" aria-modal="true" aria-labelledby="call-safety-pause-title"
            className="w-full max-w-md rounded-xl border border-[var(--portal-border,rgba(45,106,143,0.3))] bg-[var(--portal-surface,#FFFFFF)] p-6 text-[var(--portal-text,#1E3A4A)]"
          >
            <h2 id="call-safety-pause-title" className="text-lg font-semibold">Your microphone and camera are paused</h2>
            <p className="mt-2 text-sm">
              {message || (pauseKind === 'violation'
                ? 'Something you said was flagged. The child sees a short-break screen.'
                : "Safety checks aren't available right now. The child sees a short-break screen.")}
            </p>
            {pauseKind === 'violation' ? (
              <button
                type="button" onClick={onAcknowledge}
                className="mt-4 w-full rounded-lg bg-cg-sage-deep px-4 py-3 font-semibold text-white"
              >
                I understand, continue the call
              </button>
            ) : (
              <p className="mt-2 text-sm">The call continues by itself when checks are back. Keep this page open.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
