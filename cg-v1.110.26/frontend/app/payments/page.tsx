'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { familyFilesAPI, agreementsAPI, clearfundAPI, walletAPI, FamilyFile, Agreement, Obligation, BalanceSummary, ObligationMetrics, WalletWithBalance, CategorySpendingSummary } from '@/lib/api';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import ObligationCard from '@/components/clearfund/obligation-card';
import { AgreementTermsCard } from '@/components/clearfund/agreement-terms-card';
import { PayObligationModal } from '@/components/wallet';
import { ExpenseApprovalPanel } from '@/components/clearfund/expense-approval-panel';
import { Button, buttonVariants } from '@/components/ui/button';
import { useFamilyFeatures } from '@/hooks/use-family-features';
import { isAwaitingApproval } from '@/lib/expense-approval-api';
import {
  Wallet,
  Plus,
  Clock,
  CheckCircle,
  AlertTriangle,
  FileText,
  Users,
  TrendingUp,
  TrendingDown,
  Receipt,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  BarChart3,
  AlertCircle,
  CreditCard,
  DollarSign,
} from 'lucide-react';

type TabType = 'pending' | 'active' | 'completed' | 'ledger';

interface FamilyFileWithAgreements {
  familyFile: FamilyFile;
  agreements: Agreement[];
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : '';
}

function formatDollars(amount: number): string {
  return Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * ClearFund - shared expenses between parents.
 *
 * Flat cards, monospace amounts, and counts that match the tabs below them.
 */

// Amount in dollars. Zero is neutral and never shows a minus sign.
function Currency({
  amount,
  size = 'default',
  positive,
}: {
  amount: number;
  size?: 'sm' | 'default' | 'lg' | 'xl';
  positive?: boolean;
}) {
  const sizeClasses = {
    sm: 'text-sm',
    default: 'text-base',
    lg: 'text-2xl',
    xl: 'text-4xl',
  };

  const isZero = Math.abs(amount) < 0.005;
  const isPositive = positive !== undefined ? positive : amount >= 0;
  const colour = isZero ? 'text-foreground' : isPositive ? 'text-cg-sage-dark' : 'text-cg-error';

  return (
    <span className={`font-mono tabular-nums font-semibold ${sizeClasses[size]} ${colour}`}>
      {isZero || isPositive ? '' : '-'}${formatDollars(amount)}
    </span>
  );
}

// Net balance card
function NetBalanceCard({
  balance,
  userId,
  isLoading,
}: {
  balance: BalanceSummary | null;
  userId: string;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="bg-card rounded-2xl border border-border p-6 sm:p-8">
        <div className="animate-pulse">
          <div className="h-4 w-24 bg-muted rounded mb-4" />
          <div className="h-12 w-48 bg-muted rounded" />
        </div>
      </div>
    );
  }

  // Determine if user is petitioner (parent_a) or respondent (parent_b)
  const isPetitioner = balance?.petitioner_id === userId;

  // Calculate user-specific balances
  const totalOwedToUser = isPetitioner
    ? parseFloat(balance?.respondent_owes_petitioner || '0')
    : parseFloat(balance?.petitioner_owes_respondent || '0');

  const totalUserOwes = isPetitioner
    ? parseFloat(balance?.petitioner_owes_respondent || '0')
    : parseFloat(balance?.respondent_owes_petitioner || '0');

  // Net balance from the user's side, rounded to cents so float noise never reads as "-$0.00"
  const netBalance = Math.round((totalOwedToUser - totalUserOwes) * 100) / 100;
  const isOwed = netBalance > 0;
  const userOwes = netBalance < 0;

  // This month and overdue from backend
  const thisMonth = parseFloat(balance?.total_this_month || '0');
  const overdue = parseFloat(balance?.total_overdue || '0');

  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      <div className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm text-muted-foreground mb-2 font-semibold">Net balance</p>
            <div className="flex flex-wrap items-baseline gap-3">
              <Currency amount={Math.abs(netBalance)} size="xl" positive={!userOwes} />
              <span className={`text-sm font-bold px-3 py-1 rounded-full ${
                isOwed
                  ? 'bg-cg-sage-subtle text-cg-sage-dark'
                  : userOwes
                  ? 'bg-cg-error-subtle text-cg-error-dark'
                  : 'bg-muted text-muted-foreground'
              }`}>
                {isOwed ? 'Owed to you' : userOwes ? 'You owe' : 'Balanced'}
              </span>
            </div>
          </div>
          <div aria-hidden="true" className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
            isOwed ? 'bg-cg-sage-subtle' : userOwes ? 'bg-cg-error-subtle' : 'bg-muted'
          }`}>
            {isOwed ? (
              <TrendingUp className="h-7 w-7 text-cg-sage-dark" />
            ) : userOwes ? (
              <TrendingDown className="h-7 w-7 text-cg-error" />
            ) : (
              <DollarSign className="h-7 w-7 text-muted-foreground" />
            )}
          </div>
        </div>
      </div>

      {/* Balance Breakdown */}
      <div className="border-t border-border bg-muted/50 p-4 sm:p-5">
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6">
          <div>
            <dt className="text-sm text-muted-foreground mb-1.5 font-semibold">Owed to you</dt>
            <dd className="font-mono text-lg text-cg-sage-dark tabular-nums font-bold">
              ${formatDollars(totalOwedToUser)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground mb-1.5 font-semibold">You owe</dt>
            <dd className={`font-mono text-lg tabular-nums font-bold ${totalUserOwes > 0 ? 'text-cg-error' : 'text-foreground'}`}>
              ${formatDollars(totalUserOwes)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground mb-1.5 font-semibold">This month</dt>
            <dd className="font-mono text-lg text-foreground tabular-nums font-bold">
              ${formatDollars(thisMonth)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground mb-1.5 font-semibold">Overdue</dt>
            <dd className={`font-mono text-lg tabular-nums font-bold ${overdue > 0 ? 'text-cg-error' : 'text-foreground'}`}>
              ${formatDollars(overdue)}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

// The tabs below and the counters above use the same status groups, so the numbers always match the lists.
const PENDING_STATUSES: string[] = ['pending_approval', 'open', 'partially_funded'];
const ACTIVE_STATUSES: string[] = ['funded', 'pending_verification', 'verified'];
const COMPLETED_STATUSES: string[] = ['completed', 'cancelled', 'expired', 'declined'];

interface ExpenseCounts {
  pending: number;
  active: number;
  completed: number;
  overdue: number;
}

function countExpenses(obligations: Obligation[], metrics: ObligationMetrics | null): ExpenseCounts {
  return {
    pending: obligations.filter(o => PENDING_STATUSES.includes(o.status)).length,
    active: obligations.filter(o => ACTIVE_STATUSES.includes(o.status)).length,
    completed: obligations.filter(o => COMPLETED_STATUSES.includes(o.status)).length,
    // Overdue is date-based, so it comes from the backend metrics
    overdue: metrics?.total_overdue ?? obligations.filter(o => o.is_overdue).length,
  };
}

// Metrics row
function MetricsRow({
  counts,
  isLoading,
}: {
  counts: ExpenseCounts;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-card rounded-2xl border border-border p-4 animate-pulse">
            <div className="h-4 w-16 bg-muted rounded mb-2" />
            <div className="h-7 w-12 bg-muted rounded" />
          </div>
        ))}
      </div>
    );
  }

  const stats = [
    { label: 'Pending', value: counts.pending, icon: Clock, bg: 'bg-cg-amber-subtle', text: 'text-cg-amber' },
    { label: 'Active', value: counts.active, icon: ArrowUpRight, bg: 'bg-cg-sage-subtle', text: 'text-cg-sage' },
    { label: 'Completed', value: counts.completed, icon: CheckCircle, bg: 'bg-cg-sage-subtle', text: 'text-cg-sage-dark' },
    { label: 'Overdue', value: counts.overdue, icon: AlertTriangle, bg: 'bg-cg-error-subtle', text: 'text-cg-error', isOverdue: true },
  ];

  return (
    <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {stats.map((stat) => {
        const hasOverdue = stat.isOverdue && stat.value > 0;
        return (
          <div
            key={stat.label}
            className={`bg-card rounded-2xl border p-4 ${hasOverdue ? 'border-cg-error' : 'border-border'}`}
          >
            <div className="flex items-center justify-between">
              <div>
                <dt className="text-sm text-muted-foreground mb-1.5 font-semibold">{stat.label}</dt>
                <dd className={`text-2xl font-bold ${stat.text}`}>{stat.value}</dd>
              </div>
              <div aria-hidden="true" className={`w-12 h-12 rounded-2xl flex items-center justify-center ${stat.bg}`}>
                <stat.icon className={`h-5 w-5 ${stat.text}`} />
              </div>
            </div>
          </div>
        );
      })}
    </dl>
  );
}

interface ClearFundData {
  obligations: Obligation[];
  balance: BalanceSummary | null;
  metrics: ObligationMetrics | null;
  spending: CategorySpendingSummary | null;
}

async function fetchFamilyFilesWithAgreements(): Promise<FamilyFileWithAgreements[]> {
  const familyFilesResponse = await familyFilesAPI.list();
  const familyFiles = familyFilesResponse.items || [];
  const filesWithAgreements: FamilyFileWithAgreements[] = [];
  for (const ff of familyFiles) {
    try {
      const agreementsResponse = await agreementsAPI.listForFamilyFile(ff.id);
      filesWithAgreements.push({ familyFile: ff, agreements: agreementsResponse.items || [] });
    } catch (err) {
      console.error(`Failed to load agreements for family file ${ff.id}:`, err);
      filesWithAgreements.push({ familyFile: ff, agreements: [] });
    }
  }
  return filesWithAgreements;
}

// Each part fails on its own, so one slow endpoint doesn't blank the page.
async function fetchClearFundData(familyFileId: string): Promise<ClearFundData> {
  const obligations = await clearfundAPI
    .listObligations(familyFileId)
    .then((res) => res.items)
    .catch((err: unknown) => {
      console.error('Failed to load obligations:', err);
      return [] as Obligation[];
    });
  const balance = await clearfundAPI.getBalance(familyFileId).catch((err: unknown) => {
    console.error('Failed to load balance:', err);
    return null;
  });
  const metrics = await clearfundAPI.getMetrics(familyFileId).catch((err: unknown) => {
    console.error('Failed to load metrics:', err);
    return null;
  });
  const spending = await clearfundAPI.getCategorySpending(familyFileId).catch((err: unknown) => {
    console.error('Failed to load category spending:', err);
    return null;
  });
  return { obligations, balance, metrics, spending };
}

const TABS: { id: TabType; label: string; icon: typeof Clock }[] = [
  { id: 'pending', label: 'Pending', icon: Clock },
  { id: 'active', label: 'Active', icon: ArrowUpRight },
  { id: 'completed', label: 'Completed', icon: CheckCircle },
  { id: 'ledger', label: 'Ledger', icon: BarChart3 },
];

function PaymentsContent() {
  const router = useRouter();
  const { user } = useAuth();
  const [familyFilesWithAgreements, setFamilyFilesWithAgreements] = useState<FamilyFileWithAgreements[]>([]);
  const [selectedFamilyFile, setSelectedFamilyFile] = useState<FamilyFile | null>(null);
  const [selectedAgreement, setSelectedAgreement] = useState<Agreement | null>(null);
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [balanceSummary, setBalanceSummary] = useState<BalanceSummary | null>(null);
  const [metrics, setMetrics] = useState<ObligationMetrics | null>(null);
  const [categorySpending, setCategorySpending] = useState<CategorySpendingSummary | null>(null);
  const [activeTab, setActiveTab] = useState<TabType>('pending');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Wallet state
  const [wallet, setWallet] = useState<WalletWithBalance | null>(null);
  const [showPayModal, setShowPayModal] = useState(false);
  const [selectedObligation, setSelectedObligation] = useState<Obligation | null>(null);

  // Expense approval (flag): the other parent approves a new expense before anyone pays.
  const familyFeatures = useFamilyFeatures(selectedFamilyFile?.id);
  const approvalOn = familyFeatures.isOn('expense_approval');
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);

  const applyClearFundData = useCallback((data: ClearFundData) => {
    setObligations(data.obligations);
    setBalanceSummary(data.balance);
    setMetrics(data.metrics);
    setCategorySpending(data.spending);
    setIsLoading(false);
  }, []);

  const loadWallet = useCallback(() => {
    walletAPI
      .getMyWallet()
      .then(setWallet)
      .catch(() => {
        // No wallet yet - that's ok
      });
  }, []);

  // Refetch after an action (approval, payment). Data stays on screen while it reloads.
  const loadClearFundData = useCallback(() => {
    if (!selectedFamilyFile) return;
    fetchClearFundData(selectedFamilyFile.id).then(applyClearFundData);
  }, [selectedFamilyFile, applyClearFundData]);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    fetchFamilyFilesWithAgreements()
      .then((filesWithAgreements) => {
        if (!alive) return;
        setFamilyFilesWithAgreements(filesWithAgreements);
        if (filesWithAgreements.length === 0) {
          setIsLoading(false);
          return;
        }
        const firstWithAgreements = filesWithAgreements.find(f => f.agreements.length > 0);
        if (firstWithAgreements) {
          setSelectedFamilyFile(firstWithAgreements.familyFile);
          // Prefer the active agreement, fall back to first
          const activeAgreement = firstWithAgreements.agreements.find(a => a.status === 'active');
          setSelectedAgreement(activeAgreement || firstWithAgreements.agreements[0]);
        } else {
          setSelectedFamilyFile(filesWithAgreements[0].familyFile);
        }
        // isLoading stays true until the expenses for this family file arrive.
      })
      .catch((err: unknown) => {
        if (!alive) return;
        const message = errorText(err);
        // If unauthorized, redirect to login
        if (message.includes('401') || message.includes('Unauthorized')) {
          router.push('/login');
          return;
        }
        setError("We couldn't load your family files. Check your connection and try again.");
        setIsLoading(false);
      });
    loadWallet();
    return () => {
      alive = false;
    };
  }, [user, router, loadWallet]);

  const selectedFamilyFileId = selectedFamilyFile?.id;
  const selectedAgreementId = selectedAgreement?.id;
  useEffect(() => {
    if (!selectedFamilyFileId) return;
    let alive = true;
    fetchClearFundData(selectedFamilyFileId).then((data) => {
      if (alive) applyClearFundData(data);
    });
    return () => {
      alive = false;
    };
  }, [selectedFamilyFileId, selectedAgreementId, applyClearFundData]);

  const handleFamilyFileChange = (familyFileId: string) => {
    const item = familyFilesWithAgreements.find(f => f.familyFile.id === familyFileId);
    if (item) {
      setIsLoading(true);
      setError(null);
      setSelectedFamilyFile(item.familyFile);
      if (item.agreements.length > 0) {
        // Prefer the active agreement, fall back to first
        const activeAgreement = item.agreements.find(a => a.status === 'active');
        setSelectedAgreement(activeAgreement || item.agreements[0]);
      } else {
        setSelectedAgreement(null);
      }
    }
  };

  const getFilteredObligations = (): Obligation[] => {
    switch (activeTab) {
      case 'pending':
        return obligations.filter(o => PENDING_STATUSES.includes(o.status));
      case 'active':
        return obligations.filter(o => ACTIVE_STATUSES.includes(o.status));
      case 'completed':
        return obligations.filter(o => COMPLETED_STATUSES.includes(o.status));
      default:
        return obligations;
    }
  };

  const handleObligationClick = (obligation: Obligation) => {
    router.push(`/payments/${obligation.id}`);
  };

  if (!user) {
    router.push('/login');
    return null;
  }

  // Loading State
  if (isLoading && !selectedFamilyFile) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <main className="max-w-3xl mx-auto px-4 py-8 pb-32 lg:pb-8">
          <div className="flex items-center justify-center h-[60vh]" role="status">
            <div className="text-center">
              <div aria-hidden="true" className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" />
              <p className="mt-4 text-muted-foreground font-medium">Loading your expenses…</p>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Empty State
  if (!selectedFamilyFile) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <main className="max-w-3xl mx-auto px-4 py-8 pb-32 lg:pb-8">
          <div className="flex items-center justify-center h-[60vh]">
            <div className="text-center max-w-md px-6">
              <div aria-hidden="true" className="w-20 h-20 bg-cg-sage-subtle rounded-3xl flex items-center justify-center mx-auto mb-6">
                <Wallet className="w-10 h-10 text-[var(--portal-primary)]" />
              </div>
              <h2 className="text-2xl font-bold text-foreground mb-3" style={{ fontFamily: 'var(--font-serif)' }}>
                Welcome to ClearFund
              </h2>
              <p className="text-muted-foreground font-medium mb-8 max-w-md mx-auto">
                Shared expenses for your kids show up here once you have a family file. Start by creating one.
              </p>
              <Link href="/family-files" className={buttonVariants({ size: 'lg' })}>
                <Users className="w-5 h-5" aria-hidden="true" />
                Go to family files
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const filteredObligations = getFilteredObligations();
  const counts = countExpenses(obligations, metrics);
  const needsMyApproval = approvalOn
    ? obligations.filter(o => isAwaitingApproval(o) && o.created_by !== user?.id)
    : [];

  const emptyCopy: Record<Exclude<TabType, 'ledger'>, { title: string; body: string }> = {
    pending: {
      title: 'No pending expenses',
      body: 'When you or the other parent add an expense, it shows up here.',
    },
    active: {
      title: 'No active expenses',
      body: 'Expenses that are paid and waiting for a receipt or confirmation show up here.',
    },
    completed: {
      title: 'No completed expenses yet',
      body: 'Expenses that are fully paid and closed show up here.',
    },
  };

  return (
    <div className="min-h-screen bg-background pb-32 lg:pb-8">
      <Navigation />

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        {/* Page Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-3 mb-2">
              <Link
                href="/dashboard"
                className="inline-flex items-center justify-center h-11 w-11 -ml-2 rounded-xl hover:bg-muted transition-colors"
                aria-label="Back to dashboard"
              >
                <ChevronLeft className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              </Link>
              <h1 className="text-2xl sm:text-3xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                ClearFund
              </h1>
            </div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground ml-11 flex-wrap">
              <Users className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              {familyFilesWithAgreements.length > 1 ? (
                <div className="relative">
                  <label htmlFor="clearfund-family-file" className="sr-only">Family file</label>
                  <select
                    id="clearfund-family-file"
                    value={selectedFamilyFile.id}
                    onChange={(e) => handleFamilyFileChange(e.target.value)}
                    className="appearance-none bg-muted/50 border border-border rounded-lg px-2.5 py-2 pr-7 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)]/20 focus:border-[var(--portal-primary)] transition-colors cursor-pointer hover:bg-muted"
                  >
                    {familyFilesWithAgreements.map((item) => (
                      <option key={item.familyFile.id} value={item.familyFile.id}>
                        {item.familyFile.title}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-1.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" aria-hidden="true" />
                </div>
              ) : (
                <span className="font-medium">{selectedFamilyFile.title}</span>
              )}
              {selectedAgreement && (
                <>
                  <span className="text-muted-foreground" aria-hidden="true">•</span>
                  <FileText className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  <span className="font-medium">{selectedAgreement.title}</span>
                </>
              )}
            </div>
          </div>

          {/* Add Expense Button */}
          <Link
            href="/payments/new"
            className={buttonVariants({ className: 'flex-shrink-0' })}
            aria-label="Add an expense"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
            <span className="hidden sm:inline">Add expense</span>
          </Link>
        </div>
        {error && (
          <div role="alert" className="flex items-center gap-3 p-4 bg-destructive/10 border border-destructive/20 rounded-2xl">
            <AlertCircle className="h-5 w-5 text-destructive flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-destructive font-medium">{error}</p>
          </div>
        )}

        {/* Wallet Banner */}
        {!wallet?.onboarding_completed && (
          <div className="bg-card rounded-2xl border border-border p-5 overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div aria-hidden="true" className="w-14 h-14 bg-cg-sage-subtle rounded-2xl flex items-center justify-center flex-shrink-0">
                <CreditCard className="w-6 h-6 text-[var(--portal-primary)]" />
              </div>
              <div className="flex-1">
                <h2 className="font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                  {wallet ? 'Finish setting up your wallet' : 'Set up your payment wallet'}
                </h2>
                <p className="text-sm text-muted-foreground mt-0.5 font-medium">
                  {wallet
                    ? 'Finish connecting your bank account to send and receive ClearFund payments.'
                    : 'Connect your bank account to pay shared expenses and receive payouts.'
                  }
                </p>
              </div>
              <Link href="/wallet" className={buttonVariants({ className: 'whitespace-nowrap' })}>
                <Wallet className="h-4 w-4" aria-hidden="true" />
                {wallet ? 'Continue wallet setup' : 'Set up wallet'}
              </Link>
            </div>
          </div>
        )}

        {/* Wallet Quick Balance (if set up) */}
        {wallet?.onboarding_completed && (
          <div className="flex items-center justify-between p-5 bg-card rounded-2xl border border-border">
            <div className="flex items-center gap-4">
              <div aria-hidden="true" className="w-14 h-14 bg-cg-sage-subtle rounded-2xl flex items-center justify-center">
                <Wallet className="w-6 h-6 text-cg-sage-dark" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground font-semibold">Wallet balance</p>
                <p className="font-mono text-xl font-bold text-foreground">
                  ${formatDollars(parseFloat(wallet.available_balance || wallet.balance?.available || '0'))}
                </p>
              </div>
            </div>
            <Link
              href="/wallet"
              className="min-h-11 text-sm text-[var(--portal-primary)] font-bold hover:underline flex items-center gap-1 transition-colors"
            >
              Manage wallet
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        )}

        {/* Agreement Financial Terms */}
        {selectedFamilyFile && (
          <AgreementTermsCard
            familyFileId={selectedFamilyFile.id}
            agreementId={selectedAgreement?.id}
          />
        )}

        {/* Net Balance Card */}
        <NetBalanceCard
          balance={balanceSummary}
          userId={user?.id || ''}
          isLoading={isLoading}
        />

        {/* Metrics */}
        <MetricsRow counts={counts} isLoading={isLoading} />

        {/* Category Spending Breakdown */}
        {categorySpending && categorySpending.categories.length > 0 && (
          <div className="bg-card rounded-2xl border border-border p-5">
            <h2 className="text-base font-bold text-foreground mb-3 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
              <BarChart3 className="h-4 w-4 text-[var(--portal-primary)]" aria-hidden="true" />
              Spending by category
            </h2>
            <div className="space-y-3">
              {categorySpending.categories.slice(0, 6).map((cat) => {
                const total = parseFloat(cat.total_amount) || 1;
                const grandTotal = parseFloat(categorySpending.total_amount) || 1;
                const percentage = Math.round((total / grandTotal) * 100);
                const petPct = total > 0 ? Math.round((parseFloat(cat.petitioner_amount) / total) * 100) : 50;
                const isPetitioner = balanceSummary?.petitioner_id === user?.id;
                const yourPct = isPetitioner ? petPct : 100 - petPct;
                const label = cat.category.replace(/_/g, ' ');

                return (
                  <div key={cat.category}>
                    <div className="flex items-center justify-between text-sm mb-1">
                      <span className="font-semibold text-foreground">
                        {label.charAt(0).toUpperCase() + label.slice(1)}
                      </span>
                      <span className="font-mono text-sm font-bold text-foreground">
                        ${parseFloat(cat.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        <span className="sr-only">, {percentage}% of all spending</span>
                      </span>
                    </div>
                    <div className="h-2.5 bg-muted rounded-full overflow-hidden flex" aria-hidden="true">
                      <div
                        className="bg-[var(--portal-primary)] transition-all duration-500"
                        style={{ width: `${yourPct}%` }}
                      />
                      <div
                        className="bg-cg-amber transition-all duration-500"
                        style={{ width: `${100 - yourPct}%` }}
                      />
                    </div>
                    <div className="flex justify-between gap-2 text-sm text-muted-foreground mt-1">
                      <span>You {yourPct}%</span>
                      <span>{cat.obligation_count} expense{cat.obligation_count !== 1 ? 's' : ''}</span>
                      <span>The other parent {100 - yourPct}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Overdue Warning */}
        {counts.overdue > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-5 bg-card rounded-2xl border border-destructive/30">
            <div aria-hidden="true" className="w-14 h-14 bg-destructive/10 rounded-2xl flex items-center justify-center flex-shrink-0">
              <AlertTriangle className="h-6 w-6 text-destructive" />
            </div>
            <div className="flex-1">
              <p className="font-bold text-destructive" style={{ fontFamily: 'var(--font-serif)' }}>
                {counts.overdue} {counts.overdue === 1 ? 'expense is' : 'expenses are'} overdue
              </p>
              <p className="text-sm text-foreground font-medium">
                {parseFloat(balanceSummary?.total_overdue || '0') > 0
                  ? `Outstanding: $${formatDollars(parseFloat(balanceSummary?.total_overdue || '0'))}. `
                  : ''}
                Open the pending list to pay or follow up.
              </p>
            </div>
            <Button variant="outline" onClick={() => setActiveTab('pending')} className="flex-shrink-0">
              View pending expenses
            </Button>
          </div>
        )}

        {approvalNotice && (
          <p role="status" className="flex items-center gap-2 rounded-2xl border border-border bg-cg-sage-subtle p-4 font-medium text-foreground">
            <CheckCircle className="h-5 w-5 flex-shrink-0 text-cg-sage" aria-hidden="true" />
            {approvalNotice}
          </p>
        )}

        {/* Expenses waiting for this parent's approval */}
        {needsMyApproval.length > 0 && (
          <section aria-labelledby="needs-approval-heading" className="space-y-3">
            <h2
              id="needs-approval-heading"
              className="text-xl font-semibold text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Waiting for your approval
            </h2>
            <p className="text-sm text-muted-foreground">
              The other parent added {needsMyApproval.length === 1 ? 'this expense' : 'these expenses'}.
              Nobody can pay until you approve.
            </p>
            {needsMyApproval.map((o) => (
              <ExpenseApprovalPanel
                key={o.id}
                obligation={o}
                userId={user?.id}
                petitionerId={selectedFamilyFile.parent_a_id}
                showSummary
                onResponded={(_updated, line) => {
                  setApprovalNotice(line);
                  loadClearFundData();
                }}
              />
            ))}
          </section>
        )}

        {/* Tabs */}
        <div role="tablist" aria-label="Expenses" className="flex items-center gap-2 p-1.5 bg-card rounded-2xl border border-border overflow-x-auto">
          {TABS.map((tab) => {
            const selected = activeTab === tab.id;
            const count = tab.id === 'pending' ? counts.pending : tab.id === 'active' ? counts.active : 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`clearfund-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls="clearfund-tabpanel"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 min-h-11 text-sm font-bold rounded-xl transition-colors whitespace-nowrap flex-shrink-0 ${
                  selected
                    ? 'bg-[var(--portal-primary)] text-white'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                }`}
              >
                <tab.icon className="h-4 w-4" aria-hidden="true" />
                <span>{tab.label}</span>
                {count > 0 && (
                  <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                    selected ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'
                  }`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div
          id="clearfund-tabpanel"
          role="tabpanel"
          aria-labelledby={`clearfund-tab-${activeTab}`}
          className="bg-card rounded-2xl border border-border p-4 sm:p-6"
        >
          {activeTab !== 'ledger' ? (
            <div className="space-y-4">
              {isLoading ? (
                <div className="p-8 text-center" role="status">
                  <div aria-hidden="true" className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" />
                  <p className="mt-4 text-muted-foreground font-medium">Loading expenses…</p>
                </div>
              ) : filteredObligations.length === 0 ? (
                <div className="p-12 text-center">
                  <div aria-hidden="true" className="w-20 h-20 bg-muted rounded-3xl flex items-center justify-center mx-auto mb-4">
                    <Receipt className="w-10 h-10 text-muted-foreground" />
                  </div>
                  <h3 className="font-bold text-foreground mb-2 text-lg" style={{ fontFamily: 'var(--font-serif)' }}>
                    {emptyCopy[activeTab].title}
                  </h3>
                  <p className="text-sm text-muted-foreground mb-6 font-medium">
                    {emptyCopy[activeTab].body}
                  </p>
                  {activeTab === 'pending' && (
                    <Link href="/payments/new" className={buttonVariants({ size: 'lg' })}>
                      <Plus className="h-5 w-5" aria-hidden="true" />
                      Add an expense
                    </Link>
                  )}
                </div>
              ) : (
                filteredObligations.map((obligation) => (
                  <ObligationCard
                    key={obligation.id}
                    obligation={obligation}
                    currentUserId={approvalOn ? user?.id : undefined}
                    onClick={() => handleObligationClick(obligation)}
                  />
                ))
              )}
            </div>
          ) : (
            <div className="p-12 text-center">
              <div aria-hidden="true" className="w-20 h-20 bg-cg-slate-subtle rounded-3xl flex items-center justify-center mx-auto mb-4">
                <BarChart3 className="w-10 h-10 text-cg-slate" />
              </div>
              <h3 className="font-bold text-foreground mb-2 text-lg" style={{ fontFamily: 'var(--font-serif)' }}>
                Transaction ledger
              </h3>
              <p className="text-sm text-muted-foreground mb-6 font-medium">
                See every payment and expense for this family file in one list.
              </p>
              <Link
                href={`/payments/ledger?case_id=${selectedFamilyFile.id}`}
                className={buttonVariants({ variant: 'secondary', size: 'lg' })}
              >
                <FileText className="h-5 w-5" aria-hidden="true" />
                View full ledger
              </Link>
            </div>
          )}
        </div>
      </main>

      {/* Pay Obligation Modal */}
      {showPayModal && selectedObligation && (
        <PayObligationModal
          obligation={selectedObligation}
          wallet={wallet}
          userShare={parseFloat(
            balanceSummary?.petitioner_id === user?.id
              ? selectedObligation.petitioner_share
              : selectedObligation.respondent_share
          )}
          onSuccess={() => {
            setShowPayModal(false);
            setSelectedObligation(null);
            loadClearFundData();
            loadWallet();
          }}
          onClose={() => {
            setShowPayModal(false);
            setSelectedObligation(null);
          }}
        />
      )}
    </div>
  );
}

export default function PaymentsPage() {
  return (
    <ProtectedRoute>
      <PaymentsContent />
    </ProtectedRoute>
  );
}
