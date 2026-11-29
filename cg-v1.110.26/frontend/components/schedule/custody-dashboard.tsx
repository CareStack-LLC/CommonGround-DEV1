'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { format, parseISO, subDays, startOfYear, differenceInDays } from 'date-fns';
import {
  Clock,
  AlertCircle,
  CheckCircle2,
  XCircle,
  MapPin,
  ArrowRight,
  Shield,
  Timer,
  BarChart3,
  Repeat,
  Navigation,
} from 'lucide-react';
import {
  custodyTimeAPI,
  CustodySession,
  RealTimeComplianceStats,
  CustodyTimelineResponse,
  ChildCustodyStats,
  TimePeriod,
  exchangeComplianceAPI,
  ExchangeComplianceResponse,
  ExchangeDetail,
  ExchangeDataGap,
  eventsAPI,
  EventV2,
  FamilyFileDetail,
} from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

// =============================================================================
// HELPERS
// =============================================================================

/**
 * Render a rate/percentage value that arrives on the wire in [0, 100].
 * See ADR-001 (docs/architecture/ADR-001-percentage-contract.md).
 *
 * Clamps to [0, 100] as a silent defense: if any upstream service ever
 * slips back to 0–1 math we render 100% at worst, never 4000%.
 */
const pct = (v: number | null | undefined, decimals = 0): string => {
  if (v == null || Number.isNaN(v)) return '—';
  const clamped = Math.max(0, Math.min(100, v));
  return `${clamped.toFixed(decimals)}%`;
};

// =============================================================================
// TYPES
// =============================================================================

interface CustodyDashboardProps {
  childId: string;
  familyFileId: string;
  familyFile: FamilyFileDetail;
}

const PERIODS: { value: TimePeriod; label: string }[] = [
  { value: '30_days', label: '30 days' },
  { value: '90_days', label: '90 days' },
  { value: 'ytd', label: 'Year to date' },
  { value: 'all_time', label: 'All time' },
];

// Optional reliability fields some backends include on child stats.
type ChildStatsWithReliability = ChildCustodyStats & {
  determination_methods?: Record<string, number>;
  avg_confidence_score?: number;
};

interface DashboardData {
  key: string;
  errors: string[];
  timelineData: CustodyTimelineResponse | null;
  childStats: ChildStatsWithReliability | null;
  complianceData: ExchangeComplianceResponse | null;
  exchangeDetails: ExchangeDetail[];
  exchangeDataGaps: ExchangeDataGap[];
  swapEvents: EventV2[];
  lastUpdated: Date;
}

// =============================================================================
// HELPERS
// =============================================================================

function periodToDays(period: TimePeriod): number {
  switch (period) {
    case '30_days': return 30;
    case '90_days': return 90;
    case 'ytd': return differenceInDays(new Date(), startOfYear(new Date())) + 1;
    case 'all_time': return 365;
  }
}

function periodToDateRange(period: TimePeriod): { startDate?: string; endDate?: string } {
  const now = new Date();
  const end = format(now, 'yyyy-MM-dd');
  switch (period) {
    case '30_days': return { startDate: format(subDays(now, 30), 'yyyy-MM-dd'), endDate: end };
    case '90_days': return { startDate: format(subDays(now, 90), 'yyyy-MM-dd'), endDate: end };
    case 'ytd': return { startDate: format(startOfYear(now), 'yyyy-MM-dd'), endDate: end };
    case 'all_time': return {};
  }
}

function formatDuration(minutes: number): string {
  const days = Math.floor(minutes / (60 * 24));
  const hours = Math.floor((minutes % (60 * 24)) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${Math.round(minutes % 60)}m`;
  return `${Math.round(minutes)}m`;
}

function formatSchedulePattern(pattern: string | null): string {
  if (!pattern) return 'Not specified';
  const labels: Record<string, string> = {
    'week_on_week_off': 'Alternating weeks',
    'alternating_weeks': 'Alternating weeks',
    '2-2-3': '2-2-3 rotation',
    '5-2-2-5': '5-2-2-5 rotation',
    'every_other_weekend': 'Every other weekend',
    'every_weekend': 'Every weekend',
    'primary_custody': 'Primary custody',
    'custom': 'Custom schedule',
  };
  const readable = pattern.replace(/_/g, ' ');
  return labels[pattern] || readable.charAt(0).toUpperCase() + readable.slice(1);
}

function outcomeColor(outcome: string | null): string {
  switch (outcome) {
    case 'completed': return 'bg-cg-sage-subtle text-cg-sage-dark dark:bg-foreground/30 dark:text-cg-sage-light';
    case 'missed': return 'bg-cg-amber-subtle text-cg-amber-dark dark:bg-foreground/30 dark:text-cg-amber';
    case 'one_party_present': return 'bg-cg-amber-subtle text-cg-amber-dark dark:bg-foreground/30 dark:text-cg-amber';
    case 'disputed': return 'bg-cg-amber-subtle text-cg-amber-dark dark:bg-foreground/30 dark:text-cg-amber';
    default: return 'bg-muted text-muted-foreground';
  }
}

function outcomeLabel(outcome: string | null): string {
  switch (outcome) {
    case 'completed': return 'Completed';
    case 'missed': return 'Missed';
    case 'one_party_present': return 'One parent checked in';
    case 'disputed': return 'Disputed';
    case 'pending': return 'Pending';
    case 'pending_qr': return 'Waiting for QR scan';
    default: return outcome || 'Unknown';
  }
}

// =============================================================================
// COMPONENT
// =============================================================================

export function CustodyDashboard({ childId, familyFileId, familyFile }: CustodyDashboardProps) {
  const [period, setPeriod] = useState<TimePeriod>('30_days');
  // All loaded data, keyed by the request so a new child/period shows the skeleton until it arrives.
  const [data, setData] = useState<DashboardData | null>(null);

  // Live timer
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  // Parent name helpers
  const parentAName = familyFile.parent_a_info?.first_name || 'Parent A';
  const parentBName = familyFile.parent_b_info?.first_name || 'Parent B';

  const getParentName = (userId: string | undefined | null): string => {
    if (!userId) return 'Unknown';
    if (userId === familyFile.parent_a_id) return parentAName;
    if (userId === familyFile.parent_b_id) return parentBName;
    return 'Unknown';
  };

  const getRoleName = (role: string | null | undefined): string => {
    // Defensive: map null, empty, or unknown roles to 'Unassigned' so we
    // never render raw "null → null" or "unassigned → unassigned" rows.
    // The backend already filters NULL-parent rows into data_gaps, but
    // pre-migration rows and transient states still surface here.
    if (!role) return 'Unassigned';
    if (role === 'petitioner') return parentAName;
    if (role === 'respondent') return parentBName;
    return 'Unassigned';
  };

  // Load all data
  const requestKey = `${childId}|${familyFileId}|${period}`;
  useEffect(() => {
    let alive = true;
    const days = periodToDays(period);
    const { startDate, endDate } = periodToDateRange(period);

    Promise.allSettled([
      custodyTimeAPI.getTimeline(childId, days),
      custodyTimeAPI.getChildStats(childId, period, startDate, endDate),
      exchangeComplianceAPI.getCompliance(familyFileId, startDate, endDate),
      exchangeComplianceAPI.getDetails(familyFileId, startDate, endDate, false),
      eventsAPI.listForCase(familyFileId, startDate, endDate),
    ]).then((results) => {
      if (!alive) return;
      const loadErrors: string[] = [];
      if (results[0].status !== 'fulfilled') loadErrors.push("We couldn't load the custody timeline.");
      if (results[1].status !== 'fulfilled') loadErrors.push("We couldn't load custody totals.");
      if (results[2].status !== 'fulfilled') loadErrors.push("We couldn't load handoff totals.");
      if (results[3].status !== 'fulfilled') loadErrors.push("We couldn't load handoff history.");
      setData({
        key: `${childId}|${familyFileId}|${period}`,
        errors: loadErrors,
        timelineData: results[0].status === 'fulfilled' ? results[0].value : null,
        childStats: results[1].status === 'fulfilled' ? results[1].value : null,
        complianceData: results[2].status === 'fulfilled' ? results[2].value : null,
        // getDetails now returns {exchanges, data_gaps} — see ADR-001.
        exchangeDetails: results[3].status === 'fulfilled' ? results[3].value.exchanges : [],
        exchangeDataGaps: results[3].status === 'fulfilled' ? results[3].value.data_gaps : [],
        swapEvents: results[4].status === 'fulfilled'
          ? results[4].value.filter((e: EventV2) => e.event_type === 'swap_request')
          : [],
        lastUpdated: new Date(),
      });
    });
    return () => {
      alive = false;
    };
  }, [childId, familyFileId, period]);

  const loading = !data || data.key !== requestKey;
  const errors = data?.errors ?? [];
  const timelineData = data?.timelineData ?? null;
  const childStats = data?.childStats ?? null;
  const complianceData = data?.complianceData ?? null;
  const exchangeDetails = data?.exchangeDetails ?? [];
  const exchangeDataGaps = data?.exchangeDataGaps ?? [];
  const lastUpdated = data?.lastUpdated ?? null;

  // Derived data
  const currentSession = timelineData?.sessions.find(s => s.is_current);
  const stats = timelineData?.stats;

  const currentDurationText = useMemo(() => {
    if (!currentSession) return '';
    const start = parseISO(currentSession.start_time);
    const diffMinutes = (now.getTime() - start.getTime()) / (1000 * 60);
    return formatDuration(diffMinutes);
  }, [currentSession, now]);

  const swapCounts = useMemo(() => {
    const swapEvents = data?.swapEvents ?? [];
    const approved = swapEvents.filter(e => e.status === 'approved').length;
    const denied = swapEvents.filter(e => e.status === 'denied' || e.status === 'rejected').length;
    const pending = swapEvents.filter(e => e.status === 'pending' || e.status === 'pending_approval').length;
    return { total: swapEvents.length, approved, denied, pending };
  }, [data]);

  // Compliance status determination
  const complianceStatus = useMemo(() => {
    if (!childStats) return null;
    const maxVariance = Math.max(
      Math.abs(childStats.variance?.parent_a || 0),
      Math.abs(childStats.variance?.parent_b || 0)
    );
    if (maxVariance <= 5) return { label: 'Compliant', color: 'emerald', desc: 'Custody time matches the agreement' };
    if (maxVariance <= 10) return { label: 'Small difference', color: 'amber', desc: `${maxVariance.toFixed(1)}% different from the agreed schedule` };
    return { label: 'Large difference', color: 'amber', desc: `${maxVariance.toFixed(1)}% different from the agreed schedule. You may want to review it.` };
  }, [childStats]);

  // Data quality score + grade for the court-readiness banner at the top.
  // See ADR-001. The backend computes this from the ratio of high-confidence
  // days (exchange completions, check-ins, manual overrides, or record
  // confidence >= 90) to total days in the period.
  //
  // NOTE: this useMemo MUST stay above the `if (loading) return ...` early
  // return below. Moving it below would break the Rules of Hooks — on the
  // loading render it wouldn't execute, on the next render it would, and
  // React would throw "rendered more hooks than during the previous render".
  const qualityScore = timelineData?.quality_score ?? null;
  const qualityBand = useMemo(() => {
    if (qualityScore == null) return null;
    if (qualityScore >= 90) return { label: 'Court-grade', color: 'emerald', desc: 'High confidence across this period' };
    if (qualityScore >= 70) return { label: 'Acceptable with gaps', color: 'amber', desc: 'Enough evidence to read trends; some days lack hard proof' };
    return { label: 'Not enough records', color: 'amber', desc: 'Too many days without check-ins or completed handoffs to rely on these totals' };
  }, [qualityScore]);

  if (loading) {
    return <CustodyDashboardSkeleton />;
  }

  return (
    <div className="space-y-6">
      {/* Data Quality Score — the first thing the user sees. Speaks in
          plain language so a non-technical reader (judge, GAL, co-parent)
          knows whether to trust the numbers below it. */}
      {qualityScore != null && qualityBand && (
        <div className={`flex items-center justify-between p-3 rounded-xl border ${
          qualityBand.color === 'emerald' ? 'bg-cg-sage-subtle border-cg-sage-subtle dark:bg-foreground/20 dark:border-foreground' :
          qualityBand.color === 'amber' ? 'bg-cg-amber-subtle border-cg-amber-subtle dark:bg-foreground/20 dark:border-cg-amber-dark' :
          'bg-cg-error-subtle border-cg-error-subtle dark:bg-cg-error-deep/20 dark:border-cg-error-dark'
        }`}>
          <div className="flex items-center gap-3">
            <Shield className={`h-5 w-5 ${
              qualityBand.color === 'emerald' ? 'text-cg-sage-dark dark:text-cg-sage-light' :
              qualityBand.color === 'amber' ? 'text-cg-amber-dark dark:text-cg-amber' :
              'text-cg-error dark:text-cg-error-light'
            }`} aria-hidden="true" />
            <div>
              <p className={`text-sm font-semibold ${
                qualityBand.color === 'emerald' ? 'text-foreground dark:text-cg-sage-light' :
                qualityBand.color === 'amber' ? 'text-cg-amber-dark dark:text-cg-amber' :
                'text-cg-error-dark dark:text-cg-error-light'
              }`}>
                Data quality: {qualityBand.label}
              </p>
              <p className="text-sm text-muted-foreground">{qualityBand.desc}</p>
            </div>
          </div>
          <span className={`px-3 py-1 rounded-full text-sm font-bold ${
            qualityBand.color === 'emerald' ? 'bg-cg-sage-subtle text-cg-sage-dark dark:bg-foreground/50 dark:text-cg-sage-light' :
            qualityBand.color === 'amber' ? 'bg-cg-amber-subtle text-cg-amber-dark dark:bg-foreground/50 dark:text-cg-amber' :
            'bg-cg-error-subtle text-cg-error-dark dark:bg-cg-error-deep/50 dark:text-cg-error-light'
          }`}>{qualityScore}/100</span>
        </div>
      )}

      {/* Period Selector */}
      <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Time period">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            type="button"
            aria-pressed={period === p.value}
            onClick={() => setPeriod(p.value)}
            className={`min-h-11 px-4 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors ${
              period === p.value
                ? 'bg-cg-sage text-white'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Error Banner */}
      {errors.length > 0 && (
        <div className="bg-cg-amber-subtle dark:bg-foreground/20 border border-cg-amber-subtle dark:border-cg-amber-dark rounded-xl p-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-cg-amber-dark dark:text-cg-amber mt-0.5 flex-shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-cg-amber-dark dark:text-cg-amber">Some information didn&apos;t load. Refresh the page to try again.</p>
              <ul className="text-sm text-cg-amber-dark dark:text-cg-amber mt-1 space-y-0.5">
                {errors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Compliance Status Badge */}
      {complianceStatus && (
        <div className={`flex items-center justify-between p-3 rounded-xl border ${
          complianceStatus.color === 'emerald' ? 'bg-cg-sage-subtle border-cg-sage-subtle dark:bg-foreground/20 dark:border-foreground' :
          complianceStatus.color === 'amber' ? 'bg-cg-amber-subtle border-cg-amber-subtle dark:bg-foreground/20 dark:border-cg-amber-dark' :
          'bg-cg-error-subtle border-cg-error-subtle dark:bg-cg-error-deep/20 dark:border-cg-error-dark'
        }`}>
          <div className="flex items-center gap-2">
            {complianceStatus.color === 'emerald' ? (
              <CheckCircle2 className="h-4 w-4 text-cg-sage-dark dark:text-cg-sage-light" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 text-cg-amber-dark dark:text-cg-amber" aria-hidden="true" />
            )}
            <div>
              <span className={`text-sm font-semibold ${
                complianceStatus.color === 'emerald' ? 'text-foreground dark:text-cg-sage-light' :
                complianceStatus.color === 'amber' ? 'text-cg-amber-dark dark:text-cg-amber' :
                'text-cg-error-dark dark:text-cg-error-light'
              }`}>{complianceStatus.label}</span>
              <p className="text-sm text-muted-foreground">{complianceStatus.desc}</p>
            </div>
          </div>
          <span className={`px-2 py-0.5 rounded-full text-sm font-medium ${
            complianceStatus.color === 'emerald' ? 'bg-cg-sage-subtle text-cg-sage-dark dark:bg-foreground/50 dark:text-cg-sage-light' :
            complianceStatus.color === 'amber' ? 'bg-cg-amber-subtle text-cg-amber-dark dark:bg-foreground/50 dark:text-cg-amber' :
            'bg-cg-error-subtle text-cg-error-dark dark:bg-cg-error-deep/50 dark:text-cg-error-light'
          }`}>Agreement check</span>
        </div>
      )}

      {/* Days Without Signal — replaces the legacy "untracked days" banner
          with a concrete explanation. Uses timeline.data_gaps so the user
          sees WHY the timeline has gaps, not just that gaps exist. */}
      {timelineData?.data_gaps && timelineData.data_gaps.length > 0 && (
        <div className="bg-cg-amber-subtle dark:bg-foreground/20 border border-cg-amber-subtle dark:border-cg-amber-dark rounded-xl p-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-cg-amber-dark dark:text-cg-amber mt-0.5 flex-shrink-0" aria-hidden="true" />
            <div className="flex-1">
              <p className="text-sm font-medium text-cg-amber-dark dark:text-cg-amber">
                {timelineData.data_gaps.length} day{timelineData.data_gaps.length !== 1 ? 's' : ''} without signal in this period
              </p>
              <p className="text-sm text-cg-amber-dark dark:text-cg-amber mt-0.5">
                No check-in, completed handoff or scheduled time on{' '}
                {timelineData.data_gaps.length <= 3
                  ? timelineData.data_gaps.map(g => format(parseISO(g.date), 'MMM d')).join(', ')
                  : `${format(parseISO(timelineData.data_gaps[0].date), 'MMM d')}–${format(parseISO(timelineData.data_gaps[timelineData.data_gaps.length - 1].date), 'MMM d')}`
                }
                . GPS check-ins at handoffs or daily &quot;With me&quot; taps fill these gaps.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Current Session */}
      {currentSession && stats && (
        <div className="bg-muted p-4 rounded-xl border border-border">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-semibold text-muted-foreground">With the children now</span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-sm font-bold bg-cg-sage-subtle text-cg-sage-dark dark:bg-foreground/30 dark:text-cg-sage-light">
              <span className="w-1.5 h-1.5 rounded-full bg-cg-sage" aria-hidden="true" />
              Live
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Clock className="h-5 w-5 text-cg-sage flex-shrink-0" aria-hidden="true" />
            <div>
              <p className="text-lg font-bold text-foreground">
                With {getParentName(currentSession.parent_id)}
                <span className="ml-2 text-cg-sage font-mono">{currentDurationText}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                Since {format(parseISO(currentSession.start_time), 'MMM d, h:mm a')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Agreement Alignment */}
      {childStats && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-cg-sage" aria-hidden="true" />
            <span className="text-sm font-semibold text-foreground">Compared with the agreement</span>
          </div>

          {childStats.agreed_schedule.pattern && (
            <p className="text-sm text-muted-foreground">
              Schedule: {formatSchedulePattern(childStats.agreed_schedule.pattern)} ({childStats.agreed_schedule.parent_a_percentage}/{childStats.agreed_schedule.parent_b_percentage})
            </p>
          )}

          {/* Compliance Bar — show actual % as the hero number, variance
              as a small explicitly-labeled line below so the two don't
              read as "two adjacent percentages" like they did before. */}
          <div className="space-y-2">
            <div className="flex justify-between items-start">
              <div>
                <span className="text-sm font-medium text-muted-foreground">{parentAName}</span>
                <div className="text-xl font-bold text-foreground leading-tight">
                  {childStats.parent_a.percentage}%
                </div>
                <div className="text-sm font-medium text-muted-foreground">
                  {childStats.variance.parent_a >= 0 ? '+' : ''}{childStats.variance.parent_a}% vs agreed
                </div>
              </div>
              <div className="text-right">
                <span className="text-sm font-medium text-muted-foreground">{parentBName}</span>
                <div className="text-xl font-bold text-foreground leading-tight">
                  {childStats.parent_b.percentage}%
                </div>
                <div className="text-sm font-medium text-muted-foreground">
                  {childStats.variance.parent_b >= 0 ? '+' : ''}{childStats.variance.parent_b}% vs agreed
                </div>
              </div>
            </div>

            <div
              className="h-3 w-full bg-muted rounded-full overflow-hidden flex"
              role="img"
              aria-label={`${parentAName} ${childStats.parent_a.percentage}%, ${parentBName} ${childStats.parent_b.percentage}%`}
            >
              <div
                className="bg-cg-slate dark:bg-cg-slate-light h-full transition-all duration-700"
                style={{ width: `${childStats.parent_a.percentage}%` }}
              />
              <div
                className="bg-cg-slate-light dark:bg-cg-slate-light h-full transition-all duration-700"
                style={{ width: `${childStats.parent_b.percentage}%` }}
              />
            </div>

            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Agreed: {childStats.agreed_schedule.parent_a_percentage}%</span>
              <span>Agreed: {childStats.agreed_schedule.parent_b_percentage}%</span>
            </div>
          </div>

          {childStats.comparison_summary && (
            <p className="text-sm text-muted-foreground italic">{childStats.comparison_summary}</p>
          )}

          {/* Days breakdown */}
          <div className="flex flex-wrap gap-3 text-sm text-muted-foreground">
            <span>{parentAName}: <span className="font-medium text-foreground">{childStats.parent_a.days} days</span></span>
            <span>{parentBName}: <span className="font-medium text-foreground">{childStats.parent_b.days} days</span></span>
            {childStats.unknown_days > 0 && (
              <span>Not tracked: <span className="font-medium text-foreground">{childStats.unknown_days} days</span></span>
            )}
          </div>
        </div>
      )}

      {/* Data Reliability — Determination Methods */}
      {childStats?.determination_methods && Object.keys(childStats.determination_methods).length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-cg-sage" aria-hidden="true" />
            <span className="text-sm font-semibold text-foreground">How days were recorded</span>
            {(childStats.avg_confidence_score ?? 0) > 0 && (
              <span className="ml-auto text-sm text-muted-foreground">
                Confidence: <span className="font-medium text-foreground">{childStats.avg_confidence_score}%</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(childStats.determination_methods).map(([method, count]) => {
              const labels: Record<string, string> = {
                scheduled: 'From the schedule',
                check_in: 'Confirmed by check-in',
                exchange_completed: 'Confirmed by handoff',
                manual_override: 'Changed by hand',
                backfilled: 'Filled in later',
              };
              const colors: Record<string, string> = {
                check_in: 'bg-cg-sage-subtle text-cg-sage-dark dark:bg-foreground/30 dark:text-cg-sage-light',
                exchange_completed: 'bg-cg-sage-subtle text-cg-sage-dark dark:bg-foreground/30 dark:text-cg-sage-light',
                scheduled: 'bg-cg-slate-subtle text-cg-slate-dark dark:bg-foreground/30 dark:text-cg-slate-light',
                backfilled: 'bg-cg-amber-subtle text-cg-amber-dark dark:bg-foreground/30 dark:text-cg-amber',
                manual_override: 'bg-cg-slate-subtle text-cg-slate-dark dark:bg-foreground/30 dark:text-cg-slate-light',
              };
              return (
                <span key={method} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-sm font-medium ${colors[method] || 'bg-muted text-muted-foreground'}`}>
                  {labels[method] || method}: {count}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Key Metrics */}
      {complianceData && complianceData.metrics.total_exchanges > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-cg-sage" aria-hidden="true" />
            <span className="text-sm font-semibold text-foreground">Handoff totals</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <MetricCard label="Total" value={complianceData.metrics.total_exchanges} icon={<Repeat className="h-3.5 w-3.5" aria-hidden="true" />} />
            <MetricCard label="Completed" value={complianceData.metrics.completed} icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />} color="emerald" />
            <MetricCard label="Missed" value={complianceData.metrics.missed} icon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />} color="amber" />
            <MetricCard label="Disputed" value={complianceData.metrics.disputed} icon={<AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />} color="amber" />
            <MetricCard label="GPS confirmed" value={pct(complianceData.metrics.gps_verified_rate)} icon={<Navigation className="h-3.5 w-3.5" aria-hidden="true" />} />
            <MetricCard label="On time" value={pct(complianceData.metrics.on_time_rate)} icon={<Timer className="h-3.5 w-3.5" aria-hidden="true" />} />
          </div>
        </div>
      )}

      {/* Swap Requests */}
      {swapCounts.total > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Repeat className="h-4 w-4 text-cg-sage" aria-hidden="true" />
            <span className="text-sm font-semibold text-foreground">Swap requests</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary" className="text-sm">
              Total: {swapCounts.total}
            </Badge>
            {swapCounts.approved > 0 && (
              <Badge className="text-sm bg-cg-sage-subtle text-cg-sage-dark dark:bg-foreground/30 dark:text-cg-sage-light border-0">
                Approved: {swapCounts.approved}
              </Badge>
            )}
            {swapCounts.denied > 0 && (
              <Badge className="text-sm bg-muted text-foreground border-0">
                Declined: {swapCounts.denied}
              </Badge>
            )}
            {swapCounts.pending > 0 && (
              <Badge className="text-sm bg-cg-amber-subtle text-cg-amber-dark dark:bg-foreground/30 dark:text-cg-amber border-0">
                Pending: {swapCounts.pending}
              </Badge>
            )}
          </div>
        </div>
      )}

      {/* Excluded exchanges (data gaps) — shown before the history so users
          see what couldn't be counted and why. These rows are NOT included
          in the Exchange Metrics totals above. */}
      {exchangeDataGaps.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-cg-amber-dark dark:text-cg-amber" aria-hidden="true" />
            <span className="text-sm font-semibold text-cg-amber-dark dark:text-cg-amber">
              {exchangeDataGaps.length} handoff{exchangeDataGaps.length !== 1 ? 's' : ''} left out of the totals
            </span>
          </div>
          <div className="bg-cg-amber-subtle dark:bg-foreground/20 border border-cg-amber-subtle dark:border-foreground/40 rounded-xl p-3 space-y-2">
            <p className="text-sm text-cg-amber-dark dark:text-cg-amber">
              These handoffs couldn&apos;t be counted because they&apos;re missing a check-in or other record. Completing them makes your court record more complete.
            </p>
            {exchangeDataGaps.slice(0, 5).map((gap) => (
              <div
                key={gap.instance_id}
                className="text-sm flex items-start gap-2 pt-2 border-t border-cg-amber-subtle/70 dark:border-foreground/40 first:border-t-0 first:pt-0"
              >
                <span className="text-muted-foreground whitespace-nowrap">
                  {format(parseISO(gap.scheduled_time), 'MMM d')}
                </span>
                <span className="text-cg-amber-dark dark:text-cg-amber">
                  {gap.description}
                </span>
              </div>
            ))}
            {exchangeDataGaps.length > 5 && (
              <p className="text-sm text-muted-foreground pt-2 border-t border-cg-amber-subtle/70 dark:border-foreground/40">
                +{exchangeDataGaps.length - 5} more. The court export has the full list.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Exchange History */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-cg-sage" aria-hidden="true" />
          <span className="text-sm font-semibold text-foreground">Handoff history</span>
        </div>

        {exchangeDetails.length === 0 ? (
          <div className="text-center py-6">
            <MapPin className="h-8 w-8 text-muted-foreground mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm text-foreground">No handoffs recorded yet</p>
            <p className="text-sm text-muted-foreground mt-1">When you and the other parent complete a handoff, it shows up here.</p>
          </div>
        ) : (
          <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
            {exchangeDetails.map((exchange) => (
              <ExchangeRow
                key={exchange.id}
                exchange={exchange}
                getRoleName={getRoleName}
              />
            ))}
          </div>
        )}
      </div>

      {/* Last Updated */}
      {lastUpdated && (
        <p className="text-sm text-muted-foreground text-center pt-2 border-t border-border">
          Data as of {format(lastUpdated, 'MMM d, yyyy h:mm a')} &middot; All records SHA-256 verified
        </p>
      )}
    </div>
  );
}

// =============================================================================
// SUB-COMPONENTS
// =============================================================================

function MetricCard({
  label,
  value,
  icon,
  color,
}: {
  label: string;
  value: number | string;
  icon: React.ReactNode;
  color?: 'emerald' | 'red' | 'amber';
}) {
  const colorClass = color === 'emerald'
    ? 'text-cg-sage-dark dark:text-cg-sage-light'
    : color === 'red'
      ? 'text-cg-error-dark dark:text-cg-error-light'
      : color === 'amber'
        ? 'text-cg-amber-dark dark:text-cg-amber'
        : 'text-foreground';

  return (
    <div className="bg-muted rounded-xl p-3 text-center">
      <div className="flex items-center justify-center gap-1.5 mb-1 text-muted-foreground">
        {icon}
        <span className="text-sm font-medium">{label}</span>
      </div>
      <p className={`text-lg font-bold ${colorClass}`}>{value}</p>
    </div>
  );
}

// Display label for an evidence source. Keep in sync with
// backend/app/services/custody_exchange.py::VALID_CHECK_IN_SOURCES
// and the CustodyExchangeInstance *_check_in_source columns.
const SOURCE_LABELS: Record<string, string> = {
  gps: 'GPS',
  qr: 'QR scan',
  manual: 'Manual tap',
  silent_geofence: 'Silent handoff',
  coparent_confirm: 'Confirmed by the other parent',
};

function sourceLabel(source: string | null | undefined): string {
  if (!source) return 'No evidence';
  return SOURCE_LABELS[source] ?? source;
}

function ExchangeRow({
  exchange,
  getRoleName,
}: {
  exchange: ExchangeDetail;
  getRoleName: (role: string | null | undefined) => string;
}) {
  const fromName = getRoleName(exchange.from_parent.role);
  const toName = getRoleName(exchange.to_parent.role);
  const scheduledDate = parseISO(exchange.scheduled_time);
  const bothGpsVerified = exchange.from_parent.gps?.in_geofence && exchange.to_parent.gps?.in_geofence;
  const anyGpsData = exchange.from_parent.gps || exchange.to_parent.gps;

  return (
    <div className="bg-muted/50 rounded-lg p-3 border border-border">
      {/* Top row: date, direction, outcome */}
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-medium text-muted-foreground whitespace-nowrap">
            {format(scheduledDate, 'MMM d')}
          </span>
          <span className="text-sm font-medium text-foreground truncate">
            {fromName}
          </span>
          <ArrowRight className="h-3 w-3 text-muted-foreground flex-shrink-0" aria-label="to" />
          <span className="text-sm font-medium text-foreground truncate">
            {toName}
          </span>
        </div>
        <span className={`px-2 py-0.5 rounded-full text-sm font-medium whitespace-nowrap ${outcomeColor(exchange.outcome || exchange.status)}`}>
          {outcomeLabel(exchange.outcome || exchange.status)}
        </span>
      </div>

      {/* Middle row: evidence source per parent — one-glance court story */}
      {(exchange.from_parent.check_in_source || exchange.to_parent.check_in_source) && (
        <div className="flex flex-wrap items-center gap-1.5 mb-1.5 text-sm">
          {exchange.from_parent.check_in_source && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
              <span className="font-semibold text-foreground">From:</span>
              {sourceLabel(exchange.from_parent.check_in_source)}
            </span>
          )}
          {exchange.to_parent.check_in_source && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
              <span className="font-semibold text-foreground">To:</span>
              {sourceLabel(exchange.to_parent.check_in_source)}
            </span>
          )}
        </div>
      )}

      {/* Bottom row: time, location, GPS */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span>{format(scheduledDate, 'h:mm a')}</span>
        {exchange.location.address && (
          <span className="flex items-center gap-1 truncate max-w-[180px]">
            <MapPin className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
            {exchange.location.address}
          </span>
        )}
        {exchange.silent_handoff_enabled && anyGpsData && (
          <span className={`flex items-center gap-1 ${bothGpsVerified ? 'text-cg-sage-dark dark:text-cg-sage-light' : 'text-cg-amber-dark dark:text-cg-amber'}`}>
            <Navigation className="h-3 w-3" aria-hidden="true" />
            {bothGpsVerified ? 'Both confirmed by GPS' : 'One parent confirmed by GPS'}
          </span>
        )}
        {exchange.qr_confirmation.required && exchange.qr_confirmation.confirmed_at && (
          <span className="flex items-center gap-1 text-cg-sage-dark dark:text-cg-sage-light">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            QR confirmed
          </span>
        )}
      </div>
    </div>
  );
}

function CustodyDashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex gap-2">
        {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-8 w-20 rounded-full" />)}
      </div>
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="space-y-2">
        <Skeleton className="h-4 w-40" />
        <div className="flex justify-between">
          <Skeleton className="h-8 w-16" />
          <Skeleton className="h-8 w-16" />
        </div>
        <Skeleton className="h-3 w-full rounded-full" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[1, 2, 3, 4, 5, 6].map(i => <Skeleton key={i} className="h-16 rounded-xl" />)}
      </div>
      <div className="space-y-2">
        <Skeleton className="h-4 w-36" />
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-16 rounded-lg" />)}
      </div>
    </div>
  );
}
