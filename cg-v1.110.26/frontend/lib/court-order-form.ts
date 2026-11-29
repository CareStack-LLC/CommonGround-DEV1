/**
 * Pure helpers for the court-order review form: prefill from the extraction,
 * swap parents when the petitioner changes, per-section confidence, and
 * validation. No React or network code, so it can be unit-tested with node.
 */

import type {
  CourtOrderExtraction,
  CourtOrderTerms,
  HolidayRule,
  ParentLetter,
  ScheduleRules,
} from './court-order-api';

export const PATTERN_LABELS: Record<ScheduleRules['pattern'], string> = {
  primary_with_visits: 'One home, with visits (as most court orders say)',
  every_other_weekend: 'Every other weekend',
  week_on_week_off: 'Week on, week off',
  '2-2-3': '2-2-3 rotation',
  '2-2-5-5': '2-2-5-5 rotation',
  '3-4-4-3': '3-4-4-3 rotation',
  custom: 'Custom repeating cycle',
};

export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const other = (p: ParentLetter): ParentLetter => (p === 'A' ? 'B' : 'A');

/** "HH:MM:SS" <-> the "HH:MM" an <input type="time"> uses. */
export const timeToInput = (t: string | undefined | null) => (t ? t.slice(0, 5) : '');
export const inputToTime = (v: string) => (v.length === 5 ? `${v}:00` : v);

/** Map a petitioner/respondent word from the order onto A/B. */
export function partyToParent(party: string | null | undefined, petitionerIs: ParentLetter): ParentLetter | null {
  const p = (party || '').toLowerCase();
  if (p === 'petitioner') return petitionerIs;
  if (p === 'respondent') return other(petitionerIs);
  return null;
}

export function initialTerms(ex: CourtOrderExtraction | null | undefined, petitionerIs: ParentLetter): CourtOrderTerms {
  const legal = (ex?.legal_custody || '').toLowerCase();
  const decision: CourtOrderTerms['decision_making'] =
    legal === 'joint' ? 'joint' : partyToParent(legal, petitionerIs) ?? (legal ? 'other' : null);
  const freq = (ex?.child_support?.frequency || '').toLowerCase();
  return {
    exchange_location: ex?.exchange_rules?.exchange_start_address || ex?.exchange_rules?.exchange_end_address || '',
    decision_making: decision,
    decision_making_notes: '',
    right_of_first_refusal: {
      enabled: Boolean(ex?.right_of_first_refusal?.enabled),
      threshold_hours: ex?.right_of_first_refusal?.threshold_hours ?? null,
      notes: ex?.right_of_first_refusal?.notes ?? '',
    },
    child_support: {
      payer: partyToParent(ex?.child_support?.payer, petitionerIs),
      amount: ex?.child_support?.amount ?? null,
      frequency: (['weekly', 'biweekly', 'monthly', 'other'] as const).find((f) => f === freq) ?? null,
      notes: ex?.child_support?.notes ?? '',
    },
  };
}

function swapAssignment(a: HolidayRule['assignment']): HolidayRule['assignment'] {
  return ({ A: 'B', B: 'A', A_even_years: 'A_odd_years', A_odd_years: 'A_even_years' } as const)[a];
}

/** The same plan with parents A and B exchanged (used when the petitioner changes). */
export function swapRules(r: ScheduleRules): ScheduleRules {
  return {
    ...r,
    first_parent: other(r.first_parent),
    custom_cycle: r.custom_cycle ? r.custom_cycle.map(other) : r.custom_cycle,
    visits: r.visits.map((v) => ({ ...v, parent: other(v.parent) })),
    holidays: r.holidays.map((h) => ({ ...h, assignment: swapAssignment(h.assignment) })),
    seasons: r.seasons.map((s) => ({
      ...s,
      first_parent: other(s.first_parent),
      custom_cycle: s.custom_cycle ? s.custom_cycle.map(other) : s.custom_cycle,
    })),
  };
}

export function swapTerms(t: CourtOrderTerms): CourtOrderTerms {
  const dm = t.decision_making;
  return {
    ...t,
    decision_making: dm === 'A' || dm === 'B' ? other(dm) : dm,
    child_support: t.child_support
      ? { ...t.child_support, payer: t.child_support.payer ? other(t.child_support.payer) : t.child_support.payer }
      : t.child_support,
  };
}

export function defaultRules(timezone: string, today: string): ScheduleRules {
  return {
    pattern: 'week_on_week_off',
    anchor_date: today,
    timezone,
    exchange_time: '18:00:00',
    first_parent: 'A',
    custom_cycle: null,
    weekend_start_weekday: 4,
    weekend_start_time: '18:00:00',
    weekend_end_weekday: 6,
    weekend_end_time: '18:00:00',
    visits: [],
    holidays: [],
    seasons: [],
  };
}

export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'flagged' | 'missing';

/**
 * Confidence for a form section built from one or more extraction fields.
 * Uses per-field scores when the extraction has them, else falls back to
 * fields_needing_review plus the overall score.
 */
export function sectionConfidence(
  ex: CourtOrderExtraction | null | undefined,
  keys: string[],
  opts: { presentWhen?: (ex: CourtOrderExtraction) => boolean } = {},
): { level: ConfidenceLevel; score: number | null } {
  if (!ex) return { level: 'missing', score: null };
  if (opts.presentWhen && !opts.presentWhen(ex)) return { level: 'missing', score: null };
  const flagged = (ex.fields_needing_review || []).some((f) =>
    keys.some((k) => f === k || f.startsWith(`${k}.`) || f.startsWith(`${k}[`)),
  );
  const scores = keys
    .map((k) => ex.field_confidence?.[k])
    .filter((v): v is number => typeof v === 'number');
  const score = scores.length ? Math.min(...scores) : ex.extraction_confidence ?? null;
  if (flagged) return { level: 'flagged', score };
  if (score === null) return { level: 'medium', score };
  if (score >= 0.85) return { level: 'high', score };
  if (score >= 0.6) return { level: 'medium', score };
  return { level: 'low', score };
}

export type FormErrors = Record<string, string>;

function validMonthDay(month: number | null | undefined, day: number | null | undefined): boolean {
  if (!month || !day || month < 1 || month > 12 || day < 1) return false;
  const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= max;
}

/** Errors keyed by the id of the input they belong to (the summary links to them). */
export function validateSchedule(r: ScheduleRules): FormErrors {
  const e: FormErrors = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.anchor_date || '')) e['rules-anchor'] = 'Enter the date the schedule starts.';
  if (r.pattern === 'primary_with_visits' && r.visits.length === 0) {
    e['rules-visits'] = 'Add at least one visit, or choose a different schedule.';
  }
  if (r.pattern === 'custom' && !(r.custom_cycle && r.custom_cycle.length > 0)) {
    e['rules-pattern'] = 'A custom cycle needs at least one day. Choose another schedule or set it up in the agreement builder.';
  }
  r.visits.forEach((v, i) => {
    if (v.kind === 'month_weekends' && v.weekends.length === 0) {
      e[`visit-${i}-weekends`] = `Visit ${i + 1}: choose which weekends of the month.`;
    }
    if (!v.start_time) e[`visit-${i}-start-time`] = `Visit ${i + 1}: enter a start time.`;
    if (!v.end_time) e[`visit-${i}-end-time`] = `Visit ${i + 1}: enter an end time.`;
  });
  r.holidays.forEach((h, i) => {
    if (!h.name.trim()) e[`holiday-${i}-name`] = `Holiday ${i + 1}: enter a name.`;
    if (h.date_kind === 'fixed' && !validMonthDay(h.month, h.day)) {
      e[`holiday-${i}-day`] = `${h.name || `Holiday ${i + 1}`}: enter a real date.`;
    }
    if (!(h.duration_days >= 1 && h.duration_days <= 60)) {
      e[`holiday-${i}-duration`] = `${h.name || `Holiday ${i + 1}`}: length must be 1 to 60 days.`;
    }
  });
  r.seasons.forEach((s, i) => {
    if (!s.name.trim()) e[`season-${i}-name`] = `Break ${i + 1}: enter a name.`;
    if (!validMonthDay(s.start_month, s.start_day)) e[`season-${i}-start`] = `${s.name || `Break ${i + 1}`}: enter a real start date.`;
    if (!validMonthDay(s.end_month, s.end_day)) e[`season-${i}-end`] = `${s.name || `Break ${i + 1}`}: enter a real end date.`;
    if (s.pattern === 'custom') e[`season-${i}-pattern`] = `${s.name || `Break ${i + 1}`}: choose a repeating pattern.`;
  });
  return e;
}

export function validateTerms(t: CourtOrderTerms): FormErrors {
  const e: FormErrors = {};
  if ((t.exchange_location || '').length > 500) e['terms-location'] = 'Keep the exchange location under 500 characters.';
  const hrs = t.right_of_first_refusal?.threshold_hours;
  if (t.right_of_first_refusal?.enabled && hrs != null && (hrs < 0 || hrs > 168)) {
    e['terms-rofr-hours'] = 'First-refusal hours must be between 0 and 168.';
  }
  const amt = t.child_support?.amount;
  if (amt != null && (Number.isNaN(amt) || amt < 0 || amt > 1_000_000)) {
    e['terms-cs-amount'] = 'Enter a child support amount of 0 or more.';
  }
  return e;
}

/** Terms with empty strings removed, as the API stores them. */
export function cleanTerms(t: CourtOrderTerms): CourtOrderTerms {
  const s = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
  const cs = t.child_support;
  const rofr = t.right_of_first_refusal;
  return {
    exchange_location: s(t.exchange_location),
    decision_making: t.decision_making ?? null,
    decision_making_notes: s(t.decision_making_notes),
    right_of_first_refusal: rofr
      ? { enabled: rofr.enabled, threshold_hours: rofr.enabled ? rofr.threshold_hours ?? null : null, notes: s(rofr.notes) }
      : null,
    child_support:
      cs && (cs.payer || cs.amount != null || s(cs.notes))
        ? { payer: cs.payer ?? null, amount: cs.amount ?? null, frequency: cs.frequency ?? null, notes: s(cs.notes) }
        : null,
  };
}
