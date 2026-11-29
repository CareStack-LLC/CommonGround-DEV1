'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Flag,
  MessageSquareText,
  PauseCircle,
  PlayCircle,
  ShieldAlert,
  ShieldCheck,
  StopCircle,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import { Button } from '@/components/ui/button';
import { useFamilyFeatures } from '@/hooks/use-family-features';
import {
  formatDateTime,
  outcomeLabel,
  sessionStatusLabel,
  supervisionAPI,
  TIMELINE_LABELS,
  type SupervisionReport,
} from '@/lib/supervision-api';
import { SupervisionLimitsNote } from '@/components/supervision/supervision-notices';

const TIMELINE_ICONS: Record<string, LucideIcon> = {
  consent: ShieldCheck,
  transcript: MessageSquareText,
  flag: Flag,
  warning: AlertTriangle,
  pause: PauseCircle,
  resume: PlayCircle,
  end: StopCircle,
  gap: WifiOff,
};

/**
 * One supervised visit's report (flag: supervised_visits).
 * Route: /supervision/[sessionId] (the report notification links here).
 */
function SupervisionReportView() {
  const params = useParams();
  const sessionId = params.sessionId as string;
  const { user } = useAuth();
  const [report, setReport] = useState<SupervisionReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [reloadKey, setReloadKey] = useState(0);
  const load = () => {
    setError(null);
    setReloadKey((k) => k + 1);
  };

  useEffect(() => {
    let alive = true;
    supervisionAPI
      .getReport(sessionId)
      .then((r) => {
        if (alive) setReport(r);
      })
      .catch(() => {
        if (alive) setError("We couldn't load this visit report. Check your connection and try again.");
      });
    return () => {
      alive = false;
    };
  }, [sessionId, reloadKey]);

  const features = useFamilyFeatures(report?.family_file_id);
  const enabled = features.isOn('supervised_visits');

  const backHref = report
    ? `/family-files/${report.family_file_id}/supervision${report.child_id ? `?child=${report.child_id}` : ''}`
    : '/family-files';

  const warnings = report?.timeline.filter((e) => e.kind === 'warning').length ?? 0;
  const pauses = report?.timeline.filter((e) => e.kind === 'pause').length ?? 0;
  const gaps = report?.timeline.filter((e) => e.kind === 'gap').length ?? 0;

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <Navigation />
      <PageContainer background="transparent" narrow>
        <Link
          href={backHref}
          className="mb-4 inline-flex min-h-[44px] items-center gap-1 text-base text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          Supervised visits
        </Link>
        <h1 className="text-3xl text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
          Supervised visit report
        </h1>

        {error ? (
          <div role="alert" className="mt-6 flex items-start gap-3 rounded-2xl border border-border bg-cg-error-subtle p-4">
            <XCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-cg-error" aria-hidden="true" />
            <div className="space-y-2">
              <p className="font-medium text-foreground">{error}</p>
              <Button variant="outline" className="min-h-[44px]" onClick={load}>
                Try again
              </Button>
            </div>
          </div>
        ) : !report || features.loading ? (
          <p role="status" className="mt-6 text-base text-muted-foreground">
            Loading the visit report…
          </p>
        ) : !enabled ? (
          <p className="mt-6 rounded-2xl border border-border bg-card p-6 text-base text-foreground">
            Supervised visits aren&apos;t turned on for this family.
          </p>
        ) : (
          <div className="mt-6 space-y-8">
            {/* Summary */}
            <section aria-labelledby="summary-heading" className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <h2 id="summary-heading" className="text-xl font-semibold text-foreground">
                Summary
              </h2>
              <p className="text-lg font-semibold text-foreground">
                {report.status === 'ended' ? outcomeLabel(report.outcome) : sessionStatusLabel(report)}
              </p>
              <dl className="grid grid-cols-1 gap-4 text-base sm:grid-cols-2">
                <Item label="Supervised parent">
                  {report.supervised_parent_id === user?.id ? 'You' : 'The other parent'}
                </Item>
                <Item label="Started">{formatDateTime(report.started_at)}</Item>
                <Item label="Ended">{report.ended_at ? formatDateTime(report.ended_at) : 'Still going'}</Item>
                <Item label="Length">
                  <span className="font-mono tabular-nums">{report.duration_minutes}</span> of{' '}
                  <span className="font-mono tabular-nums">{report.max_duration_minutes}</span> minutes allowed
                </Item>
                <Item label="Rules flagged">
                  <span className="font-mono tabular-nums">{report.flags.length}</span>
                </Item>
                <Item label="Private warnings">
                  <span className="font-mono tabular-nums">{warnings}</span>
                </Item>
                <Item label="Pauses">
                  <span className="font-mono tabular-nums">{pauses}</span>
                </Item>
                <Item label="Audio gaps">
                  <span className="font-mono tabular-nums">{gaps}</span>
                </Item>
              </dl>
            </section>

            {/* Integrity */}
            <section aria-labelledby="integrity-heading" className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <h2 id="integrity-heading" className="text-xl font-semibold text-foreground">
                Is this record intact?
              </h2>
              {report.integrity.chain_valid ? (
                <p className="flex items-start gap-2 text-base text-foreground">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 flex-shrink-0 text-cg-sage" aria-hidden="true" />
                  <span>
                    <span className="font-semibold">Yes, intact.</span> All{' '}
                    <span className="font-mono tabular-nums">{report.integrity.events}</span> entries still match
                    the checks made when they were written. Nothing has been changed or removed since.
                  </span>
                </p>
              ) : (
                <p className="flex items-start gap-2 text-base text-foreground">
                  <ShieldAlert className="mt-0.5 h-5 w-5 flex-shrink-0 text-cg-error" aria-hidden="true" />
                  <span>
                    <span className="font-semibold">No, this record doesn&apos;t match its checks.</span> An entry
                    may have been changed or removed after it was written. Contact support before relying on
                    this report.
                  </span>
                </p>
              )}
              <p className="text-sm text-muted-foreground">
                Each entry is linked to the one before it, so any later edit breaks the chain. Final check
                code:{' '}
                <code className="break-all font-mono text-xs text-foreground">{report.integrity.final_hash}</code>
              </p>
              <p className="text-sm text-muted-foreground">{report.assurance.note}</p>
            </section>

            <SupervisionLimitsNote />

            {/* Timeline */}
            <section aria-labelledby="timeline-heading" className="space-y-3">
              <h2 id="timeline-heading" className="text-xl font-semibold text-foreground">
                Timeline
              </h2>
              {report.timeline.length === 0 ? (
                <p className="text-base text-muted-foreground">Nothing was recorded for this visit.</p>
              ) : (
                <ol className="space-y-2">
                  {report.timeline.map((e) => {
                    const Icon = TIMELINE_ICONS[e.kind] ?? MessageSquareText;
                    const flag = e.kind === 'flag' ? report.flags.find((f) => f.at === e.at) : undefined;
                    return (
                      <li key={e.seq} className="flex gap-3 rounded-xl border border-border bg-card p-3">
                        <Icon className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-muted-foreground">
                            <time dateTime={e.at}>{formatDateTime(e.at)}</time>
                          </p>
                          <p className="font-semibold text-foreground">{TIMELINE_LABELS[e.kind] ?? e.kind}</p>
                          {e.text && (
                            <p className="break-words text-base text-foreground">
                              {e.kind === 'transcript' || e.kind === 'flag' ? <>&ldquo;{e.text}&rdquo;</> : e.text}
                            </p>
                          )}
                          {flag && (flag.reason || flag.rule) && (
                            <p className="text-sm text-muted-foreground">
                              {flag.reason || flag.rule}
                              {flag.strike ? ` (flag ${flag.strike} of 3)` : ''}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
              <p className="text-sm text-muted-foreground">
                &ldquo;Said&rdquo; lines are automatic transcripts of the supervised parent&apos;s microphone and
                may contain mistakes.
              </p>
            </section>
          </div>
        )}
      </PageContainer>
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm font-semibold text-muted-foreground">{label}</dt>
      <dd className="text-foreground">{children}</dd>
    </div>
  );
}

export default function SupervisionReportPage() {
  return (
    <ProtectedRoute>
      <SupervisionReportView />
    </ProtectedRoute>
  );
}
