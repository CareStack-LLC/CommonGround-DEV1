'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, CalendarClock, Check, Clock, Loader2, Moon, Plus, X } from 'lucide-react';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';
import { GoodnightLauncher } from '@/components/kidspace/goodnight-launcher';
import { useAuth } from '@/lib/auth-context';
import {
  callWindowsAPI,
  type CallWindowRule,
  type FamilyCallWindows,
} from '@/lib/call-windows';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export default function KidSpaceCallTimesPage() {
  const params = useParams();
  const familyFileId = params.id as string;
  const { user } = useAuth();

  const [data, setData] = useState<FamilyCallWindows | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // New call time form
  const [showForm, setShowForm] = useState(false);
  const [occasion, setOccasion] = useState<'daily' | 'child_birthday'>('daily');
  const [days, setDays] = useState<number[]>([]);
  const [start, setStart] = useState('18:30');
  const [end, setEnd] = useState('19:30');
  const [saving, setSaving] = useState(false);
  const [minutesDraft, setMinutesDraft] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await callWindowsAPI.getFamily(familyFileId));
      setError(null);
    } catch (err) {
      setError(errorText(err, "We couldn't load call times. Check your connection and refresh the page."));
    }
  }, [familyFileId]);

  useEffect(() => {
    let cancelled = false;
    callWindowsAPI
      .getFamily(familyFileId)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((err) => {
        if (!cancelled) setError(errorText(err, "We couldn't load call times. Check your connection and refresh the page."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [familyFileId]);

  async function act(rule: CallWindowRule, fn: (id: string) => Promise<CallWindowRule>) {
    setBusyId(rule.id);
    try {
      await fn(rule.id);
      await load();
    } catch (err) {
      setError(errorText(err, "That didn't go through. Try again."));
    } finally {
      setBusyId(null);
    }
  }

  async function propose(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await callWindowsAPI.propose(familyFileId, {
        occasion,
        days_of_week: occasion === 'daily' ? days : [],
        ...(occasion === 'daily' ? { start_time: start, end_time: end } : {}),
      });
      setShowForm(false);
      setDays([]);
      await load();
    } catch (err) {
      setError(errorText(err, "We couldn't save that call time. Check the times and try again."));
    } finally {
      setSaving(false);
    }
  }

  async function saveMinutes(value: number) {
    setMinutesDraft(value);
    try {
      await callWindowsAPI.setGoodnightMinutes(familyFileId, value);
      await load();
    } catch (err) {
      setError(errorText(err, "We couldn't save the Goodnight length."));
    } finally {
      setMinutesDraft(null);
    }
  }

  const active = data?.rules.filter((r) => r.status === 'active') ?? [];
  const pending = data?.rules.filter((r) => r.status === 'pending') ?? [];

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <PageContainer>
          <div className="mx-auto max-w-3xl space-y-6 py-6">
            <div>
              <Link
                href={`/family-files/${familyFileId}/kidcoms`}
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> KidSpace
              </Link>
              <h1 className="mt-2 text-2xl font-bold text-foreground">Call times</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                When the parent who doesn&apos;t have the children that day can call them, and they can
                call that parent. The parent who has the children can always call. Call times start
                once you both approve them. Your child&apos;s help button always works.
              </p>
            </div>

            {error && (
              <div role="alert" className="rounded-xl bg-cg-error-subtle px-4 py-3 text-sm text-cg-error">
                {error}
              </div>
            )}

            {loading ? (
              <div className="flex justify-center py-16" role="status">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading call times" />
              </div>
            ) : data ? (
              <>
                {/* Right now */}
                <section aria-labelledby="now-heading" className="rounded-2xl border border-border bg-card p-5">
                  <h2 id="now-heading" className="flex items-center gap-2 text-lg font-semibold text-foreground">
                    <Clock className="h-5 w-5" aria-hidden="true" /> Right now
                  </h2>
                  {data.children.length === 0 ? (
                    <p className="mt-2 text-sm text-muted-foreground">Add a child to the family file to set call times.</p>
                  ) : (
                    <ul className="mt-3 space-y-3">
                      {data.children.map((c) => (
                        <li key={c.child_id}>
                          <p className="font-medium text-foreground">{c.first_name}</p>
                          <ul className="mt-1 space-y-1 text-sm text-muted-foreground">
                            {c.parents.map((p) => (
                              <li key={p.parent_id}>
                                {p.parent_id === user?.id ? 'You' : p.first_name}
                                {p.has_child_now === true
                                  ? ` ${p.parent_id === user?.id ? 'have' : 'has'} ${c.first_name} now and can always call.`
                                  : p.can_call_now
                                    ? ': calls are open now.'
                                    : `: next call time ${p.next_window_label ?? 'not set'}.`}
                              </li>
                            ))}
                          </ul>
                          {c.parents.every((p) => p.has_child_now === null) && (
                            <p className="mt-1 text-sm text-muted-foreground">
                              The custody calendar doesn&apos;t show who has {c.first_name} right now, so calls
                              aren&apos;t limited.
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Waiting for approval */}
                {pending.length > 0 && (
                  <section aria-labelledby="pending-heading" className="rounded-2xl border border-border bg-card p-5">
                    <h2 id="pending-heading" className="text-lg font-semibold text-foreground">Waiting for approval</h2>
                    <ul className="mt-3 space-y-3">
                      {pending.map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cg-amber-subtle px-4 py-3">
                          <div>
                            <p className="font-medium text-foreground">{r.description}</p>
                            <p className="text-sm text-muted-foreground">
                              {r.waiting_for_me ? 'Suggested by the other parent.' : 'Waiting for the other parent to approve.'}
                            </p>
                          </div>
                          {r.waiting_for_me && (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={busyId === r.id}
                                onClick={() => act(r, callWindowsAPI.approve)}
                                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-cg-sage px-4 text-sm font-semibold text-white disabled:opacity-50"
                              >
                                <Check className="h-4 w-4" aria-hidden="true" /> Approve
                              </button>
                              <button
                                type="button"
                                disabled={busyId === r.id}
                                onClick={() => act(r, callWindowsAPI.decline)}
                                className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-border px-4 text-sm font-semibold text-foreground disabled:opacity-50"
                              >
                                <X className="h-4 w-4" aria-hidden="true" /> Decline
                              </button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Agreed */}
                <section aria-labelledby="agreed-heading" className="rounded-2xl border border-border bg-card p-5">
                  <div className="flex items-center justify-between gap-3">
                    <h2 id="agreed-heading" className="flex items-center gap-2 text-lg font-semibold text-foreground">
                      <CalendarClock className="h-5 w-5" aria-hidden="true" /> Agreed call times
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowForm((s) => !s)}
                      aria-expanded={showForm}
                      className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-border px-3 text-sm font-semibold text-foreground"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" /> Suggest a call time
                    </button>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Times are in {data.timezone.replace('_', ' ')}.</p>

                  {active.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">
                      No call times agreed yet, so calls aren&apos;t limited.
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {active.map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3">
                          <div>
                            <p className="font-medium text-foreground">{r.description}</p>
                            {r.retire_requested_by && (
                              <p className="text-sm text-muted-foreground">
                                {r.retire_waiting_for_me
                                  ? 'The other parent asked to stop this call time.'
                                  : 'You asked to stop this. It stays until the other parent agrees.'}
                              </p>
                            )}
                          </div>
                          <div className="flex gap-2">
                            {r.retire_waiting_for_me ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === r.id}
                                  onClick={() => act(r, callWindowsAPI.retire)}
                                  className="min-h-11 rounded-xl bg-cg-sage px-4 text-sm font-semibold text-white disabled:opacity-50"
                                >
                                  Agree to stop
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === r.id}
                                  onClick={() => act(r, callWindowsAPI.keep)}
                                  className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold text-foreground disabled:opacity-50"
                                >
                                  Keep it
                                </button>
                              </>
                            ) : r.retire_requested_by ? (
                              <button
                                type="button"
                                disabled={busyId === r.id}
                                onClick={() => act(r, callWindowsAPI.keep)}
                                className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold text-foreground disabled:opacity-50"
                              >
                                Withdraw request
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyId === r.id}
                                onClick={() => act(r, callWindowsAPI.retire)}
                                className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold text-foreground disabled:opacity-50"
                              >
                                Ask to stop
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {showForm && (
                    <form onSubmit={propose} className="mt-4 space-y-4 rounded-xl bg-muted/40 p-4">
                      <fieldset>
                        <legend className="mb-2 text-sm font-medium text-foreground">Kind</legend>
                        <div className="flex flex-wrap gap-4 text-sm">
                          <label className="flex min-h-11 items-center gap-2">
                            <input type="radio" name="occasion" checked={occasion === 'daily'} onChange={() => setOccasion('daily')} />
                            A time of day
                          </label>
                          <label className="flex min-h-11 items-center gap-2">
                            <input type="radio" name="occasion" checked={occasion === 'child_birthday'} onChange={() => setOccasion('child_birthday')} />
                            Anytime on the child&apos;s birthday
                          </label>
                        </div>
                      </fieldset>
                      {occasion === 'daily' && (
                        <>
                          <fieldset>
                            <legend className="mb-2 text-sm font-medium text-foreground">Days (none = every day)</legend>
                            <div className="flex flex-wrap gap-2">
                              {DAYS.map((d, i) => (
                                <label key={d} className="flex min-h-11 items-center gap-1 rounded-lg border border-border px-3 text-sm">
                                  <input
                                    type="checkbox"
                                    checked={days.includes(i)}
                                    onChange={(e) =>
                                      setDays((cur) => (e.target.checked ? [...cur, i] : cur.filter((x) => x !== i)))
                                    }
                                  />
                                  {d}
                                </label>
                              ))}
                            </div>
                          </fieldset>
                          <div className="flex flex-wrap gap-4">
                            <label className="text-sm font-medium text-foreground">
                              From
                              <input
                                type="time"
                                required
                                value={start}
                                onChange={(e) => setStart(e.target.value)}
                                className="ml-2 min-h-11 rounded-lg border border-border bg-card px-2"
                              />
                            </label>
                            <label className="text-sm font-medium text-foreground">
                              To
                              <input
                                type="time"
                                required
                                value={end}
                                onChange={(e) => setEnd(e.target.value)}
                                className="ml-2 min-h-11 rounded-lg border border-border bg-card px-2"
                              />
                            </label>
                          </div>
                        </>
                      )}
                      <p className="text-sm text-muted-foreground">The other parent is asked to approve it. It starts once you both have.</p>
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-cg-sage px-5 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                        Send for approval
                      </button>
                    </form>
                  )}
                </section>

                {/* Goodnight */}
                <section aria-labelledby="goodnight-heading" className="rounded-2xl border border-border bg-card p-5">
                  <h2 id="goodnight-heading" className="flex items-center gap-2 text-lg font-semibold text-foreground">
                    <Moon className="h-5 w-5" aria-hidden="true" /> Goodnight calls
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    A short bedtime call that opens straight into a story or a calm game, then a gentle
                    &quot;Time for bed&quot; with a minute to say goodnight. Goodnight calls follow your call times
                    and are not recorded (unless a safety check flags the call).
                  </p>
                  <label className="mt-3 flex items-center gap-2 text-sm font-medium text-foreground">
                    Length
                    <select
                      value={minutesDraft ?? data.goodnight_minutes}
                      onChange={(e) => saveMinutes(Number(e.target.value))}
                      className="min-h-11 rounded-lg border border-border bg-card px-2"
                    >
                      {Array.from({ length: data.goodnight_max_minutes }, (_, i) => i + 1).map((m) => (
                        <option key={m} value={m}>
                          {m} minute{m === 1 ? '' : 's'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="mt-4 space-y-3">
                    {data.children.map((c) => {
                      const me = c.parents.find((p) => p.parent_id === user?.id);
                      return (
                        <GoodnightLauncher
                          key={c.child_id}
                          side="parent"
                          familyFileId={familyFileId}
                          childId={c.child_id}
                          childName={c.first_name}
                          minutes={data.goodnight_minutes}
                          canCallNow={me ? me.can_call_now : true}
                          nextCallTime={me?.next_window_label}
                        />
                      );
                    })}
                  </div>
                </section>
              </>
            ) : null}
          </div>
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
