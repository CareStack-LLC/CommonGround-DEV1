'use client';

import { useId } from 'react';
import { Clock, Users } from 'lucide-react';

interface ParentStats {
  user_id: string;
  days: number;
  percentage: number;
}

interface AgreedSchedule {
  pattern: string | null;
  parent_a_percentage: number;
  parent_b_percentage: number;
}

interface CustodyVariance {
  parent_a: number;
  parent_b: number;
}

interface PeriodInfo {
  start_date: string;
  end_date: string;
  total_days?: number;
}

interface ChildCustodyStats {
  child_id: string;
  child_name: string;
  total_days: number;
  recorded_days: number;
  unknown_days: number;
  parent_a: ParentStats;
  parent_b: ParentStats;
  agreed_schedule: AgreedSchedule;
  variance: CustodyVariance;
  comparison_summary: string;
  period?: PeriodInfo;
}

interface ParentingTimeCardProps {
  stats: ChildCustodyStats;
  parentAName?: string;
  parentBName?: string;
  parentAColor?: string;
  parentBColor?: string;
  agreementStartDate?: string;
  className?: string;
  onPeriodChange?: (period: string) => void;
  currentPeriod?: string;
}

const PERIOD_OPTIONS = [
  { value: '30_days', label: 'Last 30 days' },
  { value: '90_days', label: 'Last 90 days' },
  { value: 'ytd', label: 'Year to date' },
  { value: 'all_time', label: 'All time' },
];

// Format agreement start date if provided
function formatDate(dateStr: string) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// Individual bar - bar width based on days out of period total
function ParentBarSection({
  name,
  days,
  color,
  periodTotalDays,
}: {
  name: string;
  days: number;
  color: 'sage' | 'slate';
  periodTotalDays: number;
}) {
  // Bar width = days / period total (e.g., 1 day out of 30 = 3.3%)
  // Minimum width of 3% so it's visible with any days at all
  const barWidth = periodTotalDays > 0 ? Math.max((days / periodTotalDays) * 100, days > 0 ? 3 : 0) : 0;
  const colorClasses = color === 'sage' ? 'bg-cg-sage' : 'bg-cg-slate';
  const bgClasses = color === 'sage' ? 'bg-cg-sage-subtle' : 'bg-cg-slate-subtle';

  return (
    <div className="space-y-2">
      {/* Parent name and stats */}
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-foreground truncate">{name}</span>
        <div className="flex items-baseline gap-1.5">
          <span className="text-2xl font-bold text-foreground">{days}</span>
          <span className="text-sm text-muted-foreground">{days === 1 ? 'day' : 'days'}</span>
        </div>
      </div>

      {/* Bar graph - width based on days out of period total */}
      <div
        className={`h-7 ${bgClasses} rounded-lg overflow-hidden relative`}
        role="img"
        aria-label={`${name}: ${days} of ${periodTotalDays} days`}
      >
        <div
          className={`h-full ${colorClasses} rounded-lg transition-all duration-700 ease-out`}
          style={{ width: `${barWidth}%` }}
        />
      </div>
    </div>
  );
}

export default function ParentingTimeCard({
  stats,
  parentAName = 'Parent A',
  parentBName = 'Parent B',
  agreementStartDate,
  className = '',
  onPeriodChange,
  currentPeriod = '30_days',
}: ParentingTimeCardProps) {
  const periodSelectId = useId();

  // Calculate total tracked days
  const totalTrackedDays = stats.parent_a.days + stats.parent_b.days;

  // Total days in the period (e.g., 30 days)
  const periodTotalDays = stats.total_days || 30;

  return (
    <div className={`bg-card rounded-2xl border border-border p-5 ${className}`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <Clock className="h-5 w-5 text-cg-sage" aria-hidden="true" />
          <h3 className="font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Parenting time</h3>
        </div>

        {/* Period Selector */}
        {onPeriodChange && (
          <div className="flex items-center gap-2">
            <label htmlFor={periodSelectId} className="text-sm text-muted-foreground">
              Period
            </label>
            <select
              id={periodSelectId}
              value={currentPeriod}
              onChange={(e) => onPeriodChange(e.target.value)}
              className="min-h-11 text-sm border border-border rounded-lg px-3 py-1.5 bg-background text-foreground focus:ring-2 focus:ring-cg-sage focus:border-cg-sage transition-all"
            >
              {PERIOD_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Parent Bars - Stacked vertically */}
      <div className="space-y-5">
        <ParentBarSection
          name={parentAName}
          days={stats.parent_a.days}
          color="sage"
          periodTotalDays={periodTotalDays}
        />
        <ParentBarSection
          name={parentBName}
          days={stats.parent_b.days}
          color="slate"
          periodTotalDays={periodTotalDays}
        />
      </div>

      {/* Footer - Tracking Info */}
      <div className="mt-5 pt-4 border-t border-border">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">
              {totalTrackedDays} {totalTrackedDays === 1 ? 'day' : 'days'} tracked
              {stats.unknown_days > 0 && (
                <span className="text-cg-amber ml-1">
                  ({stats.unknown_days} not tracked)
                </span>
              )}
            </span>
          </div>
          {agreementStartDate && (
            <span className="text-muted-foreground">
              Since {formatDate(agreementStartDate)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
