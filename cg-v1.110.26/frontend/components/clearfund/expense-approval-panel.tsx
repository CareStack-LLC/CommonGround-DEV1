'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock, Hourglass, Info, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  approvalNote,
  expenseApprovalAPI,
  formatUSD,
  isAwaitingApproval,
  isDeclined,
  splitForUser,
  type ObligationWithApproval,
} from '@/lib/expense-approval-api';
import type { Obligation } from '@/lib/api';

interface ExpenseApprovalPanelProps {
  obligation: Obligation | ObligationWithApproval;
  /** The signed-in parent. */
  userId: string | null | undefined;
  /** Parent A of the family file; their share is `petitioner_share`. */
  petitionerId: string | null | undefined;
  /**
   * Called after Approve or Decline succeeds, with the updated expense and a
   * plain confirmation line. The caller can show the line if it re-renders
   * the list (the panel keeps showing it otherwise).
   */
  onResponded?: (updated: ObligationWithApproval, confirmation: string) => void;
  /** Show the title, amount and a link to the expense (for lists). */
  showSummary?: boolean;
}

/**
 * Expense approval (expense_approval flag). The parent who did not add the
 * expense approves or declines it; the one who added it sees that it's
 * waiting. Shows who pays what in dollars before anyone decides.
 */
export function ExpenseApprovalPanel({
  obligation,
  userId,
  petitionerId,
  onResponded,
  showSummary = false,
}: ExpenseApprovalPanelProps) {
  const ids = useId();
  const noteId = `${ids}-note`;
  const reasonId = `${ids}-reason`;
  const reasonErrorId = `${ids}-reason-error`;
  const errorId = `${ids}-error`;

  const [note, setNote] = useState('');
  const [declineOpen, setDeclineOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<'approve' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  const awaiting = isAwaitingApproval(obligation);
  const declined = isDeclined(obligation);

  if (confirmation) {
    return (
      <div
        role="status"
        className="flex items-start gap-3 rounded-2xl border border-border bg-cg-sage-subtle p-4 text-foreground"
      >
        <CheckCircle2 className="mt-0.5 h-5 w-5 flex-shrink-0 text-cg-sage" aria-hidden="true" />
        <p className="font-medium">{confirmation}</p>
      </div>
    );
  }

  if (!awaiting && !declined) return null;

  const isCreator = !!userId && obligation.created_by === userId;
  const split = splitForUser(obligation, userId, petitionerId);
  const declineReason = declined ? approvalNote(obligation.notes, 'Declined') : null;

  async function respond(approve: boolean) {
    setError(null);
    if (!approve && !reason.trim()) {
      setReasonError('Tell the other parent why you are declining this expense.');
      return;
    }
    setSubmitting(approve ? 'approve' : 'decline');
    try {
      const updated = await expenseApprovalAPI.respond(obligation.id, approve, approve ? note : reason);
      setDeclineOpen(false);
      const line = approve
        ? 'Expense approved. The other parent was notified, and it can now be paid.'
        : 'Expense declined. The other parent was notified and can see your reason.';
      setConfirmation(line);
      onResponded?.(updated, line);
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : null;
      const text = message
        ? `We couldn't save your answer. ${message}`
        : "We couldn't save your answer. Check your connection and try again.";
      if (approve) setError(text);
      else setReasonError(text);
    } finally {
      setSubmitting(null);
    }
  }

  const status = declined
    ? { icon: XCircle, label: 'Declined', tone: 'bg-muted text-foreground' }
    : isCreator
      ? { icon: Hourglass, label: 'Waiting for the other parent', tone: 'bg-cg-slate-subtle text-foreground' }
      : { icon: Clock, label: 'Waiting for your approval', tone: 'bg-cg-amber-subtle text-cg-amber-dark' };
  const StatusIcon = status.icon;

  return (
    <section
      aria-label={`Approval for ${obligation.title}`}
      className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${status.tone}`}
          >
            <StatusIcon className="h-4 w-4" aria-hidden="true" />
            {status.label}
          </p>
          {showSummary && (
            <h3 className="mt-2 text-lg font-semibold text-foreground break-words">
              <Link
                href={`/payments/${obligation.id}`}
                className="underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)] rounded"
              >
                {obligation.title}
              </Link>
            </h3>
          )}
        </div>
        {showSummary && (
          <p className="font-mono tabular-nums text-lg font-semibold text-foreground">
            {formatUSD(obligation.total_amount)}
          </p>
        )}
      </div>

      {/* Who pays what, in dollars, before anyone decides. */}
      <p className="text-base text-foreground">
        {split ? (
          <>
            You pay <span className="font-mono tabular-nums font-semibold">{formatUSD(split.mine)}</span>
            <span aria-hidden="true"> · </span>
            <span className="sr-only">, </span>
            The other parent pays{' '}
            <span className="font-mono tabular-nums font-semibold">{formatUSD(split.theirs)}</span>
          </>
        ) : (
          <>
            Split {obligation.petitioner_percentage}/{100 - obligation.petitioner_percentage}:{' '}
            <span className="font-mono tabular-nums font-semibold">{formatUSD(obligation.petitioner_share)}</span>
            {' and '}
            <span className="font-mono tabular-nums font-semibold">{formatUSD(obligation.respondent_share)}</span>
          </>
        )}
      </p>

      {declined && (
        <div className="space-y-1 text-base text-foreground">
          <p>
            {isCreator ? 'The other parent declined this expense.' : 'You declined this expense.'} It
            can&apos;t be paid.
          </p>
          {declineReason && (
            <p>
              <span className="font-semibold">Reason:</span> {declineReason}
            </p>
          )}
        </div>
      )}

      {awaiting && isCreator && (
        <p className="flex items-start gap-2 text-base text-muted-foreground">
          <Info className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
          The other parent needs to approve this expense before either of you can pay. We&apos;ll let you
          know when they answer.
        </p>
      )}

      {awaiting && !isCreator && (
        <div className="space-y-4">
          <p className="text-base text-muted-foreground">
            Nobody can pay this expense until you approve it.
          </p>
          <div className="space-y-2">
            <Label htmlFor={noteId} className="text-sm font-semibold">
              Note to the other parent (optional)
            </Label>
            <Textarea
              id={noteId}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              className="min-h-[88px]"
            />
          </div>
          {error && (
            <p id={errorId} role="alert" className="flex items-start gap-2 text-sm font-medium text-cg-error">
              <XCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px]"
              onClick={() => {
                setReasonError(null);
                setDeclineOpen(true);
              }}
              disabled={submitting !== null}
            >
              Decline
            </Button>
            <Button
              type="button"
              className="min-h-[44px]"
              onClick={() => respond(true)}
              disabled={submitting !== null}
            >
              {submitting === 'approve' ? 'Approving…' : 'Approve expense'}
            </Button>
          </div>
        </div>
      )}

      <Dialog open={declineOpen} onOpenChange={(open) => !submitting && setDeclineOpen(open)}>
        <DialogContent className="w-[calc(100%-2rem)] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Decline this expense?</DialogTitle>
            <DialogDescription>
              &ldquo;{obligation.title}&rdquo; for {formatUSD(obligation.total_amount)}. The other parent
              will see your reason, and it stays in the record.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              respond(false);
            }}
            className="space-y-4"
            noValidate
          >
            <div className="space-y-2">
              <Label htmlFor={reasonId} className="text-sm font-semibold">
                Reason for declining
              </Label>
              <Textarea
                id={reasonId}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (reasonError) setReasonError(null);
                }}
                maxLength={1000}
                required
                aria-required="true"
                aria-invalid={reasonError ? true : undefined}
                aria-describedby={reasonError ? reasonErrorId : undefined}
                className="min-h-[100px]"
              />
              {reasonError && (
                <p id={reasonErrorId} role="alert" className="flex items-start gap-2 text-sm font-medium text-cg-error">
                  <XCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  {reasonError}
                </p>
              )}
            </div>
            <DialogFooter className="gap-3">
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px]"
                onClick={() => setDeclineOpen(false)}
                disabled={submitting !== null}
              >
                Keep it waiting
              </Button>
              <Button type="submit" variant="warning" className="min-h-[44px]" disabled={submitting !== null}>
                {submitting === 'decline' ? 'Declining…' : 'Decline expense'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export default ExpenseApprovalPanel;
