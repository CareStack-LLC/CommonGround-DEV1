'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  DollarSign,
  CheckCircle,
  AlertTriangle,
  Upload,
  FileText,
  User,
  Calendar,
  Shield,
  Receipt,
  ArrowUpRight,
  ArrowDownLeft,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import {
  clearfundAPI,
  walletAPI,
  getImageUrl,
  Obligation,
  FundingStatus,
  Attestation,
  VerificationArtifact,
  LedgerEntry,
  WalletWithBalance
} from '@/lib/api';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import FundingProgress from '@/components/clearfund/funding-progress';
import PayObligationModal from '@/components/wallet/pay-obligation-modal';
import { ExpenseApprovalPanel } from '@/components/clearfund/expense-approval-panel';
import { ReportedPaymentStatus, countsAsPaid } from '@/components/clearfund/reported-payment-status';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useFamilyFeatures } from '@/hooks/use-family-features';
import { canPay, obligationFamilyId } from '@/lib/expense-approval-api';

function formatCurrency(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(num);
}

function formatDate(dateString: string | undefined): string {
  if (!dateString) return 'Not set';
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function capitalizeFirst(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1).replace(/_/g, ' ');
}

// Text colours are the AA shades; the bright success/warning hues are decoration only.
const statusColors: Record<string, string> = {
  open: 'bg-cg-amber-subtle text-cg-amber',
  partially_funded: 'bg-cg-amber-subtle text-cg-amber',
  funded: 'bg-cg-sage-subtle text-cg-sage',
  pending_verification: 'bg-cg-slate-subtle text-cg-slate-dark',
  verified: 'bg-cg-sage-subtle text-cg-sage-dark',
  completed: 'bg-cg-sage-subtle text-cg-sage-dark',
  expired: 'bg-muted text-muted-foreground',
  cancelled: 'bg-cg-error-subtle text-cg-error',
  pending_approval: 'bg-cg-amber-subtle text-cg-amber-dark',
  declined: 'bg-muted text-foreground',
};

const statusLabels: Record<string, string> = {
  pending_approval: 'Waiting for approval',
  partially_funded: 'Partly paid',
  funded: 'Paid',
  pending_verification: 'Waiting for receipt',
  declined: 'Declined',
};

interface LoadedObligation {
  obligation: Obligation;
  fundingStatus: FundingStatus;
  attestation: Attestation | null;
  artifacts: VerificationArtifact[];
  wallet: WalletWithBalance | null;
  ledgerEntries: LedgerEntry[];
}

async function fetchObligationData(obligationId: string): Promise<LoadedObligation> {
  const [obligation, fundingStatus, attestation, artifacts, wallet] = await Promise.all([
    clearfundAPI.getObligation(obligationId),
    clearfundAPI.getFundingStatus(obligationId),
    clearfundAPI.getAttestation(obligationId).catch(() => null),
    clearfundAPI.listArtifacts(obligationId),
    walletAPI.getMyWallet().catch(() => null),
  ]);

  // Fetch ledger entries for this obligation
  let ledgerEntries: LedgerEntry[] = [];
  // Family-file expenses have no case_id; their ledger is keyed by the family file.
  const ledgerScope = obligation.case_id || obligationFamilyId(obligation);
  if (ledgerScope) {
    try {
      const ledgerRes = await clearfundAPI.getLedger(ledgerScope, 1, 100);
      // Filter to only entries for this obligation
      ledgerEntries = ledgerRes.items.filter(entry => entry.obligation_id === obligationId);
    } catch {
      // Ledger might not exist yet, that's ok
    }
  }

  return { obligation, fundingStatus, attestation, artifacts, wallet, ledgerEntries };
}

/** A dialog that asks for a written reason (at least 10 characters) before a destructive action. */
function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  label: string;
  confirmLabel: string;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setReason('');
      setFieldError(null);
    }
    onOpenChange(next);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 10) {
      setFieldError('Write at least 10 characters so the other parent understands why.');
      return;
    }
    setBusy(true);
    try {
      await onConfirm(reason.trim());
      handleOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div>
            <label htmlFor="reason-dialog-text" className="block text-sm font-bold text-foreground mb-2">
              {label}
            </label>
            <textarea
              id="reason-dialog-text"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (fieldError) setFieldError(null);
              }}
              rows={3}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? 'reason-dialog-error' : undefined}
              className="w-full px-4 py-3 border border-border rounded-xl bg-card text-foreground resize-none focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)]/20 focus:border-[var(--portal-primary)]"
            />
            {fieldError && (
              <p id="reason-dialog-error" role="alert" className="mt-2 flex items-center gap-1.5 text-sm text-cg-error">
                <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                {fieldError}
              </p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
              Go back
            </Button>
            <Button type="submit" variant="destructive" disabled={busy}>
              {busy ? 'Saving…' : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ObligationDetailContent() {
  const router = useRouter();
  const params = useParams();
  const { user } = useAuth();
  const [obligation, setObligation] = useState<Obligation | null>(null);
  const [fundingStatus, setFundingStatus] = useState<FundingStatus | null>(null);
  const [attestation, setAttestation] = useState<Attestation | null>(null);
  const [artifacts, setArtifacts] = useState<VerificationArtifact[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [wallet, setWallet] = useState<WalletWithBalance | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [reviewingArtifact, setReviewingArtifact] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [disputeArtifactId, setDisputeArtifactId] = useState<string | null>(null);

  const obligationId = params.id as string;
  const familyFeatures = useFamilyFeatures(obligation ? obligationFamilyId(obligation) : null);
  const approvalOn = familyFeatures.isOn('expense_approval');

  const applyData = useCallback((data: LoadedObligation) => {
    setObligation(data.obligation);
    setFundingStatus(data.fundingStatus);
    setAttestation(data.attestation);
    setArtifacts(data.artifacts);
    setWallet(data.wallet);
    setLedgerEntries(data.ledgerEntries);
    setError(null);
  }, []);

  const loadObligationData = useCallback(async () => {
    try {
      applyData(await fetchObligationData(obligationId));
    } catch (err: unknown) {
      console.error('Error loading obligation:', err);
      setError("We couldn't load this expense. Check your connection and try again.");
    }
  }, [obligationId, applyData]);

  useEffect(() => {
    if (!obligationId) return;
    let alive = true;
    fetchObligationData(obligationId)
      .then((data) => {
        if (alive) applyData(data);
      })
      .catch((err: unknown) => {
        console.error('Error loading obligation:', err);
        if (alive) setError("We couldn't load this expense. Check your connection and try again.");
      })
      .finally(() => {
        if (alive) setIsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [obligationId, applyData]);

  const handlePaymentSuccess = async () => {
    setShowPaymentModal(false);
    // Add small delay to account for database replication lag
    await new Promise(resolve => setTimeout(resolve, 1000));
    await loadObligationData();
  };

  const handleComplete = async () => {
    try {
      await clearfundAPI.completeObligation(obligationId);
      await loadObligationData();
    } catch {
      setError("We couldn't mark this expense complete. Try again in a moment.");
    }
  };

  const handleCancel = async (reason: string) => {
    try {
      await clearfundAPI.cancelObligation(obligationId, reason);
      await loadObligationData();
    } catch {
      setError("We couldn't cancel this expense. Try again in a moment.");
    }
  };

  const handleAcknowledge = async (artifactId: string) => {
    setReviewingArtifact(artifactId);
    try {
      await clearfundAPI.reviewReceipt(artifactId, { review_status: 'acknowledged' });
      await loadObligationData();
    } catch {
      setError("We couldn't save your review of this receipt. Try again in a moment.");
    } finally {
      setReviewingArtifact(null);
    }
  };

  const handleDispute = async (notes: string) => {
    if (!disputeArtifactId) return;
    setReviewingArtifact(disputeArtifactId);
    try {
      await clearfundAPI.reviewReceipt(disputeArtifactId, {
        review_status: 'disputed',
        review_notes: notes,
      });
      await loadObligationData();
    } catch {
      setError("We couldn't save your question about this receipt. Try again in a moment.");
    } finally {
      setReviewingArtifact(null);
    }
  };

  if (!user) {
    router.push('/login');
    return null;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center" role="status">
        <div className="text-center">
          <div aria-hidden="true" className="w-12 h-12 border-2 border-cg-sage border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="mt-4 text-muted-foreground">Loading expense…</p>
        </div>
      </div>
    );
  }

  if (!obligation) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <div className="max-w-4xl mx-auto p-4 sm:p-8">
          <div className="bg-card rounded-2xl border border-border p-8 text-center">
            <div aria-hidden="true" className="w-20 h-20 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
              <DollarSign className="h-10 w-10 text-muted-foreground" />
            </div>
            <h2 className="text-2xl font-bold text-foreground mb-2">We couldn&apos;t find this expense</h2>
            <p className="text-muted-foreground mb-6">
              {error ?? "It may have been removed, or you don't have access to it."} Go back to ClearFund to see your expenses.
            </p>
            <Link href="/payments" className={buttonVariants()}>
              Back to ClearFund
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Pay buttons stay hidden until the other parent approves (expense_approval).
  const needsFunding = canPay(obligation);
  const needsVerification = ['funded', 'pending_verification'].includes(obligation.status) && obligation.verification_required;
  const canComplete = obligation.status === 'verified' || (obligation.status === 'funded' && !obligation.verification_required);
  const canCancel = ['open', 'partially_funded'].includes(obligation.status);

  // Name each side from the reader's point of view.
  const petitionerId = fundingStatus?.petitioner_funding?.parent_id;
  const respondentId = fundingStatus?.respondent_funding?.parent_id;
  const sideName = (parentId: string | undefined, fallback: string) =>
    parentId && parentId === user.id ? 'You' : parentId ? 'The other parent' : fallback;
  const petitionerName = sideName(petitionerId, 'Parent A');
  const respondentName = sideName(respondentId, 'Parent B');

  // Determine user's share based on their funding record
  const getUserShare = (): number => {
    if (!fundingStatus || !user) return 0;

    // Check if user is petitioner or respondent based on funding records
    if (fundingStatus.petitioner_funding?.parent_id === user.id) {
      const required = parseFloat(fundingStatus.petitioner_funding.amount_required || obligation.petitioner_share);
      const funded = parseFloat(fundingStatus.petitioner_funding.amount_funded || '0');
      return Math.max(0, required - funded);
    }
    if (fundingStatus.respondent_funding?.parent_id === user.id) {
      const required = parseFloat(fundingStatus.respondent_funding.amount_required || obligation.respondent_share);
      const funded = parseFloat(fundingStatus.respondent_funding.amount_funded || '0');
      return Math.max(0, required - funded);
    }

    // Fallback: use petitioner share (most likely requestor)
    return parseFloat(obligation.petitioner_share);
  };

  const userShare = getUserShare();

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <Navigation />

      {/* Header */}
      <header className="bg-card border-b border-border">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <Link
            href="/payments"
            className="inline-flex min-h-11 items-center text-muted-foreground hover:text-foreground mb-2 transition-smooth"
          >
            <ArrowLeft className="h-4 w-4 mr-1" aria-hidden="true" />
            Back to ClearFund
          </Link>

          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl font-bold text-foreground">{obligation.title}</h1>
                <span className={`px-3 py-1 rounded-full text-sm font-medium ${statusColors[obligation.status]}`}>
                  {statusLabels[obligation.status] ?? capitalizeFirst(obligation.status)}
                </span>
              </div>
              <p className="text-muted-foreground mt-2">
                {capitalizeFirst(obligation.purpose_category)} &bull; {obligation.petitioner_percentage}/{100 - obligation.petitioner_percentage} split
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-3xl font-bold font-mono tabular-nums text-foreground">
                {formatCurrency(obligation.total_amount)}
              </p>
              {obligation.is_overdue && (
                <span className="inline-flex items-center gap-1 text-cg-error text-sm mt-1">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                  Overdue
                </span>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {error && (
          <div role="alert" className="flex items-center gap-3 p-4 bg-cg-error-subtle border border-cg-error/20 rounded-xl">
            <AlertTriangle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-cg-error-dark">{error}</p>
          </div>
        )}

        {/* Expense approval (flag): approve / decline, or waiting for the other parent */}
        {approvalOn && (
          <ExpenseApprovalPanel
            obligation={obligation}
            userId={user.id}
            petitionerId={fundingStatus?.petitioner_funding?.parent_id}
            onResponded={(updated) => {
              // The API's status union is wider than the shared Obligation type.
              setObligation(updated as unknown as Obligation);
            }}
          />
        )}

        {/* Funding Status */}
        <section className="bg-card rounded-2xl border border-border p-4 sm:p-6">
          <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
            <DollarSign className="h-5 w-5 text-cg-sage" aria-hidden="true" />
            Who pays what
          </h2>

          <FundingProgress
            funded={parseFloat(obligation.amount_funded)}
            total={parseFloat(obligation.total_amount)}
            size="lg"
            className="mb-4"
          />

          {fundingStatus && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
              <div className="p-4 bg-muted/30 rounded-xl">
                <p className="text-sm text-muted-foreground">{petitionerName === 'You' ? 'Your share' : `${petitionerName}'s share`}</p>
                <p className="text-lg font-semibold font-mono text-foreground">{formatCurrency(obligation.petitioner_share)}</p>
                {fundingStatus.petitioner_funding && (
                  <p className={`text-sm ${fundingStatus.petitioner_funding.is_fully_funded ? 'text-cg-sage-dark' : 'text-cg-amber'}`}>
                    {fundingStatus.petitioner_funding.is_fully_funded
                      ? 'Paid in full'
                      : `${formatCurrency(fundingStatus.petitioner_funding.amount_funded)} paid`}
                  </p>
                )}
              </div>
              <div className="p-4 bg-muted/30 rounded-xl">
                <p className="text-sm text-muted-foreground">{respondentName === 'You' ? 'Your share' : `${respondentName}'s share`}</p>
                <p className="text-lg font-semibold font-mono text-foreground">{formatCurrency(obligation.respondent_share)}</p>
                {fundingStatus.respondent_funding && (
                  <p className={`text-sm ${fundingStatus.respondent_funding.is_fully_funded ? 'text-cg-sage-dark' : 'text-cg-amber'}`}>
                    {fundingStatus.respondent_funding.is_fully_funded
                      ? 'Paid in full'
                      : `${formatCurrency(fundingStatus.respondent_funding.amount_funded)} paid`}
                  </p>
                )}
              </div>
            </div>
          )}

          {needsFunding && (
            <div className="mt-4">
              <Button onClick={() => setShowPaymentModal(true)}>
                <DollarSign className="h-4 w-4" aria-hidden="true" />
                Pay my share
              </Button>
            </div>
          )}
        </section>

        {/* Transaction Ledger */}
        <section className="bg-card rounded-2xl border border-border p-4 sm:p-6">
          <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
            <Receipt className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Transactions
          </h2>

          {ledgerEntries.length > 0 ? (
            <ul className="space-y-3">
              {ledgerEntries.map(entry => {
                const incoming = entry.entry_type === 'funding' || entry.entry_type === 'payment';
                const counted = countsAsPaid(entry);
                return (
                  <li
                    key={entry.id}
                    className="flex items-center gap-3 p-3 bg-muted/30 rounded-xl border border-border/50"
                  >
                    <div aria-hidden="true" className="p-2 rounded-full bg-cg-sage-subtle">
                      {incoming ? (
                        <ArrowDownLeft className="h-4 w-4 text-cg-sage-dark" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4 text-cg-sage" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-foreground">{entry.description}</p>
                      <p className="text-sm text-muted-foreground">
                        {new Date(entry.effective_date).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit'
                        })}
                      </p>
                      <ReportedPaymentStatus entry={entry} currentUserId={user.id} onChanged={loadObligationData} />
                    </div>
                    <div className="text-right">
                      <p className={`font-semibold font-mono ${!counted ? 'text-muted-foreground line-through' : incoming ? 'text-cg-sage-dark' : 'text-foreground'}`}>
                        {incoming ? '+' : ''}
                        {formatCurrency(entry.amount)}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Balance: {formatCurrency(entry.running_balance)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="text-center py-8">
              <div aria-hidden="true" className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
                <Receipt className="h-8 w-8 text-muted-foreground" />
              </div>
              <p className="text-foreground font-medium">No transactions yet</p>
              <p className="text-sm text-muted-foreground mt-1">When you or the other parent pay a share, it shows up here.</p>
            </div>
          )}

          {/* Funding History from FundingStatus */}
          {fundingStatus && (fundingStatus.petitioner_funding?.funded_at || fundingStatus.respondent_funding?.funded_at) && ledgerEntries.length === 0 && (
            <div className="mt-4 pt-4 border-t border-border">
              <h3 className="text-sm font-medium text-foreground mb-3">Payment activity</h3>
              <div className="space-y-2">
                {fundingStatus.petitioner_funding?.funded_at && parseFloat(fundingStatus.petitioner_funding.amount_funded) > 0 && (
                  <div className="flex items-center justify-between p-3 bg-cg-sage-subtle rounded-xl">
                    <div className="flex items-center gap-2">
                      <User className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
                      <span className="text-sm text-foreground">{petitionerName} paid</span>
                    </div>
                    <div className="text-right">
                      <span className="font-medium font-mono text-cg-sage-dark">
                        +{formatCurrency(fundingStatus.petitioner_funding.amount_funded)}
                      </span>
                      <p className="text-sm text-muted-foreground">
                        {formatDate(fundingStatus.petitioner_funding.funded_at)}
                      </p>
                    </div>
                  </div>
                )}
                {fundingStatus.respondent_funding?.funded_at && parseFloat(fundingStatus.respondent_funding.amount_funded) > 0 && (
                  <div className="flex items-center justify-between p-3 bg-cg-sage-subtle rounded-xl">
                    <div className="flex items-center gap-2">
                      <User className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
                      <span className="text-sm text-foreground">{respondentName} paid</span>
                    </div>
                    <div className="text-right">
                      <span className="font-medium font-mono text-cg-sage-dark">
                        +{formatCurrency(fundingStatus.respondent_funding.amount_funded)}
                      </span>
                      <p className="text-sm text-muted-foreground">
                        {formatDate(fundingStatus.respondent_funding.funded_at)}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Details */}
        <section className="bg-card rounded-2xl border border-border p-4 sm:p-6">
          <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
            <FileText className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Details
          </h2>

          <dl className="space-y-4">
            {obligation.description && (
              <div>
                <dt className="text-sm text-muted-foreground">Description</dt>
                <dd className="text-foreground">{obligation.description}</dd>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <dt className="text-sm text-muted-foreground">Due date</dt>
                <dd className="text-foreground flex items-center gap-1">
                  <Calendar className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  {formatDate(obligation.due_date)}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Created</dt>
                <dd className="text-foreground">{formatDate(obligation.created_at)}</dd>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <dt className="text-sm text-muted-foreground">Source</dt>
                <dd className="text-foreground">{capitalizeFirst(obligation.source_type)}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Requirements</dt>
                <dd className="text-foreground">
                  {obligation.verification_required ? 'Verification required' : 'No verification needed'}
                  {obligation.receipt_required && ' • Receipt required'}
                </dd>
              </div>
            </div>

            {obligation.notes && (
              <div>
                <dt className="text-sm text-muted-foreground">Notes</dt>
                <dd className="text-foreground">{obligation.notes}</dd>
              </div>
            )}
          </dl>
        </section>

        {/* Attestation */}
        {attestation && (
          <section className="bg-card rounded-2xl border border-border p-4 sm:p-6">
            <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
              <Shield className="h-5 w-5 text-cg-slate" aria-hidden="true" />
              Sworn statement
            </h2>

            <div className="bg-cg-slate-subtle rounded-xl p-4">
              <p className="text-foreground">{attestation.attestation_text}</p>
              <p className="text-sm text-cg-slate-dark mt-2">
                Signed on {formatDate(attestation.attested_at)}
              </p>
            </div>
          </section>
        )}

        {/* Verification Artifacts / Receipts */}
        {artifacts.length > 0 && (
          <section className="bg-card rounded-2xl border border-border p-4 sm:p-6">
            <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-cg-sage" aria-hidden="true" />
              Receipts and proof of payment
            </h2>

            <ul className="space-y-3">
              {artifacts.map(artifact => {
                const isUploader = artifact.verified_by === user?.id;
                const canReview = !isUploader && (!artifact.review_status || artifact.review_status === 'pending');
                const reviewStatusBadge = artifact.review_status === 'acknowledged'
                  ? { label: 'Acknowledged', bg: 'bg-cg-sage-subtle text-cg-sage-dark' }
                  : artifact.review_status === 'disputed'
                  ? { label: 'Questioned', bg: 'bg-muted text-foreground' }
                  : { label: 'Waiting for review', bg: 'bg-cg-amber-subtle text-cg-amber-dark' };

                return (
                  <li key={artifact.id} className="p-4 bg-muted/30 rounded-xl border border-border">
                    <div className="flex items-start gap-3">
                      <div aria-hidden="true" className="p-2 bg-card rounded-lg border border-border">
                        {artifact.artifact_type === 'receipt' ? (
                          <Upload className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <FileText className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-medium text-foreground">{capitalizeFirst(artifact.artifact_type)}</h3>
                          <span className={`inline-flex items-center px-2 py-0.5 text-sm font-bold rounded-lg ${reviewStatusBadge.bg}`}>
                            {reviewStatusBadge.label}
                          </span>
                        </div>
                        {artifact.vendor_name && (
                          <p className="text-sm text-muted-foreground">{artifact.vendor_name}</p>
                        )}
                        <p className="text-sm text-muted-foreground">
                          {formatCurrency(artifact.amount_verified)} verified on {formatDate(artifact.verified_at)}
                        </p>
                        {artifact.review_notes && (
                          <p className="text-sm text-muted-foreground mt-1 italic">
                            Review note: {artifact.review_notes}
                          </p>
                        )}
                      </div>
                      {artifact.receipt_url && (
                        <a
                          href={getImageUrl(artifact.receipt_url) || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={buttonVariants({ variant: 'outline', size: 'sm', className: 'flex-shrink-0 min-h-11' })}
                        >
                          View receipt
                          <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      )}
                    </div>

                    {/* The other parent reviews the receipt */}
                    {canReview && (
                      <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-border">
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-11"
                          disabled={reviewingArtifact === artifact.id}
                          onClick={() => handleAcknowledge(artifact.id)}
                        >
                          <CheckCircle className="h-4 w-4" aria-hidden="true" />
                          Accept receipt
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="min-h-11"
                          disabled={reviewingArtifact === artifact.id}
                          onClick={() => setDisputeArtifactId(artifact.id)}
                        >
                          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                          Question receipt
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Actions */}
        <div className="flex flex-wrap gap-3">
          {needsVerification && (
            <Link href={`/payments/${obligationId}/verify`} className={buttonVariants()}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              Upload receipt
            </Link>
          )}
          {canComplete && (
            <Button onClick={handleComplete}>
              <CheckCircle className="h-4 w-4" aria-hidden="true" />
              Mark expense complete
            </Button>
          )}
          {canCancel && (
            <Button variant="outline" onClick={() => setCancelOpen(true)} className="text-cg-error border-cg-error/30 hover:bg-cg-error-subtle">
              Cancel this expense
            </Button>
          )}
        </div>
      </main>

      <ReasonDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this expense?"
        description="The other parent will see that you cancelled it and why. This can't be undone."
        label="Why are you cancelling?"
        confirmLabel="Cancel this expense"
        onConfirm={handleCancel}
      />

      <ReasonDialog
        open={disputeArtifactId !== null}
        onOpenChange={(open) => {
          if (!open) setDisputeArtifactId(null);
        }}
        title="Question this receipt"
        description="Say what doesn't look right. The other parent will see your note."
        label="What's the problem with this receipt?"
        confirmLabel="Send question"
        onConfirm={handleDispute}
      />

      {/* Payment Modal */}
      {showPaymentModal && (
        <PayObligationModal
          obligation={obligation}
          wallet={wallet}
          userShare={userShare}
          onSuccess={handlePaymentSuccess}
          onClose={() => setShowPaymentModal(false)}
        />
      )}
    </div>
  );
}

export default function ObligationDetailPage() {
  return (
    <ProtectedRoute>
      <ObligationDetailContent />
    </ProtectedRoute>
  );
}
