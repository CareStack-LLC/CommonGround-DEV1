'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  CalendarCheck,
  CheckCircle,
  ChevronLeft,
  Circle,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { ParentLegend, SchedulePreviewGrid } from '@/components/court-order/schedule-preview-grid';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { APIError } from '@/lib/api';
import {
  courtOrderAPI,
  type CourtOrderExtraction,
  type CourtOrderReview,
  type CourtOrderTerms,
  type HolidayRule,
  type ParentLetter,
  type SchedulePreview,
  type ScheduleRules,
  type SeasonOverride,
  type VisitRule,
} from '@/lib/court-order-api';
import {
  MONTH_NAMES,
  PATTERN_LABELS,
  WEEKDAY_NAMES,
  cleanTerms,
  defaultRules,
  initialTerms,
  inputToTime,
  sectionConfidence,
  swapRules,
  swapTerms,
  timeToInput,
  validateSchedule,
  validateTerms,
  type ConfidenceLevel,
  type FormErrors,
} from '@/lib/court-order-form';

/* ---------------------------------------------------------------------------
   Small building blocks
   --------------------------------------------------------------------------- */

const inputCls =
  'w-full rounded-lg border-2 border-border bg-background px-3 py-2 text-sm text-foreground focus:border-[var(--portal-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)]/20 aria-[invalid=true]:border-cg-error';

const CONFIDENCE_COPY: Record<ConfidenceLevel, { text: string; cls: string }> = {
  high: { text: 'Read clearly', cls: 'bg-cg-sage-subtle text-cg-sage-dark' },
  medium: { text: 'Please check', cls: 'bg-cg-amber-subtle text-cg-amber-dark' },
  low: { text: 'Unclear in the order, check carefully', cls: 'bg-cg-error-subtle text-cg-error-dark' },
  flagged: { text: 'Flagged for review', cls: 'bg-cg-error-subtle text-cg-error-dark' },
  missing: { text: 'Not found in the order', cls: 'bg-muted text-muted-foreground' },
};

function ConfidenceBadge({ level, score }: { level: ConfidenceLevel; score: number | null }) {
  const c = CONFIDENCE_COPY[level];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${c.cls}`}>
      {level === 'high' ? <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
      {c.text}
      {score !== null && level !== 'missing' && <span className="sr-only"> ({Math.round(score * 100)}% confidence)</span>}
    </span>
  );
}

function Section({
  id,
  title,
  description,
  confidence,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  confidence?: { level: ConfidenceLevel; score: number | null };
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl border-2 border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id={`${id}-title`} className="text-lg font-bold text-foreground">
          {title}
        </h2>
        {confidence && <ConfidenceBadge {...confidence} />}
      </div>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-foreground">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mb-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p id={`${id}-error`} className="mt-1 flex items-center gap-1 text-sm font-medium text-cg-error">
          <AlertCircle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

/** aria props tying an input to its error and hint text. */
function a11y(id: string, errors: FormErrors, hint = false) {
  const ids = [hint ? `${id}-hint` : '', errors[id] ? `${id}-error` : ''].filter(Boolean).join(' ');
  return { id, 'aria-invalid': errors[id] ? true : undefined, 'aria-describedby': ids || undefined };
}

function ParentSelect({
  id,
  value,
  onChange,
  names,
  errors,
  allowNone,
}: {
  id: string;
  value: ParentLetter | null | undefined;
  onChange: (v: ParentLetter | null) => void;
  names: Record<ParentLetter, string>;
  errors: FormErrors;
  allowNone?: string;
}) {
  return (
    <select
      {...a11y(id, errors)}
      className={inputCls}
      value={value ?? ''}
      onChange={(e) => onChange((e.target.value || null) as ParentLetter | null)}
    >
      {allowNone && <option value="">{allowNone}</option>}
      <option value="A">{names.A}</option>
      <option value="B">{names.B}</option>
    </select>
  );
}

function WeekdaySelect({ id, value, onChange, errors }: { id: string; value: number; onChange: (v: number) => void; errors: FormErrors }) {
  return (
    <select {...a11y(id, errors)} className={inputCls} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {WEEKDAY_NAMES.map((d, i) => (
        <option key={d} value={i}>
          {d}
        </option>
      ))}
    </select>
  );
}

function MonthDay({
  idPrefix,
  label,
  month,
  day,
  onChange,
  errors,
  errorKey,
}: {
  idPrefix: string;
  label: string;
  month: number | null | undefined;
  day: number | null | undefined;
  onChange: (m: number, d: number) => void;
  errors: FormErrors;
  errorKey: string;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-semibold text-foreground">{label}</legend>
      <div className="flex gap-2">
        <label htmlFor={`${idPrefix}-month`} className="sr-only">
          {label} month
        </label>
        <select
          id={`${idPrefix}-month`}
          className={inputCls}
          value={month ?? 1}
          aria-invalid={errors[errorKey] ? true : undefined}
          aria-describedby={errors[errorKey] ? `${errorKey}-error` : undefined}
          onChange={(e) => onChange(Number(e.target.value), day ?? 1)}
        >
          {MONTH_NAMES.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </select>
        <label htmlFor={errorKey} className="sr-only">
          {label} day
        </label>
        <input
          id={errorKey}
          type="number"
          min={1}
          max={31}
          inputMode="numeric"
          className={`${inputCls} w-24`}
          value={day ?? ''}
          aria-invalid={errors[errorKey] ? true : undefined}
          aria-describedby={errors[errorKey] ? `${errorKey}-error` : undefined}
          onChange={(e) => onChange(month ?? 1, Number(e.target.value))}
        />
      </div>
      {errors[errorKey] && (
        <p id={`${errorKey}-error`} className="mt-1 flex items-center gap-1 text-sm font-medium text-cg-error">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          {errors[errorKey]}
        </p>
      )}
    </fieldset>
  );
}

function ErrorSummary({ errors, summaryRef }: { errors: FormErrors; summaryRef: React.RefObject<HTMLDivElement | null> }) {
  const entries = Object.entries(errors);
  if (entries.length === 0) return null;
  return (
    <div
      ref={summaryRef}
      tabIndex={-1}
      role="alert"
      aria-labelledby="error-summary-title"
      className="rounded-2xl border-2 border-cg-error bg-cg-error-subtle/40 p-5 outline-none focus-visible:ring-2 focus-visible:ring-cg-error"
    >
      <h2 id="error-summary-title" className="flex items-center gap-2 font-bold text-cg-error-deep">
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
        {entries.length === 1 ? 'Fix 1 thing before adopting' : `Fix ${entries.length} things before adopting`}
      </h2>
      <ul className="mt-2 list-disc space-y-1 pl-6 text-sm">
        {entries.map(([id, msg]) => (
          <li key={id}>
            <a
              href={`#${id}`}
              className="font-medium text-cg-error-dark underline"
              onClick={(e) => {
                e.preventDefault();
                const el = document.getElementById(id);
                el?.scrollIntoView({ block: 'center' });
                (el as HTMLElement | null)?.focus();
              }}
            >
              {msg}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Schedule editors
   --------------------------------------------------------------------------- */

function VisitEditor({
  index,
  visit,
  names,
  errors,
  onChange,
  onRemove,
}: {
  index: number;
  visit: VisitRule;
  names: Record<ParentLetter, string>;
  errors: FormErrors;
  onChange: (v: VisitRule) => void;
  onRemove: () => void;
}) {
  const p = `visit-${index}`;
  return (
    <fieldset className="rounded-xl border border-border p-4">
      <legend className="px-1 text-sm font-bold text-foreground">Visit {index + 1}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${p}-kind`} label="How often">
          <select
            {...a11y(`${p}-kind`, errors)}
            className={inputCls}
            value={visit.kind}
            onChange={(e) => onChange({ ...visit, kind: e.target.value as VisitRule['kind'] })}
          >
            <option value="month_weekends">Certain weekends of each month</option>
            <option value="weekly">Every week</option>
          </select>
        </Field>
        <Field id={`${p}-parent`} label="Whose time">
          <ParentSelect id={`${p}-parent`} value={visit.parent} names={names} errors={errors} onChange={(v) => v && onChange({ ...visit, parent: v })} />
        </Field>
        <Field id={`${p}-start-day`} label="Starts">
          <WeekdaySelect id={`${p}-start-day`} value={visit.start_weekday} errors={errors} onChange={(v) => onChange({ ...visit, start_weekday: v })} />
        </Field>
        <Field id={`${p}-start-time`} label="Start time" error={errors[`${p}-start-time`]}>
          <input
            type="time"
            {...a11y(`${p}-start-time`, errors)}
            className={inputCls}
            value={timeToInput(visit.start_time)}
            onChange={(e) => onChange({ ...visit, start_time: inputToTime(e.target.value) })}
          />
        </Field>
        <Field id={`${p}-end-day`} label="Ends">
          <WeekdaySelect id={`${p}-end-day`} value={visit.end_weekday} errors={errors} onChange={(v) => onChange({ ...visit, end_weekday: v })} />
        </Field>
        <Field id={`${p}-end-time`} label="End time" error={errors[`${p}-end-time`]}>
          <input
            type="time"
            {...a11y(`${p}-end-time`, errors)}
            className={inputCls}
            value={timeToInput(visit.end_time)}
            onChange={(e) => onChange({ ...visit, end_time: inputToTime(e.target.value) })}
          />
        </Field>
      </div>
      {visit.kind === 'month_weekends' ? (
        <fieldset className="mt-3">
          <legend className="mb-1 text-sm font-semibold text-foreground">Which weekends</legend>
          <div className="flex flex-wrap gap-2" id={`${p}-weekends`} tabIndex={-1}>
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="inline-flex items-center gap-2 rounded-lg border-2 border-border px-3 py-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={visit.weekends.includes(n)}
                  aria-describedby={errors[`${p}-weekends`] ? `${p}-weekends-error` : undefined}
                  onChange={(e) =>
                    onChange({
                      ...visit,
                      weekends: e.target.checked
                        ? [...visit.weekends, n].sort()
                        : visit.weekends.filter((w) => w !== n),
                    })
                  }
                />
                {['1st', '2nd', '3rd', '4th', '5th'][n - 1]}
              </label>
            ))}
          </div>
          {errors[`${p}-weekends`] && (
            <p id={`${p}-weekends-error`} className="mt-1 flex items-center gap-1 text-sm font-medium text-cg-error">
              <AlertCircle className="h-4 w-4" aria-hidden="true" />
              {errors[`${p}-weekends`]}
            </p>
          )}
        </fieldset>
      ) : (
        <label className="mt-3 inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={visit.every_other} onChange={(e) => onChange({ ...visit, every_other: e.target.checked })} />
          Every other week only
        </label>
      )}
      <div className="mt-3">
        <button type="button" onClick={onRemove} className="inline-flex items-center gap-1.5 text-sm font-semibold text-cg-error-dark hover:underline">
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          Remove visit {index + 1}
        </button>
      </div>
    </fieldset>
  );
}

const ASSIGNMENT_LABELS = (names: Record<ParentLetter, string>): Record<HolidayRule['assignment'], string> => ({
  A: names.A,
  B: names.B,
  A_even_years: `Alternates: ${names.A} in even years`,
  A_odd_years: `Alternates: ${names.A} in odd years`,
});

/* ---------------------------------------------------------------------------
   Page
   --------------------------------------------------------------------------- */

type LoadState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready' };

function ReviewContent() {
  const { uploadId } = useParams<{ uploadId: string }>();
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [review, setReview] = useState<CourtOrderReview | null>(null);
  const [petitionerIs, setPetitionerIs] = useState<ParentLetter>('A');
  const [rules, setRules] = useState<ScheduleRules | null>(null);
  const [terms, setTerms] = useState<CourtOrderTerms>(() => initialTerms(null, 'A'));
  const [attempted, setAttempted] = useState(false);
  const [preview, setPreview] = useState<SchedulePreview | null>(null);
  const [previewState, setPreviewState] = useState<'idle' | 'loading' | 'error' | 'invalid'>('idle');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);

  const applyReview = useCallback((r: CourtOrderReview) => {
    setReview(r);
    const tz = r.proposed_rules?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (r.adopted?.rules) {
      // Re-opening a pending plan: start from what was adopted.
      const p = r.adopted.petitioner_is || 'A';
      setPetitionerIs(p);
      setRules(r.adopted.rules);
      setTerms({ ...initialTerms(r.extraction, p), ...(r.adopted.terms || {}) });
    } else {
      setPetitionerIs('A');
      setRules(r.proposed_rules || (r.status === 'completed' ? defaultRules(tz, today) : null));
      setTerms(initialTerms(r.extraction, 'A'));
    }
    setLoad({ kind: 'ready' });
  }, []);

  const applyError = useCallback((e: unknown) => {
    const err = e as APIError;
    setLoad({
      kind: 'error',
      message: err.status === 404 ? 'We couldn’t find this court order.' : err.message || 'Something went wrong loading this order.',
    });
  }, []);

  const fetchReview = useCallback(
    () => courtOrderAPI.review(uploadId).then(applyReview, applyError),
    [uploadId, applyReview, applyError],
  );

  useEffect(() => {
    courtOrderAPI.review(uploadId).then(applyReview, applyError);
  }, [uploadId, applyReview, applyError]);

  const viewer = review?.viewer_parent ?? 'A';
  const names = useMemo<Record<ParentLetter, string>>(
    () => ({
      A: viewer === 'A' ? 'You (Parent A)' : 'Other parent (Parent A)',
      B: viewer === 'B' ? 'You (Parent B)' : 'Other parent (Parent B)',
    }),
    [viewer],
  );

  const adopted = review?.adopted ?? null;
  const someoneConfirmed = Boolean(adopted && (adopted.parent_a_confirmed || adopted.parent_b_confirmed));
  const locked = Boolean(adopted && (adopted.status !== 'pending_approval' || someoneConfirmed));
  const shownRules = locked ? adopted?.rules ?? null : rules;
  const scheduleErrors = useMemo(() => (shownRules ? validateSchedule(shownRules) : {}), [shownRules]);

  // Debounced live preview of the (edited) schedule.
  useEffect(() => {
    if (!review || review.status !== 'completed' || !shownRules) return;
    if (Object.keys(scheduleErrors).length > 0) return; // shown as 'invalid' below
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setPreviewState('loading');
      try {
        const p = await courtOrderAPI.preview(uploadId, { petitioner_is: petitionerIs, rules: shownRules }, { signal: ctrl.signal });
        setPreview(p);
        setPreviewState('idle');
      } catch {
        if (!ctrl.signal.aborted) setPreviewState('error');
      }
    }, 450);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [review, shownRules, petitionerIs, scheduleErrors, uploadId]);

  const changePetitioner = (p: ParentLetter) => {
    if (p === petitionerIs) return;
    setPetitionerIs(p);
    setRules((r) => (r ? swapRules(r) : r));
    setTerms((t) => swapTerms(t));
  };

  const updateRules = (patch: Partial<ScheduleRules>) => setRules((r) => (r ? { ...r, ...patch } : r));
  const updateTerms = (patch: Partial<CourtOrderTerms>) => setTerms((t) => ({ ...t, ...patch }));

  // Errors show inline only after the first adopt attempt; then they update live.
  const errors = useMemo<FormErrors>(
    () => (attempted && rules ? { ...validateSchedule(rules), ...validateTerms(terms) } : {}),
    [attempted, rules, terms],
  );
  const scheduleInvalid = Object.keys(scheduleErrors).length > 0;
  const shownPreviewState = scheduleInvalid ? 'invalid' : previewState;

  const openAdopt = () => {
    if (!rules) return;
    const all = { ...validateSchedule(rules), ...validateTerms(terms) };
    setAttempted(true);
    if (Object.keys(all).length > 0) {
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    setChecked(false);
    setSubmitError(null);
    setDialogOpen(true);
  };

  const adoptAndConfirm = async () => {
    if (!rules || !checked) return;
    setSubmitting(true);
    setSubmitError(null);
    let agreementId: string | null = null;
    try {
      const r = await courtOrderAPI.adopt(uploadId, { petitioner_is: petitionerIs, rules, terms: cleanTerms(terms) });
      agreementId = r.agreement_id;
      await courtOrderAPI.confirm(agreementId);
      setDialogOpen(false);
      await fetchReview();
    } catch (e) {
      const err = e as APIError;
      if (err.status === 422 && err.fields?.length) {
        setSubmitError('Some of these terms weren’t accepted. Close this, check the highlighted fields and try again.');
      } else if (err.status === 409) {
        setSubmitError('The other parent has already confirmed this plan. Reload the page to see it.');
      } else if (agreementId) {
        setSubmitError('The plan was saved, but your confirmation didn’t go through. Please try again.');
      } else {
        setSubmitError(err.message || 'Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const confirmOnly = async () => {
    if (!adopted || !checked) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await courtOrderAPI.confirm(adopted.agreement_id);
      setDialogOpen(false);
      await fetchReview();
    } catch (e) {
      setSubmitError((e as APIError).message || 'Your confirmation didn’t go through. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  /* ----- states before the form ----- */

  if (load.kind === 'loading') {
    return (
      <Shell>
        <div role="status" className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-[var(--portal-primary)]" aria-hidden="true" />
          <span className="sr-only">Loading your court order…</span>
        </div>
      </Shell>
    );
  }
  if (load.kind === 'error' || !review) {
    return (
      <Shell>
        <div role="alert" className="rounded-2xl border-2 border-cg-error-subtle bg-card p-6 text-center">
          <p className="font-bold text-foreground">{load.kind === 'error' ? load.message : 'Something went wrong.'}</p>
          <button type="button" onClick={() => { setLoad({ kind: 'loading' }); void fetchReview(); }} className="mt-4 rounded-xl border-2 border-border px-4 py-2 font-semibold">
            Try again
          </button>
        </div>
      </Shell>
    );
  }
  if (review.status !== 'completed') {
    return (
      <Shell familyFileId={review.family_file_id}>
        <div className="rounded-2xl border-2 border-border bg-card p-6 text-center" role="status">
          {review.status === 'failed' ? (
            <>
              <p className="font-bold text-foreground">We couldn&apos;t read this document.</p>
              <p className="mt-1 text-sm text-muted-foreground">Try uploading a clearer scan or the PDF from the court.</p>
              <Link href={`/agreements/court-order?familyFileId=${review.family_file_id ?? ''}`} className="mt-4 inline-block rounded-xl bg-[var(--portal-primary)] px-4 py-2 font-bold text-white">
                Upload again
              </Link>
            </>
          ) : (
            <>
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-[var(--portal-primary)]" aria-hidden="true" />
              <p className="mt-2 font-bold text-foreground">Still reading your order…</p>
              <button type="button" onClick={() => void fetchReview()} className="mt-4 rounded-xl border-2 border-border px-4 py-2 font-semibold">
                Check again
              </button>
            </>
          )}
        </div>
      </Shell>
    );
  }

  const ex: CourtOrderExtraction | null = review.extraction ?? null;
  const viewerConfirmed = adopted ? (viewer === 'A' ? adopted.parent_a_confirmed : adopted.parent_b_confirmed) : false;
  const otherConfirmed = adopted ? (viewer === 'A' ? adopted.parent_b_confirmed : adopted.parent_a_confirmed) : false;
  const inEffect = adopted && ['active', 'approved'].includes(adopted.status);
  const shownTerms = locked ? adopted?.terms ?? {} : terms;
  const petitionerName = ex?.petitioner_name;
  const respondentName = ex?.respondent_name;

  const previewBlock = (
    <Section
      id="preview"
      title="Your first 12 weeks"
      description="Who has the children each day under this plan. It updates as you edit."
    >
      <ParentLegend names={names} />
      <div aria-live="polite" className="text-sm">
        {shownPreviewState === 'loading' && (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Updating preview…
          </p>
        )}
        {shownPreviewState === 'invalid' && <p className="text-cg-amber-dark">Fix the schedule fields above to update the preview.</p>}
        {shownPreviewState === 'error' && <p className="text-cg-error-dark">The preview couldn&apos;t be loaded. Your edits are kept.</p>}
        {preview && shownPreviewState !== 'invalid' && (
          <p className="text-foreground">
            Over 12 weeks: {names.A} {preview.parent_a_days} days, {names.B} {preview.parent_b_days} days.
          </p>
        )}
      </div>
      {preview && shownPreviewState !== 'invalid' && (
        <SchedulePreviewGrid preview={preview} names={names} caption="12-week custody preview" />
      )}
      {preview?.warnings?.length ? (
        <ul className="list-disc pl-5 text-sm text-cg-amber-dark">
          {preview.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
    </Section>
  );

  /* ----- confirmation / status view (plan already confirmed by someone) ----- */

  if (locked && adopted) {
    return (
      <Shell familyFileId={review.family_file_id} filename={review.filename}>
        <ConfirmationPanel adopted={adopted} names={names} viewer={viewer} />
        {inEffect ? (
          <div className="rounded-2xl border-2 border-cg-sage/40 bg-cg-sage-subtle p-5">
            <p className="flex items-center gap-2 font-bold text-cg-sage-dark">
              <CalendarCheck className="h-5 w-5" aria-hidden="true" /> This plan is in effect and your shared calendar has been created.
            </p>
            <Link href="/schedule" className="mt-3 inline-block rounded-xl bg-[var(--portal-primary)] px-4 py-2 font-bold text-white">
              Open the calendar
            </Link>
          </div>
        ) : viewerConfirmed ? (
          <p className="rounded-2xl border-2 border-border bg-card p-5 text-foreground">
            You&apos;ve confirmed this plan. The calendar is created once the other parent confirms too.
          </p>
        ) : (
          <div className="rounded-2xl border-2 border-[var(--portal-primary)]/40 bg-card p-5">
            <p className="font-bold text-foreground">The other parent has confirmed this plan. Please check it against your court order.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              If something is wrong, don&apos;t confirm. Talk with the other parent first; it can&apos;t be edited here once confirmed.
            </p>
            <button
              type="button"
              onClick={() => { setChecked(false); setSubmitError(null); setDialogOpen(true); }}
              className="mt-4 rounded-xl bg-[var(--portal-primary)] px-5 py-2.5 font-bold text-white"
            >
              Confirm this plan
            </button>
          </div>
        )}
        <ReadOnlySummary rules={shownRules} terms={shownTerms} names={names} />
        {previewBlock}
        <ConfirmDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          checked={checked}
          onChecked={setChecked}
          submitting={submitting}
          error={submitError}
          onConfirm={confirmOnly}
          title="Confirm this parenting plan?"
          body={
            otherConfirmed
              ? 'Confirming records your agreement. The other parent has already confirmed, so your shared calendar, handoffs and reminders are created right away.'
              : 'Confirming records your agreement. The calendar is created once the other parent confirms too.'
          }
          action="Confirm"
        />
      </Shell>
    );
  }

  /* ----- edit view ----- */

  const r = rules!;
  const sched = sectionConfidence(ex, ['physical_custody', 'visitation_schedules']);
  const holidaysConf = sectionConfidence(ex, ['holiday_schedule'], { presentWhen: (e) => (e.holiday_schedule?.length ?? 0) > 0 });
  const locConf = sectionConfidence(ex, ['exchange_rules'], {
    presentWhen: (e) => Boolean(e.exchange_rules?.exchange_start_address || e.exchange_rules?.exchange_end_address),
  });
  const dmConf = sectionConfidence(ex, ['legal_custody']);
  const rofrConf = sectionConfidence(ex, ['right_of_first_refusal'], { presentWhen: (e) => Boolean(e.right_of_first_refusal) });
  const csConf = sectionConfidence(ex, ['child_support'], { presentWhen: (e) => Boolean(e.child_support) });
  const usesWeekend = r.pattern === 'every_other_weekend';
  const usesVisits = r.pattern === 'primary_with_visits';
  const usesCycle = !usesWeekend && !usesVisits;
  const assignment = ASSIGNMENT_LABELS(names);
  const patternOptions = (Object.keys(PATTERN_LABELS) as ScheduleRules['pattern'][]).filter((p) => p !== 'custom' || r.pattern === 'custom');

  return (
    <Shell familyFileId={review.family_file_id} filename={review.filename}>
      {adopted && <ConfirmationPanel adopted={adopted} names={names} viewer={viewer} />}

      <p className="text-sm text-muted-foreground">
        We read your order and filled in what we found. Check each section against the paper order, fix anything that&apos;s
        wrong, then adopt it. Nothing is added to your calendar until you&apos;ve both confirmed.
      </p>

      {review.warnings.length > 0 && (
        <div className="rounded-2xl border-2 border-cg-amber/50 bg-cg-amber-subtle p-4 text-sm">
          <p className="font-bold text-cg-amber-dark">Some parts of the order need your attention</p>
          <ul className="mt-1 list-disc pl-5 text-foreground">
            {review.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {!review.proposed_rules && !adopted && (
        <p className="rounded-2xl border-2 border-cg-amber/50 bg-cg-amber-subtle p-4 text-sm font-medium text-foreground">
          We couldn&apos;t turn this order&apos;s parenting time into a schedule automatically. Choose it below.
        </p>
      )}

      <ErrorSummary errors={errors} summaryRef={summaryRef} />

      <Section id="parties" title="Who is who" description="Court orders name a petitioner and a respondent. Tell us which one is Parent A.">
        <fieldset>
          <legend className="sr-only">Which parent is the petitioner</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(['A', 'B'] as ParentLetter[]).map((p) => (
              <label key={p} className={`flex items-start gap-3 rounded-xl border-2 p-3 text-sm ${petitionerIs === p ? 'border-[var(--portal-primary)]' : 'border-border'}`}>
                <input type="radio" name="petitioner" className="mt-1" checked={petitionerIs === p} onChange={() => changePetitioner(p)} />
                <span>
                  <span className="block font-semibold text-foreground">The petitioner is {names[p]}</span>
                  <span className="block text-muted-foreground">
                    {petitionerName ? `Petitioner: ${petitionerName}. ` : ''}
                    {respondentName ? `Respondent: ${respondentName}.` : ''}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {ex?.case_number && <p className="text-sm text-muted-foreground">Case number: {ex.case_number}</p>}
      </Section>

      <Section id="schedule" title="Regular parenting schedule" confidence={sched}>
        <Field id="rules-pattern" label="Schedule type" error={errors['rules-pattern']}>
          <select
            {...a11y('rules-pattern', errors)}
            className={inputCls}
            value={r.pattern}
            onChange={(e) => updateRules({ pattern: e.target.value as ScheduleRules['pattern'] })}
          >
            {patternOptions.map((p) => (
              <option key={p} value={p}>
                {PATTERN_LABELS[p]}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="rules-first" label={usesCycle ? 'Who starts the rotation' : 'Who the children mainly live with'}>
            <ParentSelect id="rules-first" value={r.first_parent} names={names} errors={errors} onChange={(v) => v && updateRules({ first_parent: v })} />
          </Field>
          <Field id="rules-anchor" label="Schedule starts on" error={errors['rules-anchor']} hint={usesWeekend ? 'Pick a day that starts one of the other parent’s weekends.' : undefined}>
            <input type="date" {...a11y('rules-anchor', errors, usesWeekend)} className={inputCls} value={r.anchor_date} onChange={(e) => updateRules({ anchor_date: e.target.value })} />
          </Field>
          {usesCycle && (
            <Field id="rules-exchange-time" label="Daily handoff time">
              <input
                type="time"
                {...a11y('rules-exchange-time', errors)}
                className={inputCls}
                value={timeToInput(r.exchange_time)}
                onChange={(e) => updateRules({ exchange_time: inputToTime(e.target.value) })}
              />
            </Field>
          )}
        </div>

        {usesWeekend && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="rules-wk-start-day" label="Weekend starts">
              <WeekdaySelect id="rules-wk-start-day" value={r.weekend_start_weekday} errors={errors} onChange={(v) => updateRules({ weekend_start_weekday: v })} />
            </Field>
            <Field id="rules-wk-start-time" label="At">
              <input type="time" {...a11y('rules-wk-start-time', errors)} className={inputCls} value={timeToInput(r.weekend_start_time)} onChange={(e) => updateRules({ weekend_start_time: inputToTime(e.target.value) })} />
            </Field>
            <Field id="rules-wk-end-day" label="Weekend ends">
              <WeekdaySelect id="rules-wk-end-day" value={r.weekend_end_weekday} errors={errors} onChange={(v) => updateRules({ weekend_end_weekday: v })} />
            </Field>
            <Field id="rules-wk-end-time" label="At">
              <input type="time" {...a11y('rules-wk-end-time', errors)} className={inputCls} value={timeToInput(r.weekend_end_time)} onChange={(e) => updateRules({ weekend_end_time: inputToTime(e.target.value) })} />
            </Field>
          </div>
        )}

        {usesVisits && (
          <div className="space-y-3" id="rules-visits" tabIndex={-1}>
            {r.visits.map((v, i) => (
              <VisitEditor
                key={i}
                index={i}
                visit={v}
                names={names}
                errors={errors}
                onChange={(nv) => updateRules({ visits: r.visits.map((x, j) => (j === i ? nv : x)) })}
                onRemove={() => updateRules({ visits: r.visits.filter((_, j) => j !== i) })}
              />
            ))}
            {errors['rules-visits'] && (
              <p className="flex items-center gap-1 text-sm font-medium text-cg-error">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                {errors['rules-visits']}
              </p>
            )}
            <button
              type="button"
              onClick={() =>
                updateRules({
                  visits: [
                    ...r.visits,
                    {
                      kind: 'weekly',
                      parent: r.first_parent === 'A' ? 'B' : 'A',
                      start_weekday: 2,
                      start_time: '15:00:00',
                      end_weekday: 2,
                      end_time: '19:00:00',
                      every_other: false,
                      weekends: [],
                    },
                  ],
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border-2 border-border px-3 py-1.5 text-sm font-semibold"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Add a visit
            </button>
          </div>
        )}
      </Section>

      <Section
        id="holidays"
        title="Holidays and school breaks"
        description="Holidays replace the regular schedule. Summer and school breaks can follow their own pattern."
        confidence={holidaysConf}
      >
        <h3 className="text-sm font-bold text-foreground">Holidays</h3>
        {r.holidays.length === 0 && <p className="text-sm text-muted-foreground">No holidays. The regular schedule applies all year.</p>}
        <ul className="space-y-3">
          {r.holidays.map((h, i) => {
            const set = (patch: Partial<HolidayRule>) => updateRules({ holidays: r.holidays.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <li key={i} className="rounded-xl border border-border p-3">
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem]">
                  <Field id={`holiday-${i}-name`} label="Holiday" error={errors[`holiday-${i}-name`]}>
                    <input {...a11y(`holiday-${i}-name`, errors)} className={inputCls} value={h.name} onChange={(e) => set({ name: e.target.value })} />
                  </Field>
                  <Field id={`holiday-${i}-assign`} label="With">
                    <select {...a11y(`holiday-${i}-assign`, errors)} className={inputCls} value={h.assignment} onChange={(e) => set({ assignment: e.target.value as HolidayRule['assignment'] })}>
                      {(Object.keys(assignment) as HolidayRule['assignment'][]).map((k) => (
                        <option key={k} value={k}>
                          {assignment[k]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field id={`holiday-${i}-duration`} label="Days" error={errors[`holiday-${i}-duration`]}>
                    <input type="number" min={1} max={60} {...a11y(`holiday-${i}-duration`, errors)} className={inputCls} value={h.duration_days} onChange={(e) => set({ duration_days: Number(e.target.value) })} />
                  </Field>
                </div>
                {h.date_kind === 'fixed' && (
                  <div className="mt-3">
                    <MonthDay idPrefix={`holiday-${i}`} label="Date" month={h.month} day={h.day} errors={errors} errorKey={`holiday-${i}-day`} onChange={(m, d) => set({ month: m, day: d })} />
                  </div>
                )}
                <button type="button" onClick={() => updateRules({ holidays: r.holidays.filter((_, j) => j !== i) })} className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-cg-error-dark hover:underline">
                  <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove {h.name || `holiday ${i + 1}`}
                </button>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          onClick={() =>
            updateRules({
              holidays: [
                ...r.holidays,
                { name: '', date_kind: 'fixed', month: 1, day: 1, start_offset_days: 0, duration_days: 1, start_time: '09:00:00', end_time: '18:00:00', assignment: 'A_even_years' },
              ],
            })
          }
          className="inline-flex items-center gap-1.5 rounded-lg border-2 border-border px-3 py-1.5 text-sm font-semibold"
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> Add a holiday
        </button>

        <h3 className="pt-2 text-sm font-bold text-foreground">Summer and school breaks</h3>
        {r.seasons.length === 0 && <p className="text-sm text-muted-foreground">None. The regular schedule continues through breaks.</p>}
        <ul className="space-y-3">
          {r.seasons.map((s, i) => {
            const set = (patch: Partial<SeasonOverride>) => updateRules({ seasons: r.seasons.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <li key={i} className="rounded-xl border border-border p-3 space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field id={`season-${i}-name`} label="Break" error={errors[`season-${i}-name`]}>
                    <input {...a11y(`season-${i}-name`, errors)} className={inputCls} value={s.name} onChange={(e) => set({ name: e.target.value })} />
                  </Field>
                  <Field id={`season-${i}-pattern`} label="Pattern during the break" error={errors[`season-${i}-pattern`]}>
                    <select {...a11y(`season-${i}-pattern`, errors)} className={inputCls} value={s.pattern} onChange={(e) => set({ pattern: e.target.value as SeasonOverride['pattern'], custom_cycle: null })}>
                      {(['week_on_week_off', '2-2-3', '2-2-5-5', '3-4-4-3'] as const).map((p) => (
                        <option key={p} value={p}>
                          {PATTERN_LABELS[p]}
                        </option>
                      ))}
                      {s.pattern === 'custom' && <option value="custom">{PATTERN_LABELS.custom}</option>}
                    </select>
                  </Field>
                  <Field id={`season-${i}-first`} label="Starts with">
                    <ParentSelect id={`season-${i}-first`} value={s.first_parent} names={names} errors={errors} onChange={(v) => v && set({ first_parent: v })} />
                  </Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <MonthDay idPrefix={`season-${i}-s`} label="From" month={s.start_month} day={s.start_day} errors={errors} errorKey={`season-${i}-start`} onChange={(m, d) => set({ start_month: m, start_day: d })} />
                  <MonthDay idPrefix={`season-${i}-e`} label="Until" month={s.end_month} day={s.end_day} errors={errors} errorKey={`season-${i}-end`} onChange={(m, d) => set({ end_month: m, end_day: d })} />
                </div>
                <button type="button" onClick={() => updateRules({ seasons: r.seasons.filter((_, j) => j !== i) })} className="inline-flex items-center gap-1.5 text-sm font-semibold text-cg-error-dark hover:underline">
                  <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove {s.name || `break ${i + 1}`}
                </button>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          onClick={() =>
            updateRules({
              seasons: [...r.seasons, { name: 'Summer', start_month: 6, start_day: 15, end_month: 8, end_day: 15, pattern: 'week_on_week_off', custom_cycle: null, first_parent: 'A' }],
            })
          }
          className="inline-flex items-center gap-1.5 rounded-lg border-2 border-border px-3 py-1.5 text-sm font-semibold"
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> Add a summer or school break
        </button>
      </Section>

      {previewBlock}

      <Section id="exchange" title="Exchange location" confidence={locConf}>
        <Field id="terms-location" label="Where handoffs happen" error={errors['terms-location']} hint="Leave blank if you'll agree on it each time.">
          <input {...a11y('terms-location', errors, true)} className={inputCls} value={terms.exchange_location ?? ''} maxLength={500} onChange={(e) => updateTerms({ exchange_location: e.target.value })} />
        </Field>
        {ex?.exchange_rules?.other_rules && <p className="text-sm text-muted-foreground">The order also says: {ex.exchange_rules.other_rules}</p>}
      </Section>

      <Section id="decisions" title="Decision-making" description="Who makes major decisions such as school, health care and religion (legal custody)." confidence={dmConf}>
        <Field id="terms-dm" label="Major decisions are made by">
          <select
            {...a11y('terms-dm', errors)}
            className={inputCls}
            value={terms.decision_making ?? ''}
            onChange={(e) => updateTerms({ decision_making: (e.target.value || null) as CourtOrderTerms['decision_making'] })}
          >
            <option value="">Not stated</option>
            <option value="joint">Both parents together (joint)</option>
            <option value="A">{names.A}</option>
            <option value="B">{names.B}</option>
            <option value="other">Something else (describe below)</option>
          </select>
        </Field>
        <Field id="terms-dm-notes" label="Notes (optional)">
          <textarea {...a11y('terms-dm-notes', errors)} rows={2} maxLength={2000} className={inputCls} value={terms.decision_making_notes ?? ''} onChange={(e) => updateTerms({ decision_making_notes: e.target.value })} />
        </Field>
      </Section>

      <Section
        id="rofr"
        title="Right of first refusal"
        description="If a parent can't care for the children for a while, they offer the time to the other parent before a sitter."
        confidence={rofrConf}
      >
        <label className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
          <input
            type="checkbox"
            checked={Boolean(terms.right_of_first_refusal?.enabled)}
            onChange={(e) => updateTerms({ right_of_first_refusal: { ...(terms.right_of_first_refusal ?? { enabled: false }), enabled: e.target.checked } })}
          />
          The order includes a right of first refusal
        </label>
        {terms.right_of_first_refusal?.enabled && (
          <Field id="terms-rofr-hours" label="Applies when a parent is away for at least (hours)" error={errors['terms-rofr-hours']}>
            <input
              type="number"
              min={0}
              max={168}
              step={0.5}
              {...a11y('terms-rofr-hours', errors)}
              className={`${inputCls} sm:w-40`}
              value={terms.right_of_first_refusal.threshold_hours ?? ''}
              onChange={(e) =>
                updateTerms({
                  right_of_first_refusal: { ...terms.right_of_first_refusal!, threshold_hours: e.target.value === '' ? null : Number(e.target.value) },
                })
              }
            />
          </Field>
        )}
      </Section>

      <Section
        id="support"
        title="Child support"
        description="Recorded with your plan for reference. No payments are set up from it."
        confidence={csConf}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Field id="terms-cs-payer" label="Paid by">
            <ParentSelect
              id="terms-cs-payer"
              value={terms.child_support?.payer}
              names={names}
              errors={errors}
              allowNone="Not stated"
              onChange={(v) => updateTerms({ child_support: { ...(terms.child_support ?? {}), payer: v } })}
            />
          </Field>
          <Field id="terms-cs-amount" label="Amount ($)" error={errors['terms-cs-amount']}>
            <input
              type="number"
              min={0}
              step={0.01}
              inputMode="decimal"
              {...a11y('terms-cs-amount', errors)}
              className={inputCls}
              value={terms.child_support?.amount ?? ''}
              onChange={(e) => updateTerms({ child_support: { ...(terms.child_support ?? {}), amount: e.target.value === '' ? null : Number(e.target.value) } })}
            />
          </Field>
          <Field id="terms-cs-frequency" label="How often">
            <select
              {...a11y('terms-cs-frequency', errors)}
              className={inputCls}
              value={terms.child_support?.frequency ?? ''}
              onChange={(e) =>
                updateTerms({ child_support: { ...(terms.child_support ?? {}), frequency: (e.target.value || null) as 'monthly' | null } })
              }
            >
              <option value="">Not stated</option>
              <option value="monthly">Monthly</option>
              <option value="biweekly">Every two weeks</option>
              <option value="weekly">Weekly</option>
              <option value="other">Other</option>
            </select>
          </Field>
        </div>
      </Section>

      <div className="sticky bottom-20 lg:bottom-4 z-10 rounded-2xl border-2 border-border bg-card/95 p-4 shadow-lg backdrop-blur-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {adopted ? 'You adopted this plan earlier. Adopting again saves your changes.' : 'Checked everything against the order?'}
          </p>
          <button type="button" onClick={openAdopt} className="rounded-xl bg-[var(--portal-primary)] px-5 py-2.5 font-bold text-white shadow-md hover:shadow-lg">
            Adopt this plan
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        checked={checked}
        onChecked={setChecked}
        submitting={submitting}
        error={submitError}
        onConfirm={adoptAndConfirm}
        title="Adopt this parenting plan?"
        body="Adopting records your confirmation. The calendar is created once the other parent confirms too."
        action="Adopt and confirm"
        extra={
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>The other parent is asked to check the same plan.</li>
            <li>Until they confirm, nothing changes on your calendar.</li>
            <li>Child support is recorded for reference only; no payments are set up.</li>
          </ul>
        }
      />
    </Shell>
  );
}

/* ---------------------------------------------------------------------------
   Shared pieces for the confirm/status views
   --------------------------------------------------------------------------- */

function ConfirmationPanel({
  adopted,
  names,
  viewer,
}: {
  adopted: NonNullable<CourtOrderReview['adopted']>;
  names: Record<ParentLetter, string>;
  viewer: ParentLetter;
}) {
  const rows: { p: ParentLetter; done: boolean }[] = [
    { p: viewer, done: viewer === 'A' ? adopted.parent_a_confirmed : adopted.parent_b_confirmed },
    { p: viewer === 'A' ? 'B' : 'A', done: viewer === 'A' ? adopted.parent_b_confirmed : adopted.parent_a_confirmed },
  ];
  return (
    <section aria-labelledby="confirm-title" className="rounded-2xl border-2 border-border bg-card p-5 shadow-sm">
      <h2 id="confirm-title" className="font-bold text-foreground">
        Confirmations
      </h2>
      <ul className="mt-2 space-y-1.5">
        {rows.map(({ p, done }) => (
          <li key={p} className="flex items-center gap-2 text-sm">
            {done ? (
              <CheckCircle className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
            ) : (
              <Circle className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            )}
            <span className="text-foreground">
              {names[p]}: {done ? 'confirmed' : 'not confirmed yet'}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReadOnlySummary({
  rules,
  terms,
  names,
}: {
  rules: ScheduleRules | null;
  terms: CourtOrderTerms;
  names: Record<ParentLetter, string>;
}) {
  const assignment = ASSIGNMENT_LABELS(names);
  const dm = terms.decision_making;
  const cs = terms.child_support;
  const rows: [string, string][] = [];
  if (rules) {
    rows.push(['Schedule', PATTERN_LABELS[rules.pattern]]);
    rows.push([rules.pattern === 'primary_with_visits' || rules.pattern === 'every_other_weekend' ? 'Children mainly live with' : 'Rotation starts with', names[rules.first_parent]]);
    rows.push(['Starts on', rules.anchor_date]);
    if (rules.holidays.length) rows.push(['Holidays', rules.holidays.map((h) => `${h.name}: ${assignment[h.assignment]}`).join('; ')]);
    if (rules.seasons.length) rows.push(['Breaks', rules.seasons.map((s) => `${s.name}: ${PATTERN_LABELS[s.pattern]}`).join('; ')]);
  }
  rows.push(['Exchange location', terms.exchange_location || 'Not set']);
  rows.push(['Decision-making', dm === 'joint' ? 'Both parents (joint)' : dm === 'A' || dm === 'B' ? names[dm] : dm === 'other' ? terms.decision_making_notes || 'As the order states' : 'Not stated']);
  rows.push([
    'Right of first refusal',
    terms.right_of_first_refusal?.enabled
      ? `Yes${terms.right_of_first_refusal.threshold_hours ? `, ${terms.right_of_first_refusal.threshold_hours}+ hours` : ''}`
      : 'No',
  ]);
  rows.push([
    'Child support (recorded only)',
    cs && (cs.payer || cs.amount != null)
      ? `${cs.payer ? names[cs.payer] : 'A parent'} pays ${cs.amount != null ? `$${cs.amount.toFixed(2)}` : 'an amount'}${cs.frequency ? ` ${cs.frequency}` : ''}`
      : 'Not stated',
  ]);
  return (
    <section aria-labelledby="summary-title" className="rounded-2xl border-2 border-border bg-card p-5 shadow-sm">
      <h2 id="summary-title" className="text-lg font-bold text-foreground">
        The plan
      </h2>
      <dl className="mt-3 divide-y divide-border">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-1 py-2 sm:grid-cols-[14rem_1fr]">
            <dt className="text-sm font-semibold text-muted-foreground">{k}</dt>
            <dd className="text-sm text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ConfirmDialog({
  open,
  onOpenChange,
  checked,
  onChecked,
  submitting,
  error,
  onConfirm,
  title,
  body,
  action,
  extra,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  checked: boolean;
  onChecked: (v: boolean) => void;
  submitting: boolean;
  error: string | null;
  onConfirm: () => void;
  title: string;
  body: string;
  action: string;
  extra?: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(v) => !submitting && onOpenChange(v)}>
      <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="text-base text-foreground">{body}</DialogDescription>
        </DialogHeader>
        {extra}
        <label className="flex items-start gap-3 rounded-xl border-2 border-border p-3 text-sm">
          <input type="checkbox" className="mt-0.5" checked={checked} onChange={(e) => onChecked(e.target.checked)} />
          <span>
            I&apos;ve checked this plan against my court order. I understand CommonGround isn&apos;t a lawyer and this doesn&apos;t
            change what the court ordered.
          </span>
        </label>
        {error && (
          <p role="alert" className="flex items-start gap-2 text-sm font-medium text-cg-error">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <button type="button" disabled={submitting} onClick={() => onOpenChange(false)} className="rounded-xl border-2 border-border px-4 py-2 font-semibold">
            Go back
          </button>
          <button
            type="button"
            disabled={!checked || submitting}
            onClick={onConfirm}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--portal-primary)] px-4 py-2 font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {action}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Shell({ children, familyFileId, filename }: { children: ReactNode; familyFileId?: string | null; filename?: string | null }) {
  return (
    <div className="min-h-screen bg-background pb-28 lg:pb-8">
      <Navigation />
      <main className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:py-8">
        <div className="flex items-center gap-3">
          <Link
            href={familyFileId ? `/agreements/court-order?familyFileId=${encodeURIComponent(familyFileId)}` : '/agreements'}
            className="-ml-2 rounded-xl p-2 hover:bg-muted"
            aria-label="Back to court orders"
          >
            <ChevronLeft className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
              Review your court order
            </h1>
            {filename && <p className="truncate text-sm text-muted-foreground">{filename}</p>}
          </div>
        </div>
        {children}
      </main>
    </div>
  );
}

export default function CourtOrderReviewPage() {
  return (
    <ProtectedRoute>
      <ReviewContent />
    </ProtectedRoute>
  );
}
