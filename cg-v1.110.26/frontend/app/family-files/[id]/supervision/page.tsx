'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Hourglass,
  PauseCircle,
  PlayCircle,
  ShieldCheck,
  ShieldOff,
  XCircle,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { familyFilesAPI, type FamilyFileDetail } from '@/lib/api';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useFamilyFeatures } from '@/hooks/use-family-features';
import {
  formatDateTime,
  formatWindow,
  sessionStatusLabel,
  sourceLabel,
  supervisionAPI,
  type SupervisedSessionSummary,
  type SupervisionProfile,
} from '@/lib/supervision-api';
import { SupervisionRulesDialog } from '@/components/supervision/supervision-rules-dialog';
import { SupervisionConsentDisclosure, SupervisionLimitsNote } from '@/components/supervision/supervision-notices';

/**
 * Supervised visits, parent side (flag: supervised_visits).
 * Route: /family-files/[id]/supervision[?child=<childId>]
 * Rules are per supervised parent and cover every KidSpace call with the
 * family's children; `?child=` narrows the report list to one child.
 */
function SupervisionSettings() {
  const params = useParams();
  const search = useSearchParams();
  const familyFileId = params.id as string;
  const childId = search.get('child');
  const { user } = useAuth();
  const features = useFamilyFeatures(familyFileId);

  const [family, setFamily] = useState<FamilyFileDetail | null>(null);
  const [profiles, setProfiles] = useState<SupervisionProfile[] | null>(null);
  const [sessions, setSessions] = useState<SupervisedSessionSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [confirmOff, setConfirmOff] = useState<SupervisionProfile | null>(null);

  const enabled = features.isOn('supervised_visits');

  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(() => {
    setLoadError(null);
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    Promise.all([
      familyFilesAPI.get(familyFileId),
      supervisionAPI.listProfiles(familyFileId),
      supervisionAPI.listSessions(familyFileId, childId),
    ])
      .then(([fam, profs, sess]) => {
        if (!alive) return;
        setFamily(fam);
        setProfiles(profs);
        setSessions(sess);
      })
      .catch(() => {
        if (alive) setLoadError("We couldn't load supervised visits. Check your connection and try again.");
      });
    return () => {
      alive = false;
    };
  }, [enabled, familyFileId, childId, reloadKey]);

  const child = childId ? family?.children?.find((c) => c.id === childId) : null;
  const childName = child ? child.preferred_name || child.first_name : null;
  const backHref = childId
    ? `/family-files/${familyFileId}/children/${childId}`
    : `/family-files/${familyFileId}/kidcoms/settings`;
  const backLabel = childName ? `Back to ${childName}` : 'Back to KidSpace settings';

  const me = user?.id;
  const who = (p: SupervisionProfile) => (p.supervised_parent_id === me ? 'You' : 'The other parent');
  const whose = (p: SupervisionProfile) => (p.supervised_parent_id === me ? 'your' : "the other parent's");

  const active = (profiles ?? []).filter((p) => p.status === 'active');
  const pending = (profiles ?? []).filter((p) => p.status === 'pending');

  async function act(id: string, fn: () => Promise<unknown>, done: string) {
    setActionError(null);
    setNotice(null);
    setBusy(id);
    try {
      await fn();
      setNotice(done);
      load();
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : 'Check your connection and try again.';
      setActionError(`That didn't go through. ${msg}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <Navigation />
      <PageContainer background="transparent" narrow>
        <Link
          href={backHref}
          className="mb-4 inline-flex min-h-[44px] items-center gap-1 text-base text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          {backLabel}
        </Link>

        <h1 className="text-3xl text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
          Supervised visits
        </h1>
        {family && (
          <p className="mt-1 text-base text-muted-foreground">
            {family.title}
            {childName ? ` · ${childName}` : ''}
          </p>
        )}

        {features.loading ? (
          <p className="mt-8 text-base text-muted-foreground" role="status">
            Loading supervised visits…
          </p>
        ) : !enabled ? (
          <div className="mt-8 rounded-2xl border border-border bg-card p-6">
            <p className="text-base text-foreground">Supervised visits aren&apos;t turned on for this family yet.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              When they are, you can set visit rules and read visit reports here.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-8">
            <SupervisionLimitsNote />

            {loadError && (
              <div role="alert" className="flex items-start gap-3 rounded-2xl border border-border bg-cg-error-subtle p-4">
                <XCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-cg-error" aria-hidden="true" />
                <div className="space-y-2">
                  <p className="font-medium text-foreground">{loadError}</p>
                  <Button variant="outline" className="min-h-[44px]" onClick={load}>
                    Try again
                  </Button>
                </div>
              </div>
            )}
            {actionError && (
              <p role="alert" className="flex items-start gap-2 text-base font-medium text-cg-error">
                <XCircle className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
                {actionError}
              </p>
            )}
            {notice && (
              <p role="status" className="flex items-start gap-2 rounded-2xl bg-cg-sage-subtle p-4 font-medium text-foreground">
                <CheckCircle2 className="mt-0.5 h-5 w-5 flex-shrink-0 text-cg-sage" aria-hidden="true" />
                {notice}
              </p>
            )}

            {/* Current rules */}
            <section aria-labelledby="rules-heading" className="space-y-4">
              <h2 id="rules-heading" className="text-xl font-semibold text-foreground">
                Current rules
              </h2>
              {profiles === null && !loadError ? (
                <p role="status" className="text-base text-muted-foreground">Loading the rules…</p>
              ) : active.length === 0 ? (
                <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                  <p className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-sm font-semibold text-foreground">
                    <ShieldOff className="h-4 w-4" aria-hidden="true" />
                    Supervision is off
                  </p>
                  <p className="text-base text-foreground">
                    KidSpace calls in this family aren&apos;t supervised. If a court ordered supervision, or you
                    and the other parent agreed to it, you can propose rules below.
                  </p>
                </div>
              ) : (
                active.map((p) => (
                  <article key={p.id} className="rounded-2xl border border-border bg-card p-5 space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="inline-flex items-center gap-2 rounded-full bg-cg-sage-subtle px-3 py-1 text-sm font-semibold text-foreground">
                        <ShieldCheck className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        Supervision is on
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Why: <span className="font-semibold text-foreground">{sourceLabel(p.source)}</span>
                      </p>
                    </div>
                    <p className="text-base text-foreground">
                      {who(p)} {p.supervised_parent_id === me ? 'are' : 'is'} supervised on every KidSpace call
                      with the children in this family{childName ? `, including ${childName}` : ''}.
                    </p>
                    <RulesDetails p={p} />
                    {p.approved_at && (
                      <p className="text-sm text-muted-foreground">In effect since {formatDateTime(p.approved_at)}</p>
                    )}
                    {p.source === 'court_order' ? (
                      <p className="text-sm text-muted-foreground">
                        These rules come from a court order, so they can only change by court order.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-3 sm:flex-row">
                        <Button variant="outline" className="min-h-[44px]" onClick={() => setRulesOpen(true)}>
                          Propose changes
                        </Button>
                        {p.supervised_parent_id !== me && (
                          <Button
                            variant="ghost"
                            className="min-h-[44px]"
                            onClick={() => setConfirmOff(p)}
                            disabled={busy !== null}
                          >
                            Turn off supervision
                          </Button>
                        )}
                      </div>
                    )}
                  </article>
                ))
              )}
              {profiles !== null && active.length === 0 && (
                <Button className="min-h-[44px]" onClick={() => setRulesOpen(true)}>
                  Propose supervision rules
                </Button>
              )}
            </section>

            {/* Waiting for approval */}
            {pending.length > 0 && (
              <section aria-labelledby="pending-heading" className="space-y-4">
                <h2 id="pending-heading" className="text-xl font-semibold text-foreground">
                  Rules waiting for approval
                </h2>
                {pending.map((p) => {
                  const mine = p.created_by === me;
                  return (
                    <article key={p.id} className="rounded-2xl border border-border bg-card p-5 space-y-4">
                      <p
                        className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold ${
                          mine ? 'bg-cg-slate-subtle text-foreground' : 'bg-cg-amber-subtle text-cg-amber-dark'
                        }`}
                      >
                        {mine ? <Hourglass className="h-4 w-4" aria-hidden="true" /> : <Clock className="h-4 w-4" aria-hidden="true" />}
                        {mine ? 'Waiting for the other parent' : 'Waiting for your approval'}
                      </p>
                      <p className="text-base text-foreground">
                        {mine ? 'You proposed' : 'The other parent proposed'} supervising {whose(p)} visits
                        {p.created_at ? ` on ${formatDateTime(p.created_at)}` : ''}.
                        {active.length > 0 ? ' If approved, these replace the current rules.' : ''}
                      </p>
                      <RulesDetails p={p} />
                      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                        <Button
                          variant="outline"
                          className="min-h-[44px]"
                          disabled={busy !== null}
                          onClick={() =>
                            act(p.id, () => supervisionAPI.revokeProfile(p.id), mine
                              ? 'You withdrew the proposed rules.'
                              : 'You declined the proposed rules. The other parent can see that.')
                          }
                        >
                          {mine ? 'Withdraw proposal' : 'Decline rules'}
                        </Button>
                        {!mine && (
                          <Button
                            className="min-h-[44px]"
                            disabled={busy !== null}
                            onClick={() =>
                              act(p.id, () => supervisionAPI.approveProfile(p.id),
                                'Rules approved. They apply from the next KidSpace call.')
                            }
                          >
                            {busy === p.id ? 'Approving…' : 'Approve rules'}
                          </Button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </section>
            )}

            <SupervisionConsentDisclosure />

            {/* Reports */}
            <section aria-labelledby="reports-heading" className="space-y-4">
              <h2 id="reports-heading" className="text-xl font-semibold text-foreground">
                Visit reports{childName ? ` for ${childName}` : ''}
              </h2>
              {sessions === null && !loadError ? (
                <p role="status" className="text-base text-muted-foreground">Loading visit reports…</p>
              ) : (sessions ?? []).length === 0 ? (
                <p className="text-base text-muted-foreground">
                  No supervised visits yet. After each one, its report shows up here.
                </p>
              ) : (
                <ul className="space-y-3">
                  {(sessions ?? []).map((s) => (
                    <li key={s.id}>
                      <Link
                        href={`/supervision/${s.id}`}
                        className="flex min-h-[64px] items-center gap-3 rounded-2xl border border-border bg-card p-4 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)]"
                      >
                        <SessionStatusIcon s={s} />
                        <span className="flex-1 min-w-0">
                          <span className="block font-semibold text-foreground">{formatDateTime(s.started_at)}</span>
                          <span className="block text-sm text-muted-foreground">
                            {sessionStatusLabel(s)}
                            {' · '}
                            {s.supervised_parent_id === me ? 'Your visit' : "The other parent's visit"}
                            {' · '}
                            {s.strikes === 0 ? 'No rules flagged' : `${s.strikes} rule${s.strikes === 1 ? '' : 's'} flagged`}
                          </span>
                        </span>
                        <ChevronRight className="h-5 w-5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="sr-only">Open report</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </PageContainer>

      {rulesOpen && (
        <SupervisionRulesDialog
          open={rulesOpen}
          onOpenChange={setRulesOpen}
          familyFileId={familyFileId}
          current={active[0] ?? null}
          currentSupervisesMe={active[0]?.supervised_parent_id === me}
          onProposed={() => {
            setNotice('Rules sent. They take effect once the other parent approves them.');
            load();
          }}
        />
      )}

      <Dialog open={confirmOff !== null} onOpenChange={(o) => !o && setConfirmOff(null)}>
        <DialogContent className="w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Turn off supervision?</DialogTitle>
            <DialogDescription>
              {confirmOff?.supervised_parent_id === me ? 'Your' : "The other parent's"} KidSpace calls will no longer be checked against these
              rules. Past visit reports stay in the record.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-3">
            <Button variant="outline" className="min-h-[44px]" onClick={() => setConfirmOff(null)}>
              Keep supervision on
            </Button>
            <Button
              variant="warning"
              className="min-h-[44px]"
              disabled={busy !== null}
              onClick={() => {
                const p = confirmOff;
                setConfirmOff(null);
                if (p) act(p.id, () => supervisionAPI.revokeProfile(p.id), 'Supervision is off. Past reports are still here.');
              }}
            >
              Turn off supervision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RulesDetails({ p }: { p: SupervisionProfile }) {
  return (
    <dl className="grid grid-cols-1 gap-4 text-base sm:grid-cols-2">
      <div>
        <dt className="text-sm font-semibold text-muted-foreground">Longest visit</dt>
        <dd className="text-foreground">{p.max_duration_minutes} minutes</dd>
      </div>
      <div>
        <dt className="text-sm font-semibold text-muted-foreground">Allowed call windows</dt>
        <dd className="text-foreground">
          {p.allowed_windows && p.allowed_windows.length ? (
            <ul className="space-y-0.5">
              {p.allowed_windows.map((w, i) => (
                <li key={i}>{formatWindow(w)}</li>
              ))}
              <li className="text-sm text-muted-foreground">Family time zone</li>
            </ul>
          ) : (
            'Any time'
          )}
        </dd>
      </div>
      <div className="sm:col-span-2">
        <dt className="text-sm font-semibold text-muted-foreground">Topics to keep out of the call</dt>
        <dd className="text-foreground">
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {p.prohibited_topics.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </dd>
      </div>
    </dl>
  );
}

function SessionStatusIcon({ s }: { s: SupervisedSessionSummary }) {
  const cls = 'h-6 w-6 flex-shrink-0';
  if (s.status === 'active') return <PlayCircle className={`${cls} text-cg-sage`} aria-hidden="true" />;
  if (s.status === 'paused') return <PauseCircle className={`${cls} text-cg-amber`} aria-hidden="true" />;
  if (s.outcome === 'completed') return <CheckCircle2 className={`${cls} text-cg-sage`} aria-hidden="true" />;
  return <XCircle className={`${cls} text-muted-foreground`} aria-hidden="true" />;
}

export default function SupervisionSettingsPage() {
  return (
    <ProtectedRoute>
      <Suspense fallback={<p className="p-6 text-base text-muted-foreground">Loading supervised visits…</p>}>
        <SupervisionSettings />
      </Suspense>
    </ProtectedRoute>
  );
}
