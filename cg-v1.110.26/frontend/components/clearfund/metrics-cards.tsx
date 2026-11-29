'use client';

import { ObligationMetrics, BalanceSummary } from '@/lib/api';
import { Card } from '@/components/ui/card';
import { DollarSign, Clock, CheckCircle, AlertTriangle } from 'lucide-react';

interface MetricsCardsProps {
  metrics: ObligationMetrics | null;
  balanceSummary: BalanceSummary | null;
  isLoading: boolean;
}

function formatCurrency(amount: string | number | undefined): string {
  if (!amount) return '$0.00';
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(num);
}

export default function MetricsCards({ metrics, balanceSummary, isLoading }: MetricsCardsProps) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map(i => (
          <Card key={i} className="p-4 animate-pulse">
            <div className="h-4 bg-muted rounded w-20 mb-2" />
            <div className="h-8 bg-muted rounded w-16" />
          </Card>
        ))}
      </div>
    );
  }

  // Calculate net balance for display
  const netBalance = balanceSummary
    ? parseFloat(balanceSummary.petitioner_owes_respondent) - parseFloat(balanceSummary.respondent_owes_petitioner)
    : 0;

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
      {/* Balance Card */}
      <Card className="p-4">
        <div className="flex items-center gap-2 mb-2">
          <DollarSign className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
          <span className="text-sm text-muted-foreground">Balance</span>
        </div>
        <p className={`text-2xl font-bold font-mono ${netBalance > 0 ? 'text-cg-sage-dark' : netBalance < 0 ? 'text-cg-error' : 'text-foreground'}`}>
          {netBalance > 0 ? '+' : ''}{formatCurrency(Math.abs(netBalance))}
        </p>
        <p className="text-sm text-muted-foreground mt-1">
          {netBalance > 0 ? 'Owed to you' : netBalance < 0 ? 'You owe' : 'All balanced'}
        </p>
      </Card>

      {/* Pending Card */}
      <Card className="p-4">
        <div className="flex items-center gap-2 mb-2">
          <Clock className="h-4 w-4 text-cg-amber-dark" aria-hidden="true" />
          <span className="text-sm text-muted-foreground">Pending</span>
        </div>
        <p className="text-2xl font-bold text-cg-amber-dark">
          {(metrics?.total_open || 0) + (metrics?.total_pending_funding || 0)}
        </p>
        <p className="text-sm text-muted-foreground mt-1">
          Waiting to be paid
        </p>
      </Card>

      {/* This Month Card */}
      <Card className="p-4">
        <div className="flex items-center gap-2 mb-2">
          <CheckCircle className="h-4 w-4 text-cg-slate" aria-hidden="true" />
          <span className="text-sm text-muted-foreground">This month</span>
        </div>
        <p className="text-2xl font-bold text-cg-slate">
          {formatCurrency(balanceSummary?.total_this_month)}
        </p>
        <p className="text-sm text-muted-foreground mt-1">
          Total expenses
        </p>
      </Card>

      {/* Overdue Card */}
      <Card className={`p-4 ${metrics && metrics.total_overdue > 0 ? 'bg-cg-error-subtle border-cg-error-subtle' : ''}`}>
        <div className="flex items-center gap-2 mb-2">
          <AlertTriangle aria-hidden="true" className={`h-4 w-4 ${metrics && metrics.total_overdue > 0 ? 'text-cg-error' : 'text-muted-foreground'}`} />
          <span className="text-sm text-muted-foreground">Overdue</span>
        </div>
        <p className={`text-2xl font-bold ${metrics && metrics.total_overdue > 0 ? 'text-cg-error' : 'text-muted-foreground'}`}>
          {metrics?.total_overdue || 0}
        </p>
        <p className="text-sm text-muted-foreground mt-1">
          {metrics && metrics.total_overdue > 0
            ? formatCurrency(balanceSummary?.total_overdue)
            : 'None overdue'}
        </p>
      </Card>
    </div>
  );
}
