'use client';

/**
 * Wave 4-Alt — Child Support Tracking page.
 *
 * CommonGround does NOT process child-support money. Parents pay their
 * state SDU directly via the state portal. This page:
 *   1. Shows the user their state's SDU with a deep link to the portal
 *   2. Lets them record a payment they just made (amount, date, confirmation #)
 *   3. Shows the ledger of logged payments for court/parent visibility
 *   4. Lets the other parent contest a log if they disagree
 */

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileText,
  Flag,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  sduAPI,
  SduInfo,
  ChildSupportPaymentLog,
} from '@/lib/api';
import { safeCurrency } from '@/lib/format-utils';
import { errorMessage } from '@/components/schedule-v2/format';
import { useAuth } from '@/lib/auth-context';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

function todayIsoDate(): string {
  const d = new Date();
  // yyyy-mm-dd, rendered as naive ISO for <input type="date">
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function statusLabel(log: ChildSupportPaymentLog): { text: string; tone: string } {
  switch (log.status) {
    case 'verified':
      return { text: 'Verified', tone: 'text-cg-sage-dark bg-cg-sage-subtle border-cg-sage-subtle' };
    case 'contested':
      // Amber, not red: a contest needs attention but doesn't mean anyone is at fault.
      return { text: 'Contested', tone: 'text-cg-amber-dark bg-cg-amber-subtle border-cg-amber-subtle' };
    case 'voided':
      return { text: 'Voided', tone: 'text-muted-foreground bg-muted border-border' };
    default:
      return { text: 'Logged', tone: 'text-foreground bg-background border-border' };
  }
}

const fieldClass =
  'mt-1 block w-full h-11 rounded-xl border border-border bg-background px-3 py-2 text-base';
const labelTextClass = 'text-sm font-medium text-foreground';
const hintClass = 'font-normal text-muted-foreground';

function ChildSupportTrackingInner() {
  const params = useParams();
  const { user } = useAuth();
  const familyFileId = params.id as string;

  const [states, setStates] = useState<SduInfo[]>([]);
  // If the user has a state on their profile, prefer that — else CA
  // as a sane default (our registry's anchor).
  const userState = (user as { state?: string } | null)?.state?.toUpperCase();
  const [chosenState, setChosenState] = useState<string | null>(null);
  const selectedState = chosenState ?? (userState && userState.length === 2 ? userState : 'CA');
  const [sduState, setSduState] = useState<{ code: string; info: SduInfo | null } | null>(null);
  const sdu = sduState?.code === selectedState ? sduState.info : null;

  const [logs, setLogs] = useState<ChildSupportPaymentLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);

  const [showLogForm, setShowLogForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Contest dialog
  const [contestTarget, setContestTarget] = useState<ChildSupportPaymentLog | null>(null);
  const [contestReason, setContestReason] = useState('');
  const [contesting, setContesting] = useState(false);

  // New-log form fields
  const [county, setCounty] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIsoDate());
  const [confirmationNumber, setConfirmationNumber] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [channel, setChannel] = useState<'sdu' | 'informal'>('sdu');
  const [notes, setNotes] = useState('');

  // Fetch the selected SDU's details whenever the state changes.
  useEffect(() => {
    if (!selectedState) return;
    let alive = true;
    sduAPI
      .getState(selectedState)
      .then((info) => alive && setSduState({ code: selectedState, info }))
      .catch((err) => {
        console.warn('SDU lookup failed', err);
        if (alive) setSduState({ code: selectedState, info: null });
      });
    return () => {
      alive = false;
    };
  }, [selectedState]);

  // Initial load: state directory + payment history.
  useEffect(() => {
    let alive = true;
    sduAPI
      .listStates()
      .then((rows) => alive && setStates(rows))
      .catch((err) => alive && setError(errorMessage(err, "We couldn't load the list of states. Refresh the page to try again.")));
    sduAPI
      .listPaymentLogs({ family_file_id: familyFileId })
      .then((rows) => alive && setLogs(rows))
      .catch((err) => alive && setError(errorMessage(err, "We couldn't load your payment history. Refresh the page to try again.")))
      .finally(() => alive && setLoadingLogs(false));
    return () => {
      alive = false;
    };
  }, [familyFileId]);

  const loadLogs = async () => {
    setLoadingLogs(true);
    try {
      const rows = await sduAPI.listPaymentLogs({ family_file_id: familyFileId });
      setLogs(rows);
    } catch (err) {
      setError(errorMessage(err, "We couldn't load your payment history. Try again in a moment."));
    } finally {
      setLoadingLogs(false);
    }
  };

  const totalLogged = useMemo(
    () =>
      logs
        .filter((l) => l.status !== 'voided' && l.status !== 'contested')
        .reduce((sum, l) => sum + Number(l.amount || 0), 0),
    [logs],
  );

  const handleOpenSduPortal = () => {
    if (!sdu) return;
    window.open(sdu.sdu_url, '_blank', 'noopener,noreferrer');
  };

  const handleSubmitLog = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!amount || Number(amount) <= 0) {
      setError('Enter an amount above $0.');
      return;
    }
    setSubmitting(true);
    try {
      const paymentIsoDate = new Date(paymentDate).toISOString();
      await sduAPI.createPaymentLog({
        family_file_id: familyFileId,
        state_code: selectedState,
        county: county || undefined,
        amount: Number(amount),
        payment_date: paymentIsoDate,
        confirmation_number: confirmationNumber || undefined,
        receipt_url: receiptUrl || undefined,
        payment_channel: channel,
        notes: notes || undefined,
      });
      setAmount('');
      setConfirmationNumber('');
      setReceiptUrl('');
      setCounty('');
      setNotes('');
      setShowLogForm(false);
      await loadLogs();
    } catch (err) {
      setError(errorMessage(err, "We couldn't save this payment. Check your connection and try again."));
    } finally {
      setSubmitting(false);
    }
  };

  const openContest = (log: ChildSupportPaymentLog) => {
    setContestReason('');
    setContestTarget(log);
  };

  const handleContest = async () => {
    if (!contestTarget || contestReason.trim().length < 3) return;
    setContesting(true);
    try {
      await sduAPI.contestPaymentLog(contestTarget.id, contestReason.trim());
      setContestTarget(null);
      await loadLogs();
    } catch (err) {
      setContestTarget(null);
      setError(errorMessage(err, "We couldn't send your contest. Try again in a moment."));
    } finally {
      setContesting(false);
    }
  };

  const handleVerify = async (log: ChildSupportPaymentLog) => {
    try {
      await sduAPI.verifyPaymentLog(log.id);
      await loadLogs();
    } catch (err) {
      setError(errorMessage(err, "We couldn't mark this payment as verified. Try again in a moment."));
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href={`/family-files/${familyFileId}`}
            className="inline-flex items-center gap-1.5 min-h-11 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Family File
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={loadLogs}
            aria-label="Refresh payment history"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>

        <header>
          <h1 className="text-2xl font-bold">Child support tracking</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            CommonGround doesn&apos;t process child-support payments — your state does,
            through its State Disbursement Unit. Pay through the state portal,
            then log it here so both parents (and the court) see the record.
          </p>
        </header>

        {error && (
          <div role="alert" className="rounded-xl border border-cg-error-subtle bg-cg-error-subtle text-cg-error-dark px-4 py-3 text-sm flex items-start gap-2">
            <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* SDU card */}
        <section className="rounded-2xl border bg-card border-border p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-cg-sage-dark" />
                Pay through your state SDU
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Choose your state, open the portal, and make your payment there.
                When you&apos;re back, use the log form below to record it.
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-[240px_1fr]">
            <div>
              <label htmlFor="sdu-state" className={labelTextClass}>State</label>
              <select
                id="sdu-state"
                value={selectedState}
                onChange={(e) => setChosenState(e.target.value)}
                className={fieldClass}
              >
                {states.map((s) => (
                  <option key={s.state_code} value={s.state_code}>
                    {s.state_name}
                  </option>
                ))}
              </select>
            </div>

            {sdu && (
              <div className="rounded-xl border border-border bg-muted/30 p-4">
                <p className="font-medium">{sdu.sdu_name}</p>
                {sdu.notes && (
                  <p className="text-sm text-muted-foreground mt-1">{sdu.notes}</p>
                )}
                {sdu.phone && (
                  <p className="text-sm text-muted-foreground mt-1">
                    Phone: {sdu.phone}
                  </p>
                )}
                {sdu.requires_county && (
                  <p className="text-sm text-cg-amber-dark mt-1">
                    This state routes by county — have your county ready.
                  </p>
                )}
                {!sdu.accepts_online && (
                  <p className="text-sm text-cg-amber-dark mt-1">
                    Online payments aren&apos;t available for this state — you may
                    need to mail a money order.
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" onClick={handleOpenSduPortal}>
                    <ExternalLink className="h-4 w-4" />
                    Open {sdu.state_name} SDU
                  </Button>
                  <Button asChild variant="outline">
                    <a
                      href={sdu.info_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <FileText className="h-4 w-4" />
                      Read about {sdu.state_name} payments
                    </a>
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Payment log form toggle */}
        <section className="rounded-2xl border bg-card border-border p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold">Log a payment</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Already paid? Record it for the other parent and the court.
              </p>
            </div>
            <Button
              type="button"
              variant={showLogForm ? 'outline' : 'default'}
              onClick={() => setShowLogForm((s) => !s)}
              aria-expanded={showLogForm}
            >
              {showLogForm ? (
                <>
                  <X className="h-4 w-4" />
                  Cancel
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  Log a payment
                </>
              )}
            </Button>
          </div>

          {showLogForm && (
            <form onSubmit={handleSubmitLog} className="mt-5 grid gap-4 md:grid-cols-2">
              <div className="md:col-span-1">
                <label htmlFor="cs-amount" className={labelTextClass}>Amount ($)</label>
                <input
                  id="cs-amount"
                  type="number"
                  step="0.01"
                  min="0"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                  className={fieldClass}
                />
              </div>
              <div className="md:col-span-1">
                <label htmlFor="cs-date" className={labelTextClass}>Payment date</label>
                <input
                  id="cs-date"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                  className={fieldClass}
                />
              </div>
              <div className="md:col-span-1">
                <label htmlFor="cs-confirmation" className={labelTextClass}>
                  Confirmation number <span className={hintClass}>(recommended)</span>
                </label>
                <input
                  id="cs-confirmation"
                  type="text"
                  value={confirmationNumber}
                  onChange={(e) => setConfirmationNumber(e.target.value)}
                  className={fieldClass}
                  placeholder="From the SDU portal"
                />
              </div>
              <div className="md:col-span-1">
                <label htmlFor="cs-county" className={labelTextClass}>
                  County <span className={hintClass}>(if applicable)</span>
                </label>
                <input
                  id="cs-county"
                  type="text"
                  value={county}
                  onChange={(e) => setCounty(e.target.value)}
                  className={fieldClass}
                />
              </div>
              <div className="md:col-span-1">
                <label htmlFor="cs-receipt" className={labelTextClass}>
                  Receipt link <span className={hintClass}>(optional)</span>
                </label>
                <input
                  id="cs-receipt"
                  type="url"
                  value={receiptUrl}
                  onChange={(e) => setReceiptUrl(e.target.value)}
                  placeholder="https://…"
                  className={fieldClass}
                />
              </div>
              <div className="md:col-span-1">
                <label htmlFor="cs-channel" className={labelTextClass}>How you paid</label>
                <select
                  id="cs-channel"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as 'sdu' | 'informal')}
                  className={fieldClass}
                >
                  <option value="sdu">Paid through SDU</option>
                  <option value="informal">Informal / direct pay</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label htmlFor="cs-notes" className={labelTextClass}>
                  Notes <span className={hintClass}>(optional)</span>
                </label>
                <textarea
                  id="cs-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  className="mt-1 block w-full rounded-xl border border-border bg-background px-3 py-2 text-base"
                />
              </div>
              <div className="md:col-span-2 flex justify-end gap-2">
                <Button type="submit" disabled={submitting}>
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save payment
                </Button>
              </div>
            </form>
          )}
        </section>

        {/* History */}
        <section className="rounded-2xl border bg-card border-border p-6">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-lg font-semibold">Payment history</h2>
            <div className="text-sm text-muted-foreground">
              {logs.length} {logs.length === 1 ? 'entry' : 'entries'} ·{' '}
              <span className="font-semibold">{safeCurrency(totalLogged)}</span> total
            </div>
          </div>

          {loadingLogs ? (
            <div className="flex justify-center items-center gap-2 py-10 text-sm text-muted-foreground" role="status">
              <Loader2 className="h-6 w-6 animate-spin" />
              Loading payment history…
            </div>
          ) : logs.length === 0 ? (
            <div className="mt-4 space-y-3">
              <p className="text-sm text-muted-foreground">
                No payments logged yet. When you or the other parent log a payment, it shows up here.
              </p>
              {!showLogForm && (
                <Button type="button" variant="outline" onClick={() => setShowLogForm(true)}>
                  <Plus className="h-4 w-4" />
                  Log a payment
                </Button>
              )}
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {logs.map((log) => {
                const badge = statusLabel(log);
                const loggedByMe = log.logged_by === user?.id;
                const canContest = !loggedByMe && log.status === 'logged';
                const canVerify =
                  loggedByMe && log.status === 'logged' && log.confirmation_number;
                return (
                  <li key={log.id} className="py-4 flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold">
                          {safeCurrency(log.amount)}
                        </span>
                        <span
                          className={`text-xs font-medium px-2 py-0.5 rounded-full border ${badge.tone}`}
                        >
                          {badge.text}
                        </span>
                        {log.payment_channel === 'informal' && (
                          <span className="text-xs text-cg-amber-dark bg-cg-amber-subtle border border-cg-amber-subtle px-2 py-0.5 rounded-full">
                            Informal
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-muted-foreground mt-0.5">
                        {new Date(log.payment_date).toLocaleDateString()} ·{' '}
                        {log.state_code}
                        {log.county ? `, ${log.county}` : ''}
                      </div>
                      {log.confirmation_number && (
                        <div className="text-sm text-muted-foreground mt-0.5">
                          Confirmation: {log.confirmation_number}
                        </div>
                      )}
                      {log.notes && (
                        <div className="text-sm mt-1">{log.notes}</div>
                      )}
                      {log.status === 'contested' && log.contested_reason && (
                        <div className="mt-1 text-sm text-cg-amber-dark bg-cg-amber-subtle border border-cg-amber-subtle rounded-md px-2 py-1">
                          Contested: {log.contested_reason}
                        </div>
                      )}
                      {log.receipt_url && (
                        <Link
                          href={log.receipt_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-sm text-primary hover:underline mt-1"
                        >
                          <FileText className="h-4 w-4" />
                          View receipt
                        </Link>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      {canContest && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => openContest(log)}
                          className="min-h-11 text-cg-amber-dark"
                        >
                          <Flag className="h-4 w-4" />
                          Contest payment
                        </Button>
                      )}
                      {canVerify && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleVerify(log)}
                          className="min-h-11 text-cg-sage-dark"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Mark verified
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <Dialog
        open={contestTarget !== null}
        onOpenChange={(open) => {
          if (!open && !contesting) setContestTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Contest this payment</DialogTitle>
            <DialogDescription>
              Say why you disagree with this record. The other parent and the court will see your reason.
            </DialogDescription>
          </DialogHeader>
          <div>
            <label htmlFor="contest-reason" className={labelTextClass}>Reason</label>
            <textarea
              id="contest-reason"
              value={contestReason}
              onChange={(e) => setContestReason(e.target.value)}
              rows={3}
              aria-describedby="contest-reason-hint"
              className="mt-1 block w-full rounded-xl border border-border bg-background px-3 py-2 text-base"
            />
            <p id="contest-reason-hint" className="mt-1 text-sm text-muted-foreground">
              At least 3 characters.
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setContestTarget(null)} disabled={contesting}>
              Keep payment as is
            </Button>
            <Button
              type="button"
              variant="warning"
              onClick={handleContest}
              disabled={contesting || contestReason.trim().length < 3}
            >
              {contesting && <Loader2 className="h-4 w-4 animate-spin" />}
              Contest payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function ChildSupportTrackingPage() {
  return (
    <ProtectedRoute>
      <Navigation />
      <div className="max-w-7xl mx-auto px-4 py-6">
        <ChildSupportTrackingInner />
      </div>
    </ProtectedRoute>
  );
}
