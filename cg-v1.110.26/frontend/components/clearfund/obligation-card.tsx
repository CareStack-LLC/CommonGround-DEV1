'use client';

import { Obligation, ObligationCategory } from '@/lib/api';
import { canPay, type ObligationWithApproval } from '@/lib/expense-approval-api';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import FundingProgress from './funding-progress';
import {
  Stethoscope,
  GraduationCap,
  Volleyball,
  Smartphone,
  Tent,
  Shirt,
  Car,
  Heart,
  Music,
  Baby,
  MoreHorizontal,
  Clock,
  AlertTriangle,
  CheckCircle,
  XCircle
} from 'lucide-react';

interface ObligationCardProps {
  obligation: Obligation | ObligationWithApproval;
  onClick?: () => void;
  showActions?: boolean;
  onFund?: () => void;
  onVerify?: () => void;
  /** When set, a waiting expense says whose turn it is. */
  currentUserId?: string;
}

const categoryIcons: Record<ObligationCategory, React.ReactNode> = {
  medical: <Stethoscope className="h-5 w-5" aria-hidden="true" />,
  education: <GraduationCap className="h-5 w-5" aria-hidden="true" />,
  sports: <Volleyball className="h-5 w-5" aria-hidden="true" />,
  device: <Smartphone className="h-5 w-5" aria-hidden="true" />,
  camp: <Tent className="h-5 w-5" aria-hidden="true" />,
  clothing: <Shirt className="h-5 w-5" aria-hidden="true" />,
  transportation: <Car className="h-5 w-5" aria-hidden="true" />,
  child_support: <Heart className="h-5 w-5" aria-hidden="true" />,
  extracurricular: <Music className="h-5 w-5" aria-hidden="true" />,
  childcare: <Baby className="h-5 w-5" aria-hidden="true" />,
  other: <MoreHorizontal className="h-5 w-5" aria-hidden="true" />,
};

const categoryColors: Record<ObligationCategory, string> = {
  medical: 'bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle',
  education: 'bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle',
  sports: 'bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle',
  device: 'bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle',
  camp: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle',
  clothing: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle',
  transportation: 'bg-muted text-foreground border-border',
  child_support: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle',
  extracurricular: 'bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle',
  childcare: 'bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle',
  other: 'bg-muted text-foreground border-border',
};

const statusConfig: Record<string, { label: string; className: string; icon: React.ReactNode }> = {
  pending_approval: { label: 'Waiting for approval', className: 'bg-cg-amber-subtle text-cg-amber-dark', icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" /> },
  declined: { label: 'Declined', className: 'bg-muted text-foreground', icon: <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> },
  open: { label: 'Open', className: 'bg-cg-amber-subtle text-cg-amber-dark', icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" /> },
  partially_funded: { label: 'Partly paid', className: 'bg-cg-amber-subtle text-cg-amber-dark', icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" /> },
  funded: { label: 'Paid', className: 'bg-cg-slate-subtle text-cg-slate-dark', icon: <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" /> },
  pending_verification: { label: 'Waiting for receipt', className: 'bg-cg-slate-subtle text-cg-slate-dark', icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" /> },
  verified: { label: 'Verified', className: 'bg-cg-sage-subtle text-foreground', icon: <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" /> },
  completed: { label: 'Completed', className: 'bg-cg-sage-subtle text-foreground', icon: <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" /> },
  expired: { label: 'Expired', className: 'bg-muted text-foreground', icon: <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> },
  cancelled: { label: 'Cancelled', className: 'bg-muted text-foreground', icon: <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> },
};

function formatCurrency(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(num);
}

function formatDate(dateString: string | undefined): string {
  if (!dateString) return 'No due date';
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function capitalizeFirst(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1).replace(/_/g, ' ');
}

export default function ObligationCard({
  obligation,
  onClick,
  showActions = false,
  onFund,
  onVerify,
  currentUserId,
}: ObligationCardProps) {
  const category = obligation.purpose_category;
  const status = { ...(statusConfig[obligation.status] ?? {
    label: capitalizeFirst(obligation.status),
    className: 'bg-muted text-foreground',
    icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
  }) };
  if (obligation.status === 'pending_approval' && currentUserId) {
    status.label = obligation.created_by === currentUserId
      ? 'Waiting for the other parent'
      : 'Waiting for your approval';
  }
  const categoryColor = categoryColors[category];
  const categoryIcon = categoryIcons[category];

  // Never offer to pay an expense the other parent hasn't approved (or declined).
  const needsFunding = canPay(obligation);
  const needsVerification = ['funded', 'pending_verification'].includes(obligation.status) && obligation.verification_required;

  // The card wraps block content and its own action buttons, so it can't be a <button>;
  // it gets button semantics and keyboard support instead.
  const interactiveProps = onClick
    ? {
        role: 'button' as const,
        tabIndex: 0,
        'aria-label': `${obligation.title}, ${formatCurrency(obligation.total_amount)}, ${status.label}. Open expense`,
        onClick,
        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        },
      }
    : {};

  return (
    <Card
      className={`p-4 transition-colors ${onClick ? 'cursor-pointer hover:border-[var(--portal-primary)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)]' : ''} ${obligation.is_overdue ? 'border-cg-error/40 bg-cg-error-subtle/50' : ''}`}
      {...interactiveProps}
    >
      <div className="flex flex-col sm:flex-row sm:items-start gap-4">
        {/* Category Icon */}
        <div aria-hidden="true" className={`p-3 rounded-lg ${categoryColor} border flex-shrink-0 self-start`}>
          {categoryIcon}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
            <div>
              <h3 className="font-semibold text-foreground truncate">{obligation.title}</h3>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-sm font-medium ${status.className}`}>
                  {status.icon}
                  {status.label}
                </span>
                <span className="text-sm text-muted-foreground">
                  {capitalizeFirst(category)}
                </span>
                {obligation.is_overdue && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-sm font-medium bg-cg-error-subtle text-cg-error-dark">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    Overdue
                  </span>
                )}
              </div>
            </div>
            <div className="sm:text-right">
              <p className="text-lg font-bold font-mono tabular-nums text-foreground">
                {formatCurrency(obligation.total_amount)}
              </p>
              <p className="text-sm text-muted-foreground">
                {obligation.petitioner_percentage}/{100 - obligation.petitioner_percentage} split
              </p>
            </div>
          </div>

          {obligation.description && (
            <p className="text-sm text-muted-foreground mt-2 line-clamp-2">{obligation.description}</p>
          )}

          {/* Funding Progress */}
          {needsFunding && (
            <FundingProgress
              funded={parseFloat(obligation.amount_funded)}
              total={parseFloat(obligation.total_amount)}
              className="mt-3"
            />
          )}

          {/* Footer */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mt-3">
            <div className="text-sm text-muted-foreground">
              {obligation.due_date ? (
                <span className={obligation.is_overdue ? 'text-cg-error-dark font-medium' : ''}>
                  Due {formatDate(obligation.due_date)}
                </span>
              ) : (
                <span>No due date</span>
              )}
            </div>

            {showActions && (
              <div className="flex gap-2">
                {needsFunding && onFund && (
                  <Button
                    size="sm"
                    onClick={(e) => { e.stopPropagation(); onFund(); }}
                  >
                    Pay my share
                  </Button>
                )}
                {needsVerification && onVerify && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={(e) => { e.stopPropagation(); onVerify(); }}
                  >
                    Upload receipt
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
