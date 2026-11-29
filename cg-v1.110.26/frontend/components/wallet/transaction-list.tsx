'use client';

import { WalletTransaction } from '@/lib/api';
import {
  ArrowUpRight,
  ArrowDownLeft,
  Clock,
  CheckCircle,
  XCircle,
  Receipt,
  Gift,
  RefreshCw,
  CreditCard,
  Building2
} from 'lucide-react';

interface TransactionListProps {
  transactions: WalletTransaction[];
  isLoading?: boolean;
  emptyMessage?: string;
}

function formatCurrency(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2
  }).format(Math.abs(num));
}

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function formatTime(dateString: string): string {
  return new Date(dateString).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit'
  });
}

function getTransactionIcon(type: string) {
  // Handle backend transaction types (deposit_card, deposit_ach, payout_received, etc.)
  if (type.startsWith('deposit')) {
    return ArrowDownLeft;
  }
  switch (type) {
    case 'transfer_out':
      return ArrowUpRight;
    case 'payment_to_obligation':
      return Receipt;
    case 'payout_received':
      return Building2;
    case 'gift_received':
      return Gift;
    case 'refund':
      return RefreshCw;
    default:
      return CreditCard;
  }
}

function getStatusIcon(status: string) {
  switch (status) {
    case 'completed':
      return { icon: CheckCircle, color: 'text-cg-sage-dark', label: 'Completed' };
    case 'pending':
      return { icon: Clock, color: 'text-cg-amber', label: 'Pending' };
    case 'failed':
      return { icon: XCircle, color: 'text-cg-error', label: 'Failed' };
    case 'cancelled':
      return { icon: XCircle, color: 'text-cg-error', label: 'Cancelled' };
    default:
      return { icon: Clock, color: 'text-muted-foreground', label: status.replace(/_/g, ' ') };
  }
}

function getTransactionColor(type: string): { bg: string; text: string } {
  // Handle backend transaction types (deposit_card, deposit_ach, payout_received, etc.)
  if (type.startsWith('deposit') || type === 'payout_received') {
    return { bg: 'bg-cg-sage-subtle', text: 'text-cg-sage-dark' };
  }
  switch (type) {
    // Money going out is normal, not an error, so it stays neutral.
    case 'payment_to_obligation':
    case 'transfer_out':
    case 'fee':
      return { bg: 'bg-muted', text: 'text-foreground' };
    case 'gift_received':
    case 'refund':
      return { bg: 'bg-cg-slate-subtle', text: 'text-cg-slate-dark' };
    default:
      return { bg: 'bg-muted', text: 'text-muted-foreground' };
  }
}

function isCredit(type: string): boolean {
  // Credit types: deposits, payouts received, gifts, refunds
  // Backend sends: deposit_card, deposit_ach, payout_received, gift_received, refund
  const creditTypes = ['payout_received', 'gift_received', 'refund'];
  return type.startsWith('deposit') || creditTypes.includes(type);
}

export default function TransactionList({
  transactions,
  isLoading = false,
  emptyMessage = 'No transactions yet. Money you add, pay or receive shows up here.'
}: TransactionListProps) {
  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-12" role="status">
        <div aria-hidden="true" className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin" />
        <p className="mt-4 text-muted-foreground font-medium">Loading transactions…</p>
      </div>
    );
  }

  if (transactions.length === 0) {
    return (
      <div className="text-center py-12">
        <div aria-hidden="true" className="w-14 h-14 bg-muted rounded-2xl flex items-center justify-center mx-auto mb-4">
          <Receipt className="h-7 w-7 text-muted-foreground" />
        </div>
        <p className="text-muted-foreground font-medium">{emptyMessage}</p>
      </div>
    );
  }

  // Group transactions by date
  const groupedTransactions: Record<string, WalletTransaction[]> = {};
  transactions.forEach((tx) => {
    const date = formatDate(tx.created_at);
    if (!groupedTransactions[date]) {
      groupedTransactions[date] = [];
    }
    groupedTransactions[date].push(tx);
  });

  return (
    <div className="space-y-6">
      {Object.entries(groupedTransactions).map(([date, txs]) => (
        <div key={date}>
          <h4 className="text-sm font-bold text-muted-foreground mb-3">{date}</h4>
          <ul className="space-y-2">
            {txs.map((tx) => {
              const Icon = getTransactionIcon(tx.transaction_type);
              const colors = getTransactionColor(tx.transaction_type);
              const statusInfo = getStatusIcon(tx.status);
              const StatusIcon = statusInfo.icon;
              const credit = isCredit(tx.transaction_type);
              const isZero = Math.abs(parseFloat(tx.amount)) < 0.005;

              return (
                <li
                  key={tx.id}
                  className="p-4 bg-card rounded-xl border border-border"
                >
                  <div className="flex items-center gap-4">
                    {/* Icon */}
                    <div aria-hidden="true" className={`w-12 h-12 rounded-xl ${colors.bg} flex items-center justify-center flex-shrink-0`}>
                      <Icon className={`h-5 w-5 ${colors.text}`} />
                    </div>

                    {/* Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-foreground truncate">
                          {tx.description}
                        </p>
                        <StatusIcon className={`h-4 w-4 ${statusInfo.color} flex-shrink-0`} aria-hidden="true" />
                        <span className="sr-only">{statusInfo.label}</span>
                      </div>
                      <p className="text-sm text-muted-foreground font-medium">
                        {formatTime(tx.created_at)}
                        {tx.fee_amount && parseFloat(tx.fee_amount) > 0 && (
                          <span className="ml-2">
                            Fee: {formatCurrency(tx.fee_amount)}
                          </span>
                        )}
                      </p>
                    </div>

                    {/* Amount */}
                    <div className="text-right flex-shrink-0">
                      <p className={`font-mono text-lg tabular-nums font-bold ${
                        credit ? 'text-cg-sage-dark' : 'text-foreground'
                      }`}>
                        {isZero ? '' : credit ? '+' : '-'}{formatCurrency(tx.amount)}
                      </p>
                      {tx.balance_after && (
                        <p className="text-sm text-muted-foreground font-mono font-medium">
                          Balance: {formatCurrency(tx.balance_after)}
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
