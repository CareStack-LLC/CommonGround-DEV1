'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import {
  walletAPI,
  WalletWithBalance,
  WalletTransaction,
  Payout,
  ChildWallet,
  familyFilesAPI,
  FamilyFile
} from '@/lib/api';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import {
  WalletBalanceCard,
  TransactionList,
  DepositForm,
  ChildWalletCard,
  ContributeModal
} from '@/components/wallet';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Wallet,
  Plus,
  History,
  PiggyBank,
  ArrowDownLeft,
  ArrowUpRight,
  Settings,
  AlertCircle,
  X,
  ChevronRight,
  CheckCircle,
  Info,
  Scale
} from 'lucide-react';

type TabType = 'overview' | 'transactions' | 'children' | 'payouts';

const TABS: { id: TabType; label: string; icon: typeof Wallet }[] = [
  { id: 'overview', label: 'Overview', icon: Wallet },
  { id: 'transactions', label: 'Transactions', icon: History },
  { id: 'children', label: 'Child savings', icon: PiggyBank },
  { id: 'payouts', label: 'Payouts', icon: ArrowDownLeft },
];

interface WalletData {
  wallet: WalletWithBalance | null;
  transactions: WalletTransaction[];
  payouts: Payout[] | null;
  familyFiles: FamilyFile[] | null;
  childWallets: ChildWallet[] | null;
}

function reasonMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : '';
}

async function fetchWalletData(familyFileId: string | null): Promise<WalletData> {
  // Load wallet, payouts, and family files in parallel
  const [walletResult, payoutsResult, ffResult] = await Promise.allSettled([
    walletAPI.getMyWallet(),
    walletAPI.getPayouts({ page_size: 10 }),
    familyFilesAPI.list(),
  ]);

  const data: WalletData = { wallet: null, transactions: [], payouts: null, familyFiles: null, childWallets: null };

  // Process wallet + transactions
  if (walletResult.status === 'fulfilled') {
    data.wallet = walletResult.value;
    if (walletResult.value.id) {
      try {
        const txData = await walletAPI.getTransactions(walletResult.value.id, { page_size: 20 });
        data.transactions = txData.items;
      } catch (err) {
        console.error('Transactions load error:', err);
      }
    }
  } else if (!reasonMessage(walletResult.reason).includes('404')) {
    console.error('Wallet load error:', walletResult.reason);
  }

  // Process payouts
  if (payoutsResult.status === 'fulfilled') {
    data.payouts = payoutsResult.value.items;
  }

  // Process family files + child wallets in parallel
  if (ffResult.status === 'fulfilled') {
    const files = ffResult.value.items || [];
    data.familyFiles = files;

    const filesToLoad = familyFileId ? files.filter(ff => ff.id === familyFileId) : files;
    const childWalletResults = await Promise.allSettled(
      filesToLoad.map(ff => walletAPI.getChildWallets(ff.id))
    );
    const allChildWallets: ChildWallet[] = [];
    for (const result of childWalletResults) {
      if (result.status === 'fulfilled') {
        allChildWallets.push(...result.value);
      }
    }
    data.childWallets = allChildWallets;
  }

  return data;
}

function WalletContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const familyFileId = searchParams.get('familyFileId');
  const { user } = useAuth();
  const [wallet, setWallet] = useState<WalletWithBalance | null>(null);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [childWallets, setChildWallets] = useState<ChildWallet[]>([]);
  const [familyFiles, setFamilyFiles] = useState<FamilyFile[]>([]);
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modals
  const [showDepositModal, setShowDepositModal] = useState(false);
  const [showContributeModal, setShowContributeModal] = useState(false);
  const [selectedChildWallet, setSelectedChildWallet] = useState<ChildWallet | null>(null);

  // Check for onboarding completion
  const onboardingComplete = searchParams.get('onboarding') === 'complete';
  const walletIdFromUrl = searchParams.get('wallet_id');
  const [showOnboardingSuccess, setShowOnboardingSuccess] = useState(false);

  const applyWalletData = useCallback((data: WalletData) => {
    setWallet(data.wallet);
    setTransactions(data.transactions);
    if (data.payouts) setPayouts(data.payouts);
    if (data.familyFiles) setFamilyFiles(data.familyFiles);
    if (data.childWallets) setChildWallets(data.childWallets);
    setIsLoading(false);
  }, []);

  const loadWalletData = useCallback(
    () =>
      fetchWalletData(familyFileId)
        .then(applyWalletData)
        .catch(() => {
          setError("We couldn't load your wallet. Check your connection and try again.");
          setIsLoading(false);
        }),
    [familyFileId, applyWalletData]
  );

  useEffect(() => {
    if (user) {
      loadWalletData();
    }
  }, [user, loadWalletData]);

  // Handle return from Stripe onboarding
  useEffect(() => {
    if (!onboardingComplete) return;
    // Sync wallet status with Stripe after returning from onboarding
    const handleOnboardingComplete = async () => {
      try {
        // First try to sync using the wallet ID from URL
        if (walletIdFromUrl) {
          try {
            await walletAPI.syncWallet(walletIdFromUrl);
          } catch {
            // Fall through to a plain reload of the wallet
          }
        }
        // Load fresh wallet data
        await loadWalletData();
        setShowOnboardingSuccess(true);
        // Clear URL params after handling
        router.replace('/wallet');
      } catch (err) {
        console.error('Failed to complete onboarding:', err);
        // Still clear URL and try to load data
        router.replace('/wallet');
        await loadWalletData();
      }
    };
    handleOnboardingComplete();
  }, [onboardingComplete, walletIdFromUrl, loadWalletData, router]);

  const handleSetupWallet = async () => {
    try {
      setError(null);
      setNotice(null);
      // Create wallet if doesn't exist
      let currentWallet = wallet;
      if (!currentWallet) {
        try {
          const createdWallet = await walletAPI.createWallet();
          // Add default balance to convert Wallet to WalletWithBalance
          currentWallet = {
            ...createdWallet,
            current_balance: '0.00',
            available_balance: '0.00',
            is_ready_for_payments: false,
            is_ready_for_payouts: false,
          } as WalletWithBalance;
        } catch (createErr: unknown) {
          // Wallet may already exist (e.g. from a previous attempt) - try fetching it
          const existingWallet = await walletAPI.getMyWallet();
          if (existingWallet?.id) {
            currentWallet = existingWallet;
          } else {
            throw createErr;
          }
        }
        setWallet(currentWallet);
      }

      // Wave 4-Alt: Stripe Connect onboarding is retired. We no longer
      // redirect users off-site to complete KYC — funding is done directly
      // via Stripe Checkout when they pay an obligation. This is good news,
      // so it shows as an info notice, not an error.
      setNotice(
        'You don’t need to connect a bank account. When it’s time to pay a shared expense, you pay with your usual debit or credit card.',
      );
    } catch {
      setError("We couldn't set up your wallet. Try again in a moment.");
    }
  };

  const handleDepositSuccess = () => {
    setShowDepositModal(false);
    loadWalletData(); // Refresh data
  };

  const handleContribute = (childWallet: ChildWallet) => {
    setSelectedChildWallet(childWallet);
    setShowContributeModal(true);
  };

  const handleContributeSuccess = () => {
    setShowContributeModal(false);
    setSelectedChildWallet(null);
    loadWalletData();
  };

  if (!user) {
    router.push('/login');
    return null;
  }

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <Navigation />

      {/* Onboarding Success Banner */}
      {showOnboardingSuccess && (
        <div className="bg-cg-sage-subtle border-b border-border" role="status">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle className="h-5 w-5 text-cg-sage-dark flex-shrink-0" aria-hidden="true" />
                <p className="text-sm font-bold text-cg-sage-dark">
                  Wallet set up. You can now receive payments and manage money here.
                </p>
              </div>
              <button
                type="button"
                aria-label="Dismiss message"
                onClick={() => setShowOnboardingSuccess(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-cg-sage-dark hover:text-foreground transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="border-b border-border bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                My wallet
              </h1>
              <p className="text-muted-foreground mt-1 font-medium">
                Your ClearFund payments and your kids&apos; savings
              </p>
            </div>
            {wallet?.onboarding_completed && (
              <Link
                href="/wallet/settings"
                aria-label="Wallet settings"
                className="inline-flex h-11 w-11 items-center justify-center bg-card border border-border hover:border-[var(--portal-primary)]/30 rounded-xl transition-colors"
              >
                <Settings className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Error Alert */}
        {error && (
          <div role="alert" className="flex items-center gap-3 p-4 bg-cg-error-subtle border border-cg-error/20 rounded-2xl">
            <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-cg-error-dark flex-1 font-medium">{error}</p>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setError(null)}
              className="inline-flex h-11 w-11 items-center justify-center hover:bg-cg-error-subtle rounded-lg transition-colors"
            >
              <X className="h-4 w-4 text-cg-error" aria-hidden="true" />
            </button>
          </div>
        )}

        {notice && (
          <div role="status" className="flex items-center gap-3 p-4 bg-cg-slate-subtle border border-border rounded-2xl">
            <Info className="h-5 w-5 text-cg-slate-dark flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-foreground flex-1 font-medium">{notice}</p>
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => setNotice(null)}
              className="inline-flex h-11 w-11 items-center justify-center hover:bg-muted rounded-lg transition-colors"
            >
              <X className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Wallet Balance Card */}
        <WalletBalanceCard
          wallet={wallet}
          isLoading={isLoading}
          onSetupWallet={handleSetupWallet}
          onAddFunds={() => setShowDepositModal(true)}
          onViewTransactions={() => setActiveTab('transactions')}
        />

        {/* Tabs */}
        {wallet?.onboarding_completed && (
          <div role="tablist" aria-label="Wallet" className="flex items-center gap-2 flex-wrap">
            {TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`wallet-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls="wallet-tabpanel"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-4 min-h-11 rounded-xl text-sm font-bold transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-[var(--portal-primary)] text-white'
                      : 'bg-card border border-border text-muted-foreground hover:text-foreground hover:border-[var(--portal-primary)]/30'
                  }`}
                >
                  <tab.icon className="h-4 w-4" aria-hidden="true" />
                  <span>{tab.label}</span>
                  {tab.id === 'children' && childWallets.length > 0 && (
                    <span className={`text-sm px-2 py-0.5 rounded-full font-bold ${
                      selected ? 'bg-white/20' : 'bg-cg-slate-subtle text-cg-slate-dark'
                    }`}>
                      {childWallets.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Tab Content */}
        <div
          id="wallet-tabpanel"
          role={wallet?.onboarding_completed ? 'tabpanel' : undefined}
          aria-labelledby={wallet?.onboarding_completed ? `wallet-tab-${activeTab}` : undefined}
          className="bg-card rounded-2xl border border-border p-4 sm:p-6"
        >
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Quick Actions */}
              {wallet?.onboarding_completed && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <button
                    type="button"
                    onClick={() => setShowDepositModal(true)}
                    className="p-5 bg-card rounded-2xl border border-border hover:border-[var(--portal-primary)]/40 transition-colors text-left group"
                  >
                    <div className="flex items-center gap-4">
                      <div aria-hidden="true" className="w-14 h-14 bg-cg-sage-subtle rounded-2xl flex items-center justify-center">
                        <Plus className="h-6 w-6 text-[var(--portal-primary)]" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-foreground">Add money</p>
                        <p className="text-sm text-muted-foreground font-medium">Deposit by card</p>
                      </div>
                      <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-[var(--portal-primary)] transition-colors" aria-hidden="true" />
                    </div>
                  </button>
                  <Link
                    href="/payments"
                    className="p-5 bg-card rounded-2xl border border-border hover:border-[var(--portal-primary)]/40 transition-colors text-left group"
                  >
                    <div className="flex items-center gap-4">
                      <div aria-hidden="true" className="w-14 h-14 bg-muted rounded-2xl flex items-center justify-center">
                        <ArrowUpRight className="h-6 w-6 text-muted-foreground" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-foreground">ClearFund</p>
                        <p className="text-sm text-muted-foreground font-medium">Pay shared expenses</p>
                      </div>
                      <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-[var(--portal-primary)] transition-colors" aria-hidden="true" />
                    </div>
                  </Link>
                  {familyFiles.length > 0 && (familyFileId || familyFiles[0]?.id) && (
                    <Link
                      href={`/family-files/${familyFileId || familyFiles[0].id}/child-support`}
                      className="p-5 bg-cg-amber-subtle rounded-2xl border border-cg-amber-subtle hover:border-cg-amber transition-colors text-left group"
                    >
                      <div className="flex items-center gap-4">
                        <div aria-hidden="true" className="w-14 h-14 bg-card rounded-2xl flex items-center justify-center">
                          <Scale className="h-6 w-6 text-cg-amber-dark" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-foreground flex items-center gap-1.5">
                            Child support
                            <abbr title="State disbursement unit" className="no-underline text-sm font-semibold px-1.5 py-0.5 rounded bg-card text-cg-amber-dark">SDU</abbr>
                          </p>
                          <p className="text-sm text-muted-foreground font-medium">Log state disbursement payments</p>
                        </div>
                        <ChevronRight className="h-5 w-5 text-cg-amber-dark transition-colors" aria-hidden="true" />
                      </div>
                    </Link>
                  )}
                </div>
              )}

              {/* Recent Transactions */}
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Recent activity</h2>
                  {transactions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('transactions')}
                      className="min-h-11 text-sm text-[var(--portal-primary)] hover:underline font-bold"
                    >
                      View all transactions
                    </button>
                  )}
                </div>
                <TransactionList
                  transactions={transactions.slice(0, 5)}
                  isLoading={isLoading}
                  emptyMessage="No transactions yet. Money you add, pay or receive shows up here."
                />
              </div>
            </div>
          )}

          {activeTab === 'transactions' && (
            <TransactionList
              transactions={transactions}
              isLoading={isLoading}
            />
          )}

          {activeTab === 'children' && (
            <div>
              {childWallets.length === 0 ? (
                <div className="text-center py-12">
                  <div aria-hidden="true" className="w-14 h-14 bg-cg-slate-subtle rounded-2xl flex items-center justify-center mx-auto mb-4">
                    <PiggyBank className="h-7 w-7 text-cg-slate" />
                  </div>
                  <h2 className="font-semibold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>No child savings yet</h2>
                  <p className="text-muted-foreground mb-4 max-w-md mx-auto font-medium">
                    Each child in your family files gets a savings wallet here. Family and friends can add to it.
                  </p>
                  <Link href="/family-files" className="inline-flex min-h-11 items-center text-sm font-bold text-[var(--portal-primary)] hover:underline">
                    Go to family files
                  </Link>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {childWallets.map((cw) => (
                    <ChildWalletCard
                      key={cw.child_id}
                      childWallet={cw}
                      onContribute={() => handleContribute(cw)}
                      onViewDetails={() => router.push(`/wallet/child/${cw.child_id}`)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'payouts' && (
            <div>
              {payouts.length === 0 ? (
                <div className="text-center py-12">
                  <div aria-hidden="true" className="w-14 h-14 bg-cg-sage-subtle rounded-2xl flex items-center justify-center mx-auto mb-4">
                    <ArrowDownLeft className="h-7 w-7 text-cg-sage-dark" />
                  </div>
                  <h2 className="font-semibold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>No payouts yet</h2>
                  <p className="text-muted-foreground max-w-md mx-auto font-medium">
                    When a shared expense is fully paid, your payout shows up here and goes to your connected bank account.
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {payouts.map((payout) => (
                    <li
                      key={payout.id}
                      className="p-4 bg-card rounded-xl border border-border"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-bold text-foreground">
                            Payout from a shared expense
                          </p>
                          <p className="text-sm text-muted-foreground font-medium">
                            {new Date(payout.initiated_at).toLocaleDateString()}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono text-lg font-bold text-cg-sage-dark">
                            +${parseFloat(payout.net_amount).toFixed(2)}
                          </p>
                          <span className={`text-sm px-2.5 py-1 rounded-full font-bold capitalize ${
                            payout.status === 'completed'
                              ? 'bg-cg-sage-subtle text-cg-sage-dark'
                              : payout.status === 'pending'
                              ? 'bg-cg-amber-subtle text-cg-amber-dark'
                              : 'bg-muted text-muted-foreground'
                          }`}>
                            {payout.status}
                          </span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Deposit Modal */}
      {wallet && (
        <Dialog open={showDepositModal} onOpenChange={setShowDepositModal}>
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-xl">Add money</DialogTitle>
              <DialogDescription>Add money to your wallet by card.</DialogDescription>
            </DialogHeader>
            <DepositForm
              walletId={wallet.id}
              onSuccess={handleDepositSuccess}
              onCancel={() => setShowDepositModal(false)}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Contribute Modal */}
      {showContributeModal && selectedChildWallet && (
        <ContributeModal
          childWallet={selectedChildWallet}
          isGuest={false}
          onSuccess={handleContributeSuccess}
          onClose={() => {
            setShowContributeModal(false);
            setSelectedChildWallet(null);
          }}
        />
      )}
    </div>
  );
}

export default function WalletPage() {
  return (
    <ProtectedRoute>
      <WalletContent />
    </ProtectedRoute>
  );
}
