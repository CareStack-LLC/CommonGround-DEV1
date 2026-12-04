'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { CheckCircle2, ChevronLeft, XCircle } from 'lucide-react';
import { familyFilesAPI, type FamilyFileDetail } from '@/lib/api';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import { Button } from '@/components/ui/button';
import { AriaCallAlertBanner } from '@/components/aria/call-alert-banner';
import { AriaSettingRow } from '@/components/aria/setting-row';
import {
  ariaFamilyAPI,
  type AriaDigestPreview,
  type AriaFamilySettingsView,
  type AriaMySettings,
  type AriaStrictness,
} from '@/components/aria/aria-family-api';

/**
 * ARIA settings for one family file (both parents).
 * Route: /family-files/[id]/aria[?call=<sessionId>]
 *
 * Each parent sets their own choices and can see the other parent's. When
 * they differ on a safety setting the stricter one applies; the server is the
 * control (app/services/aria_family_settings.py). Digest and notification
 * choices are personal.
 */

const TOPICS: { key: 'watch_court_talk' | 'watch_disparaging' | 'watch_adult_topics'; label: string; description: string }[] = [
  {
    key: 'watch_court_talk',
    label: 'Court or legal talk',
    description: 'Pressing your child about the case, custody, or where they want to live, or asking them to carry messages.',
  },
  {
    key: 'watch_disparaging',
    label: 'Talking down a parent',
    description: 'Speaking badly about, blaming, or undermining either parent.',
  },
  {
    key: 'watch_adult_topics',
    label: 'Adult topics',
    description: 'Money conflicts, the parents’ relationships, and other adult worries.',
  },
];

const STRICTNESS: { value: AriaStrictness; label: string; description: string }[] = [
  {
    value: 'standard',
    label: 'Standard',
    description: 'A private reminder first. Circle contacts are paused after a second reminder.',
  },
  {
    value: 'strict',
    label: 'Strict',
    description:
      'Circle contacts are paused on the first flag, the other parent hears about the first flag on a parent call, and flagged messages to your child are not delivered.',
  },
];

function AriaSettings() {
  const params = useParams();
  const search = useSearchParams();
  const familyFileId = params.id as string;
  const callId = search.get('call');

  const [family, setFamily] = useState<FamilyFileDetail | null>(null);
  const [view, setView] = useState<AriaFamilySettingsView | null>(null);
  const [digest, setDigest] = useState<AriaDigestPreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.all([
      familyFilesAPI.get(familyFileId).catch(() => null),
      ariaFamilyAPI.getSettings(familyFileId),
      ariaFamilyAPI.digestPreview(familyFileId).catch(() => null),
    ])
      .then(([fam, settings, preview]) => {
        if (!alive) return;
        setFamily(fam);
        setView(settings);
        setDigest(preview);
      })
      .catch(() => {
        if (alive) setLoadError("We couldn't load ARIA settings. Check your connection and try again.");
      });
    return () => {
      alive = false;
    };
  }, [familyFileId, reloadKey]);

  const save = useCallback(
    async (changes: Partial<AriaMySettings>) => {
      setSaving(true);
      setSaveError(null);
      setSaved(null);
      try {
        setView(await ariaFamilyAPI.updateSettings(familyFileId, changes));
        setSaved('Saved.');
      } catch {
        setSaveError("That didn't save. Check your connection and try again.");
      } finally {
        setSaving(false);
      }
    },
    [familyFileId],
  );

  const mine = view?.mine;
  const other = view?.other_parent ?? null;
  const eff = view?.effective;

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <Navigation />
      <PageContainer background="transparent" narrow>
        <Link
          href={`/family-files/${familyFileId}`}
          className="mb-4 inline-flex min-h-[44px] items-center gap-1 text-base text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          Back to family file
        </Link>

        <h1 className="text-3xl text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
          ARIA settings
        </h1>
        {family && <p className="mt-1 text-base text-muted-foreground">{family.title}</p>}

        <AriaCallAlertBanner familyFileId={familyFileId} callSessionId={callId} className="mt-6" />

        {loadError ? (
          <div role="alert" className="mt-6 flex items-start gap-3 rounded-2xl border border-border bg-cg-error-subtle p-4">
            <XCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-cg-error" aria-hidden="true" />
            <div className="space-y-2">
              <p className="font-medium text-foreground">{loadError}</p>
              <Button variant="outline" className="min-h-[44px]" onClick={() => { setLoadError(null); setReloadKey((k) => k + 1); }}>
                Try again
              </Button>
            </div>
          </div>
        ) : !view || !mine || !eff ? (
          <p className="mt-8 text-base text-muted-foreground" role="status">Loading ARIA settings…</p>
        ) : (
          <div className="mt-6 space-y-8">
            <p className="text-base text-muted-foreground">
              Both parents can see these choices. When your choices differ, the stricter one applies to your family.
              The other parent is told when you change a safety setting.
            </p>
            {saveError && (
              <p role="alert" className="flex items-start gap-2 text-base font-medium text-cg-error">
                <XCircle className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
                {saveError}
              </p>
            )}
            {saved && !saveError && (
              <p role="status" className="flex items-center gap-2 text-sm font-medium text-foreground">
                <CheckCircle2 className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                {saved}
              </p>
            )}

            <section aria-labelledby="strict-heading" className="rounded-2xl border border-border bg-card p-5">
              <h2 id="strict-heading" className="text-xl font-semibold text-foreground">How strict ARIA is</h2>
              <fieldset className="mt-3 space-y-3" disabled={saving}>
                <legend className="sr-only">Your choice</legend>
                {STRICTNESS.map((s) => (
                  <label key={s.value} className="flex cursor-pointer items-start gap-3 rounded-xl p-2 hover:bg-muted">
                    <input
                      type="radio"
                      name="strictness"
                      value={s.value}
                      checked={mine.strictness === s.value}
                      onChange={() => void save({ strictness: s.value })}
                      className="mt-1 h-5 w-5"
                    />
                    <span>
                      <span className="block text-base font-medium text-foreground">{s.label}</span>
                      <span className="block text-sm text-muted-foreground">{s.description}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <p className="mt-2 text-sm text-muted-foreground">
                {other ? `Other parent: ${other.strictness === 'strict' ? 'Strict' : 'Standard'} · ` : ''}
                <span className="font-medium text-foreground">
                  For your family: {eff.strictness === 'strict' ? 'Strict' : 'Standard'}
                </span>
              </p>
            </section>

            <section aria-labelledby="topics-heading" className="rounded-2xl border border-border bg-card px-5 pt-5">
              <h2 id="topics-heading" className="text-xl font-semibold text-foreground">Topics to watch on parent and child calls</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Threats or abuse toward your child are always checked. A topic stays watched while either parent watches it.
              </p>
              <div className="divide-y divide-border">
                {TOPICS.map((t) => (
                  <AriaSettingRow
                    key={t.key}
                    id={`aria-${t.key}`}
                    label={t.label}
                    description={t.description}
                    mine={mine[t.key]}
                    other={other ? other[t.key] : null}
                    applies={eff[t.key]}
                    disabled={saving}
                    onChange={(v) => void save({ [t.key]: v })}
                  />
                ))}
              </div>
            </section>

            <section aria-labelledby="signal-heading" className="rounded-2xl border border-border bg-card px-5 pt-5">
              <h2 id="signal-heading" className="text-xl font-semibold text-foreground">Child wellbeing signal</h2>
              <div className="divide-y divide-border">
                <AriaSettingRow
                  id="aria-child-signal"
                  label="Listen for a few safety phrases on my child’s device"
                  description="During calls, your child’s own device listens for a short list of phrases like “help me” or “I’m scared”. Their speech is never recorded or sent. If a phrase is heard, only a category is sent and both parents get a calm heads-up. Your child sees nothing new. It works only on devices that can recognise speech on the device itself; elsewhere it stays off. It stays on unless both parents turn it off."
                  mine={mine.child_wellbeing_signal}
                  other={other ? other.child_wellbeing_signal : null}
                  applies={eff.child_wellbeing_signal}
                  disabled={saving}
                  onChange={(v) => void save({ child_wellbeing_signal: v })}
                />
              </div>
            </section>

            <section aria-labelledby="notify-heading" className="rounded-2xl border border-border bg-card px-5 pt-5">
              <h2 id="notify-heading" className="text-xl font-semibold text-foreground">Your notifications</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                These are just for you. Alerts always appear in CommonGround.
              </p>
              <div className="divide-y divide-border">
                <AriaSettingRow
                  id="aria-digest"
                  label="Weekly summary"
                  description="Sunday at 6pm in your family’s time zone: counts and categories only, never what anyone said."
                  mine={mine.weekly_digest}
                  disabled={saving}
                  onChange={(v) => void save({ weekly_digest: v })}
                />
                <AriaSettingRow
                  id="aria-push"
                  label="Push notifications"
                  description="Alerts on this device’s lock screen, including “End call now” alerts."
                  mine={mine.notify_push}
                  disabled={saving}
                  onChange={(v) => void save({ notify_push: v })}
                />
                <AriaSettingRow
                  id="aria-email"
                  label="Email"
                  description="A copy of ARIA notifications by email."
                  mine={mine.notify_email}
                  disabled={saving}
                  onChange={(v) => void save({ notify_email: v })}
                />
              </div>
            </section>

            {digest && (
              <section aria-labelledby="week-heading" className="rounded-2xl border border-border bg-card p-5">
                <h2 id="week-heading" className="text-xl font-semibold text-foreground">The last 7 days</h2>
                <dl className="mt-3 grid grid-cols-2 gap-4 text-base sm:grid-cols-3">
                  <div>
                    <dt className="text-sm text-muted-foreground">Calls</dt>
                    <dd className="font-medium text-foreground">{digest.calls} ({digest.call_minutes} min)</dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted-foreground">Messages</dt>
                    <dd className="font-medium text-foreground">{digest.messages}</dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted-foreground">Calls paused or ended</dt>
                    <dd className="font-medium text-foreground">{digest.paused_calls + digest.ended_calls}</dd>
                  </div>
                </dl>
                <CountList title="Flagged by ARIA" counts={digest.flags_by_category} empty="Nothing flagged." />
                <CountList title="Child wellbeing signals" counts={digest.child_wellbeing_signals} empty="None." />
              </section>
            )}

            <section aria-labelledby="checks-heading" className="space-y-3">
              <h2 id="checks-heading" className="text-xl font-semibold text-foreground">What ARIA checks</h2>
              {view.what_aria_checks.map((c) => (
                <div key={c.channel} className="rounded-2xl border border-border bg-card p-5">
                  <h3 className="text-base font-semibold text-foreground">{c.channel}</h3>
                  <p className="mt-1 text-sm text-foreground">{c.checks}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{c.acts}</p>
                </div>
              ))}
            </section>
          </div>
        )}
      </PageContainer>
    </div>
  );
}

function CountList({ title, counts, empty }: { title: string; counts: Record<string, number>; empty: string }) {
  const rows = Object.entries(counts);
  return (
    <div className="mt-4">
      <h3 className="text-sm font-semibold text-muted-foreground">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-base text-foreground">{empty}</p>
      ) : (
        <ul className="mt-1 space-y-0.5 text-base text-foreground">
          {rows.map(([label, n]) => (
            <li key={label}>
              {label}: {n}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AriaSettingsPage() {
  return (
    <ProtectedRoute>
      <Suspense fallback={<p className="p-6 text-base text-muted-foreground">Loading ARIA settings…</p>}>
        <AriaSettings />
      </Suspense>
    </ProtectedRoute>
  );
}
