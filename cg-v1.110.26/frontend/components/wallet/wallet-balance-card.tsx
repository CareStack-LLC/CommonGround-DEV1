'use client';

import { WalletWithBalance } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Wallet,
  TrendingUp,
  CreditCard,
  Building2,
  AlertCircle,
  CheckCircle,
  Clock,
  ExternalLink
} from 'lucide-react';

interface WalletBalanceCardProps {
  wallet: WalletWithBalance | null;
  isLoading?: boolean;
  onSetupWallet?: () => void;
  onAddFunds?: () => void;
  onViewTransactions?: () => void;
}

function formatCurrency(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  // Round to cents first so float noise never shows as "-$0.00"
  const cents = Math.round(num * 100) / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2
  }).format(cents === 0 ? 0 : cents);
}

export default function WalletBalanceCard({
  wallet,
  isLoading = false,
  onSetupWallet,
  onAddFunds,
  onViewTransactions
}: WalletBalanceCardProps) {
  if (isLoading) {
    return (
      <div className="bg-card rounded-2xl border border-border p-6" role="status">
        <div className="flex flex-col items-center justify-center py-8">
          <div aria-hidden="true" className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin" />
          <p className="mt-4 text-muted-foreground font-medium">Loading your wallet…</p>
        </div>
      </div>
    );
  }

  // No wallet yet - show setup prompt
  if (!wallet) {
    return (
      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        <div className="p-6">
          <div className="flex items-start gap-4">
            <div aria-hidden="true" className="w-14 h-14 bg-cg-sage-subtle rounded-2xl flex items-center justify-center flex-shrink-0">
              <Wallet className="h-6 w-6 text-[var(--portal-primary)]" />
            </div>
            <div className="flex-1">
              <h3 className="font-semibold text-foreground mb-1" style={{ fontFamily: 'var(--font-serif)' }}>Set up your wallet</h3>
              <p className="text-sm text-muted-foreground mb-4 font-medium">
                Connect your bank account to send and receive payments through ClearFund.
              </p>
              {onSetupWallet && (
                <Button onClick={onSetupWallet}>
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                  Connect bank account
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Wallet exists but onboarding not complete
  if (!wallet.onboarding_completed) {
    return (
      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        <div className="p-6">
          <div className="flex items-start gap-4">
            <div aria-hidden="true" className="w-14 h-14 bg-cg-amber-subtle rounded-2xl flex items-center justify-center flex-shrink-0">
              <Clock className="h-6 w-6 text-cg-amber-dark" />
            </div>
            <div className="flex-1">
              <h3 className="font-semibold text-foreground mb-1" style={{ fontFamily: 'var(--font-serif)' }}>Finish setting up your wallet</h3>
              <p className="text-sm text-muted-foreground mb-4 font-medium">
                Finish connecting your bank account to start using ClearFund payments.
              </p>
              {onSetupWallet && (
                <Button onClick={onSetupWallet}>
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  Continue wallet setup
                </Button>
              )}
            </div>
          </div>
        </div>
        <div className="border-t border-cg-amber-subtle bg-cg-amber-subtle px-6 py-3">
          <p className="text-sm text-cg-amber-dark flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            Bank verification pending
          </p>
        </div>
      </div>
    );
  }

  // Backend returns current_balance and available_balance directly on wallet
  const availableBalance = parseFloat(wallet.available_balance || wallet.balance?.available || '0');
  const currentBalance = parseFloat(wallet.current_balance || wallet.balance?.total || '0');
  const pendingBalance = Math.max(0, currentBalance - availableBalance);

  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      {/* Main Balance Section */}
      <div className="p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-4">
            <div aria-hidden="true" className="w-14 h-14 bg-cg-sage-subtle rounded-2xl flex items-center justify-center">
              <Wallet className="h-6 w-6 text-cg-sage-dark" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground font-medium">Available balance</p>
              <p className="text-3xl font-bold text-foreground font-mono tabular-nums">
                {formatCurrency(availableBalance)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {wallet.charges_enabled && wallet.payouts_enabled && (
              <span className="flex items-center gap-1 text-sm text-cg-sage-dark bg-cg-sage-subtle px-2.5 py-1 rounded-full font-bold">
                <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Active
              </span>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-3 mt-6">
          {onAddFunds && (
            <Button onClick={onAddFunds} className="flex-1">
              <TrendingUp className="h-4 w-4" aria-hidden="true" />
              Add money
            </Button>
          )}
          {onViewTransactions && (
            <Button variant="outline" onClick={onViewTransactions} className="flex-1">
              View history
            </Button>
          )}
        </div>
      </div>

      {/* Balance Breakdown */}
      <dl className="border-t border-border bg-muted px-6 py-4 grid grid-cols-2 gap-4">
        <div>
          <dt className="text-sm text-muted-foreground mb-1 font-medium">Pending</dt>
          <dd className="font-mono text-sm tabular-nums font-bold">
            {formatCurrency(pendingBalance)}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground mb-1 font-medium">Bank account</dt>
          <dd className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span className="text-sm font-medium">
              {wallet.bank_name ? `${wallet.bank_name} ` : ''}
              {wallet.bank_last_four ? <><span className="sr-only">ending in </span>****{wallet.bank_last_four}</> : 'Connected'}
            </span>
          </dd>
        </div>
      </dl>
    </div>
  );
}
