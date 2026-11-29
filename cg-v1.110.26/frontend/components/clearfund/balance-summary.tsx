'use client';

import { BalanceSummary } from '@/lib/api';
import { Card } from '@/components/ui/card';
import { ArrowRight, TrendingUp, TrendingDown, Scale } from 'lucide-react';

interface BalanceSummaryCardProps {
  balance: BalanceSummary;
  className?: string;
}

function formatCurrency(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(num);
}

export default function BalanceSummaryCard({ balance, className = '' }: BalanceSummaryCardProps) {
  const petitionerOwes = parseFloat(balance.petitioner_owes_respondent);
  const respondentOwes = parseFloat(balance.respondent_owes_petitioner);

  // Determine who owes whom
  const netOwed = petitionerOwes - respondentOwes;

  return (
    <Card className={`p-6 ${className}`}>
      <div className="flex items-center gap-2 mb-4">
        <Scale className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <h3 className="font-semibold text-foreground">Balance summary</h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Petitioner Balance */}
        <div className="p-4 bg-muted rounded-lg">
          <p className="text-sm text-muted-foreground mb-1">Parent A balance</p>
          <p className={`text-xl font-bold ${parseFloat(balance.petitioner_balance) >= 0 ? 'text-cg-sage-dark' : 'text-cg-error'}`}>
            {formatCurrency(balance.petitioner_balance)}
          </p>
          {petitionerOwes > 0 && (
            <p className="text-sm text-muted-foreground mt-1 flex items-center gap-1">
              <ArrowRight className="h-3 w-3" />
              Owes {formatCurrency(petitionerOwes)}
            </p>
          )}
        </div>

        {/* Net Balance */}
        <div className="p-4 bg-muted rounded-lg flex flex-col items-center justify-center">
          <p className="text-sm text-muted-foreground mb-1">Net balance</p>
          <div className={`flex items-center gap-2 ${netOwed > 0 ? 'text-cg-amber-dark' : netOwed < 0 ? 'text-cg-slate' : 'text-cg-sage-dark'}`}>
            {netOwed > 0 ? (
              <TrendingUp className="h-5 w-5" aria-hidden="true" />
            ) : netOwed < 0 ? (
              <TrendingDown className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Scale className="h-5 w-5" aria-hidden="true" />
            )}
            <span className="text-xl font-bold">{formatCurrency(Math.abs(netOwed))}</span>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {netOwed > 0 ? 'Parent A owes Parent B' : netOwed < 0 ? 'Parent B owes Parent A' : 'All balanced'}
          </p>
        </div>

        {/* Respondent Balance */}
        <div className="p-4 bg-muted rounded-lg">
          <p className="text-sm text-muted-foreground mb-1">Parent B balance</p>
          <p className={`text-xl font-bold ${parseFloat(balance.respondent_balance) >= 0 ? 'text-cg-sage-dark' : 'text-cg-error'}`}>
            {formatCurrency(balance.respondent_balance)}
          </p>
          {respondentOwes > 0 && (
            <p className="text-sm text-muted-foreground mt-1 flex items-center gap-1">
              <ArrowRight className="h-3 w-3" />
              Owes {formatCurrency(respondentOwes)}
            </p>
          )}
        </div>
      </div>

      {/* Stats Row */}
      <div className="flex flex-wrap gap-4 mt-4 pt-4 border-t border-border">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="w-2 h-2 bg-cg-amber rounded-full" />
          <span className="text-sm text-muted-foreground">{balance.total_obligations_open} Open</span>
        </div>
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="w-2 h-2 bg-cg-slate rounded-full" />
          <span className="text-sm text-muted-foreground">{balance.total_obligations_funded} Paid</span>
        </div>
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="w-2 h-2 bg-cg-sage rounded-full" />
          <span className="text-sm text-muted-foreground">{balance.total_obligations_completed} Completed</span>
        </div>
        {parseFloat(balance.total_this_month) > 0 && (
          <div className="flex items-center gap-2 ml-auto">
            <span className="text-sm text-muted-foreground">This month:</span>
            <span className="text-sm font-medium text-foreground">{formatCurrency(balance.total_this_month)}</span>
          </div>
        )}
      </div>
    </Card>
  );
}
