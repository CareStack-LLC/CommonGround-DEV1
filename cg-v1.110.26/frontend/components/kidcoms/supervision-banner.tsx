'use client';

import type { SupervisionState } from '@/hooks/use-supervised-visit';

interface Props {
  isSupervised: boolean;
  state: SupervisionState;
  consentText: string | null;
  rules: string[];
  warning: string | null;
  onDismissWarning: () => void;
  pauseReason: string | null;
  onAcknowledge: () => void;
}

/**
 * Supervised-visit UI for parents: a standing notice, private warnings,
 * and the pause screen. Plain, calm language; announced to screen readers.
 */
export function SupervisionBanner({
  isSupervised, state, consentText, rules, warning, onDismissWarning, pauseReason, onAcknowledge,
}: Props) {
  if (!isSupervised && state === 'off') return null;

  return (
    <>
      {isSupervised && consentText && state !== 'ended' && (
        <section
          aria-label="Supervised visit"
          className="mx-4 mt-3 rounded-lg border border-[var(--portal-border,rgba(45,106,143,0.3))] bg-[var(--portal-surface,#FFFFFF)] px-4 py-3 text-sm text-[var(--portal-text,#1E3A4A)]"
        >
          <p className="font-semibold">This is a supervised visit.</p>
          <p className="mt-1">{consentText}</p>
          {rules.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer font-medium underline">Visit rules</summary>
              <ul className="mt-1 list-disc pl-5">
                {rules.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </details>
          )}
        </section>
      )}

      {isSupervised && warning && state === 'active' && (
        <div role="alert" className="mx-4 mt-3 flex items-start justify-between gap-3 rounded-lg border-2 border-cg-amber-deep bg-amber-50 px-4 py-3 text-sm text-cg-ink">
          <p><span className="font-semibold">Reminder: </span>{warning} Another reminder will pause the visit.</p>
          <button type="button" onClick={onDismissWarning} className="shrink-0 rounded-md border border-cg-ink/30 px-3 py-1.5 font-medium">
            OK
          </button>
        </div>
      )}

      {state === 'paused' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--portal-overlay, rgba(30, 58, 74, 0.55))' }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="sv-pause-title"
               className="w-full max-w-md rounded-xl border border-[var(--portal-border,rgba(45,106,143,0.3))] bg-[var(--portal-surface,#FFFFFF)] p-6 text-[var(--portal-text,#1E3A4A)]">
            <h2 id="sv-pause-title" className="text-lg font-semibold">The visit is paused</h2>
            <p className="mt-2 text-sm">{pauseReason || 'The visit is paused for a moment.'}</p>
            {isSupervised ? (
              <>
                <p className="mt-2 text-sm">
                  Your camera and microphone are off. Your child sees a short-break screen.
                  Continuing means you agree to keep to the visit rules; one more problem ends the call.
                </p>
                <button type="button" onClick={onAcknowledge} autoFocus
                        className="mt-4 w-full rounded-lg bg-cg-sage-deep px-4 py-3 font-semibold text-white">
                  I understand, continue the visit
                </button>
              </>
            ) : (
              <p className="mt-2 text-sm">It will continue when the supervised parent acknowledges the rules.</p>
            )}
          </div>
        </div>
      )}

      {state === 'ended' && (
        <div role="status" className="mx-4 mt-3 rounded-lg border border-[var(--portal-border,rgba(45,106,143,0.3))] bg-[var(--portal-surface,#FFFFFF)] px-4 py-3 text-sm text-[var(--portal-text,#1E3A4A)]">
          The supervised visit has ended. A summary is available to both parents.
        </div>
      )}
    </>
  );
}
