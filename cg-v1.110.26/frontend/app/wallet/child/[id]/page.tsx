'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-context';
import { walletAPI, ChildWallet } from '@/lib/api';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { ContributeModal } from '@/components/wallet';
import {
  PiggyBank,
  Gift,
  ArrowLeft,
  TrendingUp,
  Users,
  Calendar,
  Heart,
  AlertCircle,
  Loader2
} from 'lucide-react';

interface Contribution {
  id: string;
  amount: string;
  contributor_name: string;
  purpose: string | null;
  message: string | null;
  status: string;
  created_at: string;
}

function formatCurrency(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2
  }).format(num);
}

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function ChildWalletContent() {
  const router = useRouter();
  const params = useParams();
  const { user } = useAuth();
  const childId = params.id as string;

  const [childWallet, setChildWallet] = useState<ChildWallet | null>(null);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showContributeModal, setShowContributeModal] = useState(false);

  const loadChildWallet = useCallback(
    () =>
      Promise.all([
        walletAPI.getChildWallet(childId),
        walletAPI.getChildContributions(childId, { page_size: 50 }),
      ])
        .then(([walletData, contributionsData]) => {
          setChildWallet(walletData);
          setContributions(contributionsData.items);
          setError(null);
        })
        .catch(() => {
          setError("We couldn't load this savings wallet. Check your connection and try again.");
        })
        .finally(() => setIsLoading(false)),
    [childId]
  );

  useEffect(() => {
    if (user && childId) {
      loadChildWallet();
    }
  }, [user, childId, loadChildWallet]);

  const handleContributeSuccess = () => {
    setShowContributeModal(false);
    loadChildWallet();
  };

  if (!user) {
    router.push('/login');
    return null;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <div className="flex items-center justify-center h-[calc(100vh-4rem)]" role="status">
          <div className="text-center">
            <Loader2 className="h-12 w-12 text-cg-slate animate-spin mx-auto" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground">Loading savings wallet…</p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !childWallet) {
    return (
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <div className="flex items-center justify-center h-[calc(100vh-4rem)]">
          <div className="text-center max-w-md px-6">
            <div aria-hidden="true" className="w-16 h-16 rounded-full bg-cg-error-subtle flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="h-8 w-8 text-cg-error" />
            </div>
            <h2 className="text-xl font-semibold text-foreground mb-2">
              We couldn&apos;t load this wallet
            </h2>
            <p className="text-muted-foreground mb-6" role="alert">
              {error || "We couldn't find a savings wallet for this child. Go back to your wallet to see your children's savings."}
            </p>
            <Button onClick={() => router.back()}>
              Go back
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const balance = parseFloat(childWallet.balance);

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <Navigation />

      {/* Header */}
      <header className="border-b border-border bg-cg-slate-subtle">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <button
            type="button"
            onClick={() => router.back()}
            className="inline-flex min-h-11 items-center gap-2 text-muted-foreground hover:text-foreground mb-2 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to wallet
          </button>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-4">
              <div aria-hidden="true" className="w-14 h-14 rounded-xl bg-card flex items-center justify-center">
                <PiggyBank className="h-7 w-7 text-cg-slate" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-foreground">
                  {childWallet.child_name}&apos;s savings
                </h1>
                <p className="text-muted-foreground">Child wallet</p>
              </div>
            </div>
            <Button variant="secondary" onClick={() => setShowContributeModal(true)}>
              <Gift className="h-4 w-4" aria-hidden="true" />
              Send money
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Balance Card */}
        <div className="rounded-2xl border border-border p-6 bg-cg-slate-subtle">
          <p className="text-sm text-cg-slate-dark mb-2">Current balance</p>
          <p className="text-4xl font-bold text-cg-slate-dark font-mono tabular-nums">
            {formatCurrency(balance)}
          </p>
          <div className="grid grid-cols-2 gap-4 mt-6">
            <div className="p-4 bg-card rounded-xl">
              <div className="flex items-center gap-2 text-muted-foreground mb-1">
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
                <span className="text-sm">Total received</span>
              </div>
              <p className="font-mono text-lg font-medium text-foreground">
                {formatCurrency(childWallet.total_received)}
              </p>
            </div>
            <div className="p-4 bg-card rounded-xl">
              <div className="flex items-center gap-2 text-muted-foreground mb-1">
                <Users className="h-4 w-4" aria-hidden="true" />
                <span className="text-sm">Gifts received</span>
              </div>
              <p className="font-mono text-lg font-medium text-foreground">
                {childWallet.contribution_count}
              </p>
            </div>
          </div>
        </div>

        {/* Contributions List */}
        <div className="bg-card rounded-2xl border border-border p-4 sm:p-6">
          <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
            <Heart className="h-5 w-5 text-cg-amber" aria-hidden="true" />
            Gifts
          </h2>

          {contributions.length === 0 ? (
            <div className="text-center py-12">
              <div aria-hidden="true" className="w-16 h-16 rounded-full bg-cg-slate-subtle flex items-center justify-center mx-auto mb-4">
                <Gift className="h-8 w-8 text-cg-slate" />
              </div>
              <h3 className="font-semibold text-foreground mb-2">No gifts yet</h3>
              <p className="text-muted-foreground mb-4 max-w-sm mx-auto">
                Money you or family send to {childWallet.child_name}&apos;s savings shows up here.
              </p>
              <Button variant="secondary" onClick={() => setShowContributeModal(true)}>
                <Gift className="h-4 w-4" aria-hidden="true" />
                Send money
              </Button>
            </div>
          ) : (
            <ul className="space-y-3">
              {contributions.map((contribution) => (
                <li
                  key={contribution.id}
                  className="p-4 bg-muted/30 rounded-xl"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-3">
                      <div aria-hidden="true" className="w-10 h-10 rounded-full bg-cg-amber-subtle flex items-center justify-center flex-shrink-0">
                        <Heart className="h-5 w-5 text-cg-amber" />
                      </div>
                      <div>
                        <p className="font-medium text-foreground">
                          {contribution.contributor_name}
                        </p>
                        {contribution.purpose && (
                          <p className="text-sm text-muted-foreground">
                            {contribution.purpose === 'birthday' ? 'Birthday gift' :
                             contribution.purpose === 'holiday' ? 'Holiday gift' :
                             contribution.purpose === 'savings' ? 'Savings' :
                             contribution.purpose === 'education' ? 'Education' :
                             contribution.purpose}
                          </p>
                        )}
                        {contribution.message && (
                          <p className="text-sm text-muted-foreground mt-1 italic">
                            &ldquo;{contribution.message}&rdquo;
                          </p>
                        )}
                        <p className="text-sm text-muted-foreground mt-1 flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          {formatDate(contribution.created_at)}
                        </p>
                      </div>
                    </div>
                    <p className="font-mono text-lg font-medium text-cg-slate-dark">
                      +{formatCurrency(contribution.amount)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>

      {/* Contribute Modal */}
      {showContributeModal && childWallet && (
        <ContributeModal
          childWallet={childWallet}
          isGuest={false}
          onSuccess={handleContributeSuccess}
          onClose={() => setShowContributeModal(false)}
        />
      )}
    </div>
  );
}

export default function ChildWalletPage() {
  return (
    <ProtectedRoute>
      <ChildWalletContent />
    </ProtectedRoute>
  );
}
