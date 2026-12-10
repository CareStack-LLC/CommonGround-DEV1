/**
 * Plans: the frontend's single data source for what each plan includes.
 *
 * Values (on/off, limits, prices) come from `plan-matrix.json`, which mirrors
 * the backend `feature_gate.plan_matrix()`. A backend test fails if the two
 * differ, so never edit the JSON by hand; regenerate it from the backend:
 *
 *   python -m app.services.feature_gate > ../frontend/lib/plans/plan-matrix.json
 *
 * Labels and marketing copy live here. Enforcement is always on the server;
 * these helpers only decide what to show.
 */
import matrix from './plan-matrix.json';
import { errorCodeFromBody } from '@/lib/error-code';

export type PlanCode = 'web_starter' | 'plus' | 'complete';
export type FeatureValue = boolean | number | string;
export type FeatureKey = keyof typeof matrix.features;

export interface PlanInfo {
  code: PlanCode;
  name: string;
  price_monthly: number;
  price_annual: number;
  trial_days: number;
}

export const PLAN_ORDER: PlanCode[] = ['web_starter', 'plus', 'complete'];
export const PLANS: PlanInfo[] = matrix.plans as PlanInfo[];
export const FEATURE_MATRIX: Record<FeatureKey, Record<PlanCode, FeatureValue>> =
  matrix.features as Record<FeatureKey, Record<PlanCode, FeatureValue>>;

/** Older feature keys, mapped to today's keys. Identical to the backend map. */
export const LEGACY_FEATURE_ALIASES: Record<string, FeatureKey> = {
  kidcoms_access: 'kidspace',
  theater_mode: 'watch_together',
  court_reporting: 'court_reports',
  pdf_summaries: 'exports_pdf',
  parent_voice_call: 'parent_calls',
  parent_video_call: 'parent_calls',
  aria_advanced: 'aria_rewrites',
  silent_handoff_gps: 'silent_handoff',
  timebridge_calendar: 'manual_calendar',
  custody_dashboard: 'custody_tracker',
  aria_manual_sentiment: 'aria_safety_check',
};

const LEGACY_TIER_ALIASES: Record<string, PlanCode> = {
  starter: 'web_starter',
  free: 'web_starter',
  essential: 'web_starter',
  family_plus: 'complete',
};

export function canonicalFeature(feature: string): string {
  return LEGACY_FEATURE_ALIASES[feature] ?? feature;
}

export function canonicalPlan(tier: string | null | undefined): PlanCode {
  if (!tier) return 'web_starter';
  const t = LEGACY_TIER_ALIASES[tier] ?? tier;
  return (PLAN_ORDER as string[]).includes(t) ? (t as PlanCode) : 'web_starter';
}

export function planRank(tier: string | null | undefined): number {
  return PLAN_ORDER.indexOf(canonicalPlan(tier));
}

export function planInfo(code: string | null | undefined): PlanInfo {
  const c = canonicalPlan(code);
  return PLANS.find((p) => p.code === c) ?? PLANS[0];
}

export function planName(code: string | null | undefined): string {
  return planInfo(code).name;
}

function isKnownFeature(feature: string): feature is FeatureKey {
  return Object.prototype.hasOwnProperty.call(FEATURE_MATRIX, feature);
}

/** The value of `feature` on `plan` (false for unknown features). */
export function limit(plan: string | null | undefined, feature: string): FeatureValue {
  const key = canonicalFeature(feature);
  if (!isKnownFeature(key)) return false;
  return FEATURE_MATRIX[key][canonicalPlan(plan)];
}

export function valueAllows(value: FeatureValue | undefined): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value > 0;
  return Boolean(value);
}

export function planAllows(plan: string | null | undefined, feature: string): boolean {
  return valueAllows(limit(plan, feature));
}

/** The lowest plan on which `feature` is on, or null for unknown features. */
export function requiredPlan(feature: string): PlanCode | null {
  const key = canonicalFeature(feature);
  if (!isKnownFeature(key)) return null;
  return PLAN_ORDER.find((p) => planAllows(p, key)) ?? null;
}

export function formatPrice(amount: number): string {
  return amount === 0 ? '$0' : `$${amount.toFixed(2)}`;
}

/** Short names for features, used in upgrade prompts and comparison tables. */
export const FEATURE_LABELS: Record<FeatureKey, string> = {
  messaging: 'Messages with the other parent',
  aria_safety_check: 'ARIA safety check on every message',
  manual_calendar: 'Shared calendar',
  silent_handoff: 'Handoff check-in (GPS)',
  custody_tracker: 'Custody tracker',
  clearfund_expense_log: 'Expense log and split',
  aria_rewrites: 'ARIA suggested rewrites',
  auto_scheduling: 'Automatic schedule from your agreement or court order',
  reminders: 'Reminders',
  clearfund_payments: 'ClearFund card payments',
  expense_approval: 'Expense approval',
  exports_pdf: 'PDF exports',
  agreement_builder: 'Agreement builder (PDF download on Plus)',
  quick_accords: 'QuickAccords',
  parent_calls: 'Voice and video calls with the other parent',
  kidspace: 'KidSpace for your children',
  kidspace_calls: 'Video calls with your children',
  kidspace_games: 'Games together',
  kidspace_library: 'Age-filtered videos and books',
  screen_time: 'Screen time controls',
  circle: 'Circle: approved family and friends',
  watch_together: 'Watch together',
  supervised_visits: 'Supervised visits',
  court_reports: 'Detailed case reports',
  professional_access: 'Share with your attorney or mediator',
  priority_support: 'Priority support',
  circle_contacts_limit: 'Circle contacts',
  family_files_limit: 'Family files',
  attachment_quota_mb: 'Attachment storage',
  attachment_types: 'Attachment types',
  messages_per_minute: 'Messages per minute',
  uploads_per_day: 'Uploads per day',
};

export function featureLabel(feature: string): string {
  const key = canonicalFeature(feature);
  return isKnownFeature(key) ? FEATURE_LABELS[key] : feature;
}

function formatStorage(mb: number): string {
  return mb >= 1024 ? `${Math.round(mb / 1024)} GB` : `${mb} MB`;
}

/** One line per plan for the pricing card and billing page, built from the matrix. */
export interface PlanStory {
  code: PlanCode;
  /** Who this plan is for, in the parent's words. */
  forWhom: string;
  /** One-line promise. */
  headline: string;
  /** "Everything in X, plus:" (null for the free plan). */
  includesPrevious: PlanCode | null;
  /** Feature bullets: only what this plan adds over the previous one. */
  bullets: string[];
}

export function planStories(): PlanStory[] {
  const files = (p: PlanCode) => Number(limit(p, 'family_files_limit'));
  const storage = (p: PlanCode) => formatStorage(Number(limit(p, 'attachment_quota_mb')));
  const circleMax = Number(limit('complete', 'circle_contacts_limit'));
  return [
    {
      code: 'web_starter',
      forWhom: 'You need to talk to the other parent and keep a record, without it turning into a fight.',
      headline: 'Talk and keep track',
      includesPrevious: null,
      bullets: [
        'Messages with the other parent, checked by ARIA before they send',
        'Threats are blocked. Heated messages are flagged so you can edit them',
        'Shared calendar you fill in yourself',
        'Handoff check-in with GPS',
        'Custody tracker',
        'Log shared expenses and split them',
        'The agreement builder: your custody agreement, section by section, approved by both parents. Downloading it as a PDF is part of Plus',
        `${files('web_starter')} family file`,
        `${storage('web_starter')} of image attachments`,
      ],
    },
    {
      code: 'plus',
      forWhom: 'You want the schedule to run itself, and your kids to be able to reach you from either home.',
      headline: 'Less admin. Kids stay close.',
      includesPrevious: 'web_starter',
      bullets: [
        'ARIA suggests a calmer rewrite when a message is flagged',
        'Schedule built from your agreement or court order',
        'Reminders before handoffs and events',
        'Pay shared expenses by card, with approval from the other parent',
        'PDF exports, including your agreement',
        'QuickAccords for short side agreements',
        'Voice and video calls with the other parent',
        'KidSpace: your children get their own login to chat, call, and play games with you',
        'A small, age-filtered library of videos and books, and screen time controls',
        `${storage('plus')} of attachments, any file type`,
      ],
    },
    {
      code: 'complete',
      forWhom: 'Grandparents and other trusted adults are part of your kids’ lives, or your case is in court.',
      headline: 'The whole family, with records you can share',
      includesPrevious: 'plus',
      bullets: [
        `Circle: up to ${circleMax} approved adults, like grandparents, can chat and call your kids. Approval follows your family setting (both parents by default). ARIA checks their messages before delivery and their calls live`,
        'Watch together',
        'Supervised visits',
        'Detailed case reports',
        'Share your case with your attorney or mediator',
        'Priority support',
        `Up to ${files('complete')} family files`,
        `${storage('complete')} of attachments`,
      ],
    },
  ];
}

// ── 402 plan_upgrade_required from the API ─────────────────────────────────

export const PLAN_UPGRADE_REQUIRED = 'plan_upgrade_required';

export interface PlanUpgradeInfo {
  feature: string;
  requiredPlan: PlanCode;
  requiredPlanName: string;
  message: string;
}

function bodyOf(err: unknown): unknown {
  if (err && typeof err === 'object' && 'data' in err) return (err as { data?: unknown }).data;
  return err;
}

/** True when an API error (or its body) is the server's plan_upgrade_required refusal. */
export function isPlanUpgradeError(err: unknown): boolean {
  return errorCodeFromBody(bodyOf(err)) === PLAN_UPGRADE_REQUIRED;
}

/** The upgrade details from a plan_upgrade_required error, or null. */
export function planUpgradeInfo(err: unknown): PlanUpgradeInfo | null {
  if (!isPlanUpgradeError(err)) return null;
  const body = (bodyOf(err) ?? {}) as Record<string, unknown>;
  const inner = (body.detail && typeof body.detail === 'object' ? body.detail : body) as Record<string, unknown>;
  const feature = String(inner.feature ?? body.feature ?? '');
  const required = canonicalPlan(
    String(inner.required_plan ?? body.required_plan ?? requiredPlan(feature) ?? 'plus'),
  );
  const message =
    (typeof body.detail === 'string' && body.detail) ||
    (typeof inner.message === 'string' && inner.message) ||
    `This is part of ${planName(required)}.`;
  return { feature, requiredPlan: required, requiredPlanName: planName(required), message };
}
