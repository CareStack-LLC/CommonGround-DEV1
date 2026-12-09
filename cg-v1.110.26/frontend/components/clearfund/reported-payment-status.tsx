'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle, Clock, Undo2 } from 'lucide-react';
import { clearfundAPI, LedgerEntry } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** True when a ledger row is a parent's own report (not paid through Stripe). */
export function isReportedPayment(entry: LedgerEntry): boolean {
  return !!entry.confirmation_status && entry.confirmation_status !== 'verified';
}

/** Whether the row counts as paid (legacy rows, Stripe-verified rows and confirmed reports do). */
export function countsAsPaid(entry: LedgerEntry): boolean {
  if (typeof entry.counts_as_paid === 'boolean') return entry.counts_as_paid;
  return !entry.confirmation_status || entry.confirmation_status === 'verified' || entry.confirmation_status === 'confirmed';
}

/**
 * Status line + actions for a self-reported ClearFund payment.
 *
 * - The other parent sees Confirm / Dispute while it waits for confirmation.
 * - The parent who reported it can withdraw it until it's confirmed.
 * Renders nothing for Stripe-paid or legacy rows.
 */
export function ReportedPaymentStatus({
  entry,
  currentUserId,
  onChanged,
}: {
  entry: LedgerEntry;
  currentUserId: string;
  onChanged: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);

  if (!isReportedPayment(entry)) return null;

  const status = entry.confirmation_status;
  const isReporter = entry.reported_by === currentUserId;
  const who = isReporter ? 'you' : entry.reported_by_name || 'the other parent';
  const canReview = !isReporter && entry.obligor_id !== currentUserId && status === 'pending_confirmation';
  const canWithdraw = isReporter && (status === 'pending_confirmation' || status === 'disputed');

  const run = async (action: () => Promise<unknown>, failMessage: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch {
      setError(failMessage);
    } finally {
      setBusy(false);
    }
  };

  const submitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) {
      setNoteError('Add a short note so the other parent knows what is wrong.');
      return;
    }
    await run(
      () => clearfundAPI.disputeReportedPayment(entry.id, note.trim()),
      "We couldn't save your dispute. Try again in a moment.",
    );
    setDisputeOpen(false);
    setNote('');
  };

  let label: React.ReactNode;
  if (status === 'pending_confirmation') {
    label = (
      <span className="inline-flex items-center gap-1 text-cg-amber-dark">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        Reported by {who} · waiting for {isReporter ? 'the other parent' : 'you'} to confirm · not counted yet
      </span>
    );
  } else if (status === 'confirmed') {
    label = (
      <span className="inline-flex items-center gap-1 text-cg-sage-dark">
        <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />
        Reported by {who} · confirmed by {isReporter ? 'the other parent' : 'you'}
      </span>
    );
  } else if (status === 'disputed') {
    label = (
      <span className="inline-flex items-center gap-1 text-cg-error">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        Reported by {who} · disputed · not counted
      </span>
    );
  } else {
    label = (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
        Reported by {who} · withdrawn
      </span>
    );
  }

  return (
    <div className="mt-1 space-y-2 text-sm">
      <p>{label}</p>
      {status === 'disputed' && entry.dispute_note && (
        <p className="text-sm text-foreground bg-cg-error-subtle rounded-lg px-3 py-2">
          <span className="font-medium">Dispute note:</span> {entry.dispute_note}
        </p>
      )}
      {(canReview || canWithdraw) && (
        <div className="flex flex-wrap gap-2">
          {canReview && (
            <>
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  run(
                    () => clearfundAPI.confirmReportedPayment(entry.id),
                    "We couldn't confirm this payment. Try again in a moment.",
                  )
                }
              >
                Confirm I received it
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setDisputeOpen(true)}>
                Dispute
              </Button>
            </>
          )}
          {canWithdraw && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(
                  () => clearfundAPI.withdrawReportedPayment(entry.id),
                  "We couldn't withdraw this payment. Try again in a moment.",
                )
              }
            >
              Withdraw report
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-cg-error">
          {error}
        </p>
      )}

      <Dialog
        open={disputeOpen}
        onOpenChange={(open) => {
          setDisputeOpen(open);
          if (!open) {
            setNote('');
            setNoteError(null);
          }
        }}
      >
        <DialogContent>
          <form onSubmit={submitDispute} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Dispute this payment</DialogTitle>
              <DialogDescription>
                It stays in the ledger with your note and doesn&apos;t count as paid. The other parent is told.
              </DialogDescription>
            </DialogHeader>
            <div>
              <label htmlFor={`dispute-note-${entry.id}`} className="block text-sm font-bold text-foreground mb-2">
                What&apos;s wrong with it?
              </label>
              <textarea
                id={`dispute-note-${entry.id}`}
                value={note}
                maxLength={1000}
                onChange={(e) => {
                  setNote(e.target.value);
                  if (noteError) setNoteError(null);
                }}
                rows={3}
                aria-invalid={noteError ? true : undefined}
                aria-describedby={noteError ? `dispute-note-error-${entry.id}` : undefined}
                className="w-full px-4 py-3 border border-border rounded-xl bg-card text-foreground resize-none focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)]/20 focus:border-[var(--portal-primary)]"
              />
              {noteError && (
                <p id={`dispute-note-error-${entry.id}`} role="alert" className="mt-2 text-sm text-cg-error">
                  {noteError}
                </p>
              )}
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setDisputeOpen(false)}>
                Go back
              </Button>
              <Button type="submit" variant="destructive" disabled={busy}>
                {busy ? 'Saving…' : 'Dispute payment'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
