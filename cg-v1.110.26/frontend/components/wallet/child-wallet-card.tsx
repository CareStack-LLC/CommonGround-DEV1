'use client';

import { ChildWallet } from '@/lib/api';
import { Gift, PiggyBank, TrendingUp, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ChildWalletCardProps {
  childWallet: ChildWallet;
  onContribute?: () => void;
  onViewDetails?: () => void;
}

function formatCurrency(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2
  }).format(num);
}

export default function ChildWalletCard({
  childWallet,
  onContribute,
  onViewDetails
}: ChildWalletCardProps) {
  const balance = parseFloat(childWallet.balance);
  const totalReceived = parseFloat(childWallet.total_received);

  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      <div className="p-5">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div aria-hidden="true" className="w-12 h-12 rounded-xl bg-cg-slate-subtle flex items-center justify-center">
              <PiggyBank className="h-6 w-6 text-cg-slate" />
            </div>
            <div>
              <h3 className="font-semibold text-foreground">{childWallet.child_name}&apos;s savings</h3>
              <p className="text-sm text-muted-foreground">Child wallet</p>
            </div>
          </div>
        </div>

        {/* Balance */}
        <div className="mt-4 p-4 bg-cg-slate-subtle rounded-xl">
          <p className="text-sm text-cg-slate-dark mb-1">Current balance</p>
          <p className="text-2xl font-bold text-cg-slate-dark font-mono tabular-nums">
            {formatCurrency(balance)}
          </p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-3 mt-4">
          <div className="p-3 bg-muted/50 rounded-lg">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <TrendingUp className="h-4 w-4" aria-hidden="true" />
              <span className="text-sm">Total received</span>
            </div>
            <p className="font-mono text-sm font-medium">{formatCurrency(totalReceived)}</p>
          </div>
          <div className="p-3 bg-muted/50 rounded-lg">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <Users className="h-4 w-4" aria-hidden="true" />
              <span className="text-sm">Gifts received</span>
            </div>
            <p className="font-mono text-sm font-medium">{childWallet.contribution_count}</p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3 mt-4">
          {onContribute && (
            <Button variant="secondary" onClick={onContribute} className="flex-1">
              <Gift className="h-4 w-4" aria-hidden="true" />
              Send money
            </Button>
          )}
          {onViewDetails && (
            <Button variant="outline" onClick={onViewDetails} className="flex-1">
              View savings
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
