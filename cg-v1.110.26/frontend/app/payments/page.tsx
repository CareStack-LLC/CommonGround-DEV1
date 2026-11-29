'use client';

import { useState, useEffect } from 'react';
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
  ArrowDownRight,
  ChevronDown,
  ChevronLeft,
  BarChart3,
  AlertCircle,
  CreditCard,
  ExternalLink,
  DollarSign,
} from 'lucide-react';

type TabType = 'pending' | 'active' | 'completed' | 'ledger';

interface FamilyFileWithAgreements {
  familyFile: FamilyFile;
  agreements: Agreement[];
}

/**
 * ClearFund - Transparent Co-Parenting Finances
 *
 * Design Philosophy: Clean fintech aesthetic
 * - Clear net balance visualization
 * - Monospace numbers for precision
 * - Professional, trustworthy interface
 * - Stress-free financial management
 */

// Format currency with monospace styling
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

  const isPositive = positive !== undefined ? positive : amount >= 0;

  return (
    <span className={`font-mono tabular-nums font-semibold ${sizeClasses[size]} ${isPositive ? 'text-cg-sage-dark' : 'text-cg-error'}`}>
      {isPositive ? '' : '-'}${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
    </span>
  );
}

// Net Balance Card with dashboard-matching design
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
      <div className="bg-card rounded-2xl border-2 border-border shadow-lg p-6 sm:p-8">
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

  // Net balance from user's perspective
  const netBalance = totalOwedToUser - totalUserOwes;
  const isOwed = netBalance > 0;

  // This month and overdue from backend
  const thisMonth = parseFloat(balance?.total_this_month || '0');
  const overdue = parseFloat(balance?.total_overdue || '0');

  return (
    <div className="bg-card rounded-2xl border-2 border-border shadow-lg overflow-hidden">
      <div className="h-2 bg-gradient-to-r from-[var(--portal-primary)] to-cg-slate" />
      <div className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm text-muted-foreground mb-2 font-semibold">Net Balance</p>
            <div className="flex items-baseline gap-3">
              <Currency amount={Math.abs(netBalance)} size="xl" positive={isOwed} />
              <span className={`text-sm font-bold px-3 py-1 rounded-full ${
                isOwed
                  ? 'bg-cg-sage-subtle text-cg-sage-dark'
                  : netBalance < 0
                  ? 'bg-cg-error-subtle text-cg-error-dark'
                  : 'bg-muted text-muted-foreground'
              }`}>
                {netBalance === 0 ? 'Balanced' : isOwed ? 'Owed to You' : 'You Owe'}
              </span>
            </div>
          </div>
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-md ${
            isOwed
              ? 'bg-gradient-to-br from-cg-sage-subtle to-cg-sage-subtle'
              : netBalance < 0
              ? 'bg-gradient-to-br from-cg-error-subtle to-cg-error-subtle'
              : 'bg-gradient-to-br from-muted to-muted/50'
          }`}>
            {isOwed ? (
              <TrendingUp className={`h-7 w-7 text-cg-sage-dark`} />
            ) : netBalance < 0 ? (
              <TrendingDown className={`h-7 w-7 text-cg-error`} />
            ) : (
              <DollarSign className={`h-7 w-7 text-muted-foreground`} />
            )}
          </div>
        </div>
      </div>

      {/* Balance Breakdown */}
      <div className="border-t-2 border-border bg-muted/50 p-4 sm:p-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6">
          <div>
            <p className="text-xs text-muted-foreground mb-1.5 font-semibold">Owed to You</p>
            <p className="font-mono text-lg text-cg-sage-dark tabular-nums font-bold">
              ${totalOwedToUser.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-1.5 font-semibold">You Owe</p>
            <p className="font-mono text-lg text-cg-error tabular-nums font-bold">
              ${totalUserOwes.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-1.5 font-semibold">This Month</p>
            <p className="font-mono text-lg text-foreground tabular-nums font-bold">
              ${thisMonth.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-1.5 font-semibold">Overdue</p>
            <p className={`font-mono text-lg tabular-nums font-bold ${overdue > 0 ? 'text-cg-error' : 'text-foreground'}`}>
              ${overdue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

// Metrics Row with dashboard-matching styling
function MetricsRow({
  metrics,
  isLoading,
}: {
  metrics: ObligationMetrics | null;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-card rounded-2xl border-2 border-border shadow-lg p-4 animate-pulse">
            <div className="h-4 w-16 bg-muted rounded mb-2" />
            <div className="h-7 w-12 bg-muted rounded" />
          </div>
        ))}
      </div>
    );
  }

  const stats = [
    {
      label: 'Pending',
      value: metrics?.total_pending_funding || 0,
      icon: Clock,
      bg: 'bg-cg-amber-subtle',
      text: 'text-cg-amber',
    },
    {
      label: 'Active',
      value: metrics?.total_funded || 0,
      icon: ArrowUpRight,
      bg: 'bg-gradient-to-br from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5',
      text: 'text-[var(--portal-primary)]',
    },
    {
      label: 'Completed',
      value: metrics?.total_completed || 0,
      icon: CheckCircle,
      bg: 'bg-cg-sage-subtle',
      text: 'text-cg-sage-dark',
    },
    {
      label: 'Overdue',
      value: metrics?.total_overdue || 0,
      icon: AlertTriangle,
      bg: 'bg-cg-error-subtle',
      text: 'text-cg-error',
      isOverdue: true,
    },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {stats.map((stat) => {
        const hasOverdue = stat.isOverdue && stat.value > 0;
        return (
          <div
            key={stat.label}
            className={`bg-card rounded-2xl border-2 shadow-lg p-4 hover:shadow-xl hover:scale-[1.01] transition-all duration-300 ${
              hasOverdue ? 'border-[#FCA5A5]' : 'border-border'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground mb-1.5 font-semibold">{stat.label}</p>
                <p className={`text-2xl font-bold ${stat.text}`}>{stat.value}</p>
              </div>
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${stat.bg} shadow-md relative`}>
                <stat.icon className={`h-5 w-5 ${stat.text}`} />
                {hasOverdue && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cg-error-light opacity-75" />
                    <span className="relative inline-flex rounded-full h-4 w-4 bg-cg-error items-center justify-center text-[9px] text-white font-bold">
                      {stat.value}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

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

  useEffect(() => {
    if (user) {
      loadFamilyFilesAndAgreements();
      loadWallet();
    }
  }, [user]);

  const loadWallet = async () => {
    try {
      const walletData = await walletAPI.getMyWallet();
      setWallet(walletData);
    } catch (err) {
      // No wallet yet - that's ok
      // console.log('No wallet found');
    }
  };

  useEffect(() => {
    if (selectedFamilyFile) {
      loadClearFundData();
    }
  }, [selectedFamilyFile, selectedAgreement]);

  const loadFamilyFilesAndAgreements = async () => {
    try {
      setIsLoading(true);
      setError(null);

      const familyFilesResponse = await familyFilesAPI.list();
      const familyFiles = familyFilesResponse.items || [];

      const filesWithAgreements: FamilyFileWithAgreements[] = [];

      for (const ff of familyFiles) {
        try {
          const agreementsResponse = await agreementsAPI.listForFamilyFile(ff.id);
          filesWithAgreements.push({
            familyFile: ff,
            agreements: agreementsResponse.items || [],
          });
        } catch (err) {
          console.error(`Failed to load agreements for family file ${ff.id}:`, err);
          filesWithAgreements.push({
            familyFile: ff,
            agreements: [],
          });
        }
      }

      setFamilyFilesWithAgreements(filesWithAgreements);

      if (filesWithAgreements.length > 0) {
        const firstWithAgreements = filesWithAgreements.find(f => f.agreements.length > 0);
        if (firstWithAgreements) {
          setSelectedFamilyFile(firstWithAgreements.familyFile);
          if (firstWithAgreements.agreements.length > 0) {
            // Prefer the active agreement, fall back to first
            const activeAgreement = firstWithAgreements.agreements.find(a => a.status === 'active');
            setSelectedAgreement(activeAgreement || firstWithAgreements.agreements[0]);
          }
        } else {
          setSelectedFamilyFile(filesWithAgreements[0].familyFile);
        }
      }
    } catch (err: any) {
      // If unauthorized, redirect to login
      if (err.message?.includes('401') || err.message?.includes('Unauthorized')) {
        router.push('/login');
        return;
      }
      setError(err.message || 'Failed to load family files');
    } finally {
      setIsLoading(false);
    }
  };

  const loadClearFundData = async () => {
    if (!selectedFamilyFile) return;

    try {
      setIsLoading(true);
      setError(null);

      try {
        // Load all obligations for the family file
        const obligationsRes = await clearfundAPI.listObligations(
          selectedFamilyFile.id
        );
        setObligations(obligationsRes.items);
      } catch (err: any) {
        console.error('Failed to load obligations:', err);
        setObligations([]);
      }

      try {
        const balanceRes = await clearfundAPI.getBalance(selectedFamilyFile.id);
        setBalanceSummary(balanceRes);
      } catch (err: any) {
        console.error('Failed to load balance:', err);
        setBalanceSummary(null);
      }

      try {
        const metricsRes = await clearfundAPI.getMetrics(selectedFamilyFile.id);
        setMetrics(metricsRes);
      } catch (err: any) {
        console.error('Failed to load metrics:', err);
        setMetrics(null);
      }

      try {
        const spendingRes = await clearfundAPI.getCategorySpending(selectedFamilyFile.id);
        setCategorySpending(spendingRes);
      } catch (err: any) {
        console.error('Failed to load category spending:', err);
        setCategorySpending(null);
      }
    } catch (err: any) {
      console.error('ClearFund data load error:', err);
      setError(err.message || 'Failed to load payment data');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFamilyFileChange = (familyFileId: string) => {
    const item = familyFilesWithAgreements.find(f => f.familyFile.id === familyFileId);
    if (item) {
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

  const handleAgreementChange = (agreementId: string) => {
    if (!agreementId) {
      setSelectedAgreement(null);
      return;
    }
    const currentData = familyFilesWithAgreements.find(f => f.familyFile.id === selectedFamilyFile?.id);
    const agreement = currentData?.agreements.find(a => a.id === agreementId);
    if (agreement) {
      setSelectedAgreement(agreement);
    }
  };

  const getFilteredObligations = (): Obligation[] => {
    switch (activeTab) {
      case 'pending':
        return obligations.filter(o => ['pending_approval', 'open', 'partially_funded'].includes(o.status));
      case 'active':
        return obligations.filter(o => ['funded', 'pending_verification', 'verified'].includes(o.status));
      case 'completed':
        return obligations.filter(o => ['completed', 'cancelled', 'expired', 'declined'].includes(o.status));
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
      <div className="min-h-screen bg-gradient-to-br from-muted via-background to-muted">
        <Navigation />
        <main className="max-w-3xl mx-auto px-4 py-8 pb-32 lg:pb-8">
          <div className="flex items-center justify-center h-[60vh]">
            <div className="text-center">
              <div className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" />
              <p className="mt-4 text-muted-foreground font-medium">Loading ClearFund...</p>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Empty State
  if (!selectedFamilyFile) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-muted via-background to-muted">
        <Navigation />
        <main className="max-w-3xl mx-auto px-4 py-8 pb-32 lg:pb-8">
          <div className="flex items-center justify-center h-[60vh]">
            <div className="text-center max-w-md px-6">
              <div className="w-20 h-20 bg-gradient-to-br from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5 rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-lg">
                <Wallet className="w-10 h-10 text-[var(--portal-primary)]" />
              </div>
              <h2 className="text-2xl font-bold text-foreground mb-3" style={{ fontFamily: 'var(--font-serif)' }}>
                Welcome to ClearFund
              </h2>
              <p className="text-muted-foreground font-medium mb-8 max-w-md mx-auto">
                Track shared expenses transparently and ensure fair splits for co-parenting costs.
              </p>
              <button
                onClick={() => router.push('/family-files')}
                className="bg-gradient-to-r from-[var(--portal-primary)] to-cg-slate text-white px-8 py-4 rounded-2xl font-bold shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 inline-flex items-center gap-3"
              >
                <Users className="w-5 h-5" />
                Go to Family Files
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const filteredObligations = getFilteredObligations();
  const needsMyApproval = approvalOn
    ? obligations.filter(o => isAwaitingApproval(o) && o.created_by !== user?.id)
    : [];

  return (
    <div className="min-h-screen bg-gradient-to-br from-muted via-background to-muted pb-32 lg:pb-8">
      <Navigation />

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        {/* Page Header */}
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <button
                onClick={() => router.push('/dashboard')}
                className="p-2 -ml-2 rounded-xl hover:bg-muted transition-colors"
                aria-label="Go back"
              >
                <ChevronLeft className="h-5 w-5 text-muted-foreground" />
              </button>
              <div className="w-12 h-12 bg-gradient-to-br from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5 rounded-2xl flex items-center justify-center shadow-md">
                <Wallet className="w-6 h-6 text-[var(--portal-primary)]" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                  ClearFund
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground ml-14 flex-wrap">
              <Users className="h-4 w-4 flex-shrink-0" />
              {familyFilesWithAgreements.length > 1 ? (
                <div className="relative">
                  <select
                    value={selectedFamilyFile.id}
                    onChange={(e) => handleFamilyFileChange(e.target.value)}
                    className="appearance-none bg-muted/50 border border-border rounded-lg px-2.5 py-1 pr-7 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)]/20 focus:border-[var(--portal-primary)] transition-all cursor-pointer hover:bg-muted"
                  >
                    {familyFilesWithAgreements.map((item) => (
                      <option key={item.familyFile.id} value={item.familyFile.id}>
                        {item.familyFile.title}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-1.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                </div>
              ) : (
                <span className="font-medium">{selectedFamilyFile.title}</span>
              )}
              {selectedAgreement && (
                <>
                  <span className="text-muted-foreground">•</span>
                  <FileText className="h-4 w-4 flex-shrink-0" />
                  <span className="font-medium">{selectedAgreement.title}</span>
                </>
              )}
            </div>
          </div>

          {/* Add Expense Button */}
          <button
            onClick={() => router.push('/payments/new')}
            className="bg-gradient-to-r from-[var(--portal-primary)] to-cg-slate text-white px-5 py-3 rounded-2xl font-bold shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 flex items-center gap-2"
          >
            <Plus className="h-5 w-5" />
            <span className="hidden sm:inline">Add</span>
          </button>
        </div>
        {error && (
          <div role="alert" className="flex items-center gap-3 p-4 bg-destructive/10 border-2 border-destructive/20 rounded-2xl">
            <AlertCircle className="h-5 w-5 text-destructive flex-shrink-0" />
            <p className="text-sm text-destructive font-medium">{error}</p>
          </div>
        )}

        {/* Wallet Banner */}
        {!wallet?.onboarding_completed && (
          <div className="bg-card rounded-2xl border-2 border-border shadow-lg p-5 overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="w-14 h-14 bg-gradient-to-br from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5 rounded-2xl flex items-center justify-center flex-shrink-0 shadow-md">
                <CreditCard className="w-6 h-6 text-[var(--portal-primary)]" />
              </div>
              <div className="flex-1">
                <h3 className="font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                  {wallet ? 'Complete Wallet Setup' : 'Set Up Payment Wallet'}
                </h3>
                <p className="text-sm text-muted-foreground mt-0.5 font-medium">
                  {wallet
                    ? 'Finish connecting your bank account to send and receive ClearFund payments.'
                    : 'Connect your bank account to pay obligations and receive payouts instantly.'
                  }
                </p>
              </div>
              <button
                onClick={() => router.push('/wallet')}
                className="bg-gradient-to-r from-[var(--portal-primary)] to-cg-slate text-white px-5 py-3 rounded-2xl font-bold shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Wallet className="h-4 w-4" />
                {wallet ? 'Continue Setup' : 'Set Up Wallet'}
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Wallet Quick Balance (if set up) */}
        {wallet?.onboarding_completed && (
          <div className="flex items-center justify-between p-5 bg-card rounded-2xl border-2 border-border shadow-lg">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 bg-gradient-to-br from-cg-sage-subtle to-cg-sage-subtle rounded-2xl flex items-center justify-center shadow-md">
                <Wallet className="w-6 h-6 text-cg-sage-dark" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground font-semibold">Wallet Balance</p>
                <p className="font-mono text-xl font-bold text-foreground">
                  ${parseFloat(wallet.available_balance || wallet.balance?.available || '0').toFixed(2)}
                </p>
              </div>
            </div>
            <button
              onClick={() => router.push('/wallet')}
              className="text-sm text-[var(--portal-primary)] font-bold hover:underline flex items-center gap-1 transition-colors"
            >
              Manage Wallet
              <ArrowUpRight className="h-4 w-4" />
            </button>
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
        <MetricsRow metrics={metrics} isLoading={isLoading} />

        {/* Category Spending Breakdown */}
        {categorySpending && categorySpending.categories.length > 0 && (
          <div className="bg-card rounded-2xl border-2 border-border shadow-lg p-5">
            <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
              <BarChart3 className="h-4 w-4 text-[var(--portal-primary)]" />
              Spending by Category
            </h3>
            <div className="space-y-2.5">
              {categorySpending.categories.slice(0, 6).map((cat) => {
                const total = parseFloat(cat.total_amount) || 1;
                const grandTotal = parseFloat(categorySpending.total_amount) || 1;
                const percentage = Math.round((total / grandTotal) * 100);
                const petPct = total > 0 ? Math.round((parseFloat(cat.petitioner_amount) / total) * 100) : 50;

                return (
                  <div key={cat.category}>
                    <div className="flex items-center justify-between text-sm mb-1">
                      <span className="font-semibold text-foreground capitalize">{cat.category.replace('_', ' ')}</span>
                      <span className="font-mono text-sm font-bold text-foreground">
                        ${parseFloat(cat.total_amount).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                      </span>
                    </div>
                    <div className="h-2.5 bg-muted rounded-full overflow-hidden flex">
                      <div
                        className="bg-[var(--portal-primary)] rounded-l-full transition-all duration-500"
                        style={{ width: `${petPct}%` }}
                      />
                      <div
                        className="bg-cg-amber rounded-r-full transition-all duration-500"
                        style={{ width: `${100 - petPct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs text-muted-foreground mt-0.5">
                      <span>{petPct}% You</span>
                      <span>{cat.obligation_count} expense{cat.obligation_count !== 1 ? 's' : ''}</span>
                      <span>{100 - petPct}% Co-parent</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Overdue Warning */}
        {metrics && metrics.total_overdue > 0 && (
          <div className="flex items-center gap-4 p-5 bg-card rounded-2xl border-2 border-destructive/20 shadow-lg animate-pulse-subtle">
            <div className="w-14 h-14 bg-destructive/10 rounded-2xl flex items-center justify-center shadow-md relative">
              <AlertTriangle className="h-6 w-6 text-destructive" />
              <span className="absolute -top-1 -right-1 w-5 h-5 bg-destructive text-white text-xs font-bold rounded-full flex items-center justify-center">
                {metrics.total_overdue}
              </span>
            </div>
            <div className="flex-1">
              <p className="font-bold text-destructive" style={{ fontFamily: 'var(--font-serif)' }}>
                Action Required: {metrics.total_overdue} Overdue
              </p>
              <p className="text-sm text-destructive/80 font-medium">
                {parseFloat(balanceSummary?.total_overdue || '0') > 0
                  ? `$${parseFloat(balanceSummary?.total_overdue || '0').toFixed(2)} overdue — `
                  : ''}
                address overdue items to maintain compliance.
              </p>
            </div>
            <button
              onClick={() => setActiveTab('pending')}
              className="px-4 py-2 text-sm font-bold text-destructive border-2 border-destructive/30 rounded-xl hover:bg-destructive/10 transition-all duration-200 flex-shrink-0"
            >
              View
            </button>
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
        <div className="flex items-center gap-2 p-1.5 bg-card rounded-2xl border-2 border-border shadow-lg overflow-x-auto">
          <button
            onClick={() => setActiveTab('pending')}
            className={`
              group flex items-center gap-2 px-4 py-3 text-sm font-bold rounded-xl
              transition-all duration-300 whitespace-nowrap flex-shrink-0
              ${activeTab === 'pending'
                ? 'bg-gradient-to-r from-cg-amber to-cg-amber-dark text-white shadow-md'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              }
            `}
          >
            <Clock className={`h-4 w-4 transition-transform duration-200 ${activeTab === 'pending' ? '' : 'group-hover:scale-110'}`} />
            <span style={{ fontFamily: 'var(--font-serif)' }}>Pending</span>
            {metrics && metrics.total_pending_funding > 0 && (
              <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                activeTab === 'pending' ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'
              }`}>
                {metrics.total_pending_funding}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('active')}
            className={`
              group flex items-center gap-2 px-4 py-3 text-sm font-bold rounded-xl
              transition-all duration-300 whitespace-nowrap flex-shrink-0
              ${activeTab === 'active'
                ? 'bg-gradient-to-r from-[var(--portal-primary)] to-cg-slate text-white shadow-md'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              }
            `}
          >
            <ArrowUpRight className={`h-4 w-4 transition-transform duration-200 ${activeTab === 'active' ? '' : 'group-hover:scale-110'}`} />
            <span style={{ fontFamily: 'var(--font-serif)' }}>Active</span>
            {metrics && metrics.total_funded > 0 && (
              <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                activeTab === 'active' ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'
              }`}>
                {metrics.total_funded}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('completed')}
            className={`
              group flex items-center gap-2 px-4 py-3 text-sm font-bold rounded-xl
              transition-all duration-300 whitespace-nowrap flex-shrink-0
              ${activeTab === 'completed'
                ? 'bg-gradient-to-r from-cg-sage to-cg-sage-dark text-white shadow-md'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              }
            `}
          >
            <CheckCircle className={`h-4 w-4 transition-transform duration-200 ${activeTab === 'completed' ? '' : 'group-hover:scale-110'}`} />
            <span style={{ fontFamily: 'var(--font-serif)' }}>Completed</span>
          </button>
          <button
            onClick={() => setActiveTab('ledger')}
            className={`
              group flex items-center gap-2 px-4 py-3 text-sm font-bold rounded-xl
              transition-all duration-300 whitespace-nowrap flex-shrink-0
              ${activeTab === 'ledger'
                ? 'bg-gradient-to-r from-cg-slate to-cg-slate text-white shadow-md'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              }
            `}
          >
            <BarChart3 className={`h-4 w-4 transition-transform duration-200 ${activeTab === 'ledger' ? '' : 'group-hover:scale-110'}`} />
            <span style={{ fontFamily: 'var(--font-serif)' }}>Ledger</span>
          </button>
        </div>

        {/* Content */}
        <div className="bg-card rounded-2xl border-2 border-border shadow-lg p-4 sm:p-6">
          {activeTab !== 'ledger' ? (
            <div className="space-y-4">
              {isLoading ? (
                <div className="p-8 text-center">
                  <div className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" />
                  <p className="mt-4 text-muted-foreground font-medium">Loading obligations...</p>
                </div>
              ) : filteredObligations.length === 0 ? (
                <div className="p-12 text-center">
                  <div className="w-20 h-20 bg-gradient-to-br from-muted to-muted/50 rounded-3xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <Receipt className="w-10 h-10 text-muted-foreground" />
                  </div>
                  <h3 className="font-bold text-foreground mb-2 text-lg" style={{ fontFamily: 'var(--font-serif)' }}>
                    No {activeTab} expenses
                  </h3>
                  <p className="text-sm text-muted-foreground mb-6 font-medium">
                    {activeTab === 'pending'
                      ? 'Create a new expense to get started.'
                      : activeTab === 'active'
                      ? 'No obligations are currently being processed.'
                      : 'No completed obligations yet.'}
                  </p>
                  {activeTab === 'pending' && (
                    <button
                      onClick={() => router.push('/payments/new')}
                      className="bg-gradient-to-r from-[var(--portal-primary)] to-cg-slate text-white px-8 py-4 rounded-2xl font-bold shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 inline-flex items-center gap-3"
                    >
                      <Plus className="h-5 w-5" />
                      Add Expense
                    </button>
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
              <div className="w-20 h-20 bg-gradient-to-br from-cg-slate-subtle to-cg-slate-subtle rounded-3xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                <BarChart3 className="w-10 h-10 text-cg-slate" />
              </div>
              <h3 className="font-bold text-foreground mb-2 text-lg" style={{ fontFamily: 'var(--font-serif)' }}>
                Transaction Ledger
              </h3>
              <p className="text-sm text-muted-foreground mb-6 font-medium">
                View the complete financial history for this family file.
              </p>
              <button
                onClick={() => router.push(`/payments/ledger?case_id=${selectedFamilyFile.id}`)}
                className="bg-gradient-to-r from-cg-slate to-cg-slate text-white px-8 py-4 rounded-2xl font-bold shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 inline-flex items-center gap-3"
              >
                <FileText className="h-5 w-5" />
                View Full Ledger
              </button>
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
