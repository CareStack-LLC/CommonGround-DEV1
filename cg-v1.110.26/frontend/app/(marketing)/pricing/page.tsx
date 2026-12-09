'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { Check, Clock, MessageSquare, Scale, Minus } from 'lucide-react';
import { InlineNewsletterCta } from '@/components/marketing/inline-newsletter-cta';
import { ComparisonTable, FaqJsonLd } from '@/components/marketing';
import { trackViewPricing, trackBeginCheckout } from '@/lib/analytics';
import { limit, planInfo, planName, planStories, type FeatureValue, type PlanCode } from '@/lib/plans';
import { EARLY_ACCESS } from '@/lib/early-access';

const EARLY_ACCESS_HREF = '/early-access';
const EARLY_ACCESS_LABEL = 'Get early access';
const RISK_REVERSAL = EARLY_ACCESS.termsLine;

/*
 * Plan names, prices and features come from lib/plans (one data file that
 * mirrors the server's plan matrix). Only presentation lives here.
 */
const PLAN_STYLE: Record<PlanCode, { color: string; cta: string; recommended?: boolean }> = {
  web_starter: { color: 'var(--portal-primary)', cta: 'Stay on free' },
  plus: { color: 'var(--cg-amber)', cta: 'Start 14-day trial', recommended: true },
  complete: { color: 'var(--portal-primary)', cta: 'Start 14-day trial' },
};

const plans = planStories().map((story) => {
  const info = planInfo(story.code);
  return {
    name: info.name,
    code: story.code,
    tagline: story.headline,
    whoFor: story.forWhom,
    monthly: info.price_monthly,
    annual: info.price_annual,
    trialDays: info.trial_days,
    features: story.includesPrevious
      ? [`Everything in ${planName(story.includesPrevious)}`, ...story.bullets]
      : story.bullets,
    ...PLAN_STYLE[story.code],
  };
});

type Cell = boolean | string;
type Row = { name: string; free: Cell; plus: Cell; complete: Cell };

/** A comparison row straight from the plan matrix. */
function matrixRow(name: string, feature: string, format?: (v: FeatureValue) => Cell): Row {
  const cell = (plan: PlanCode): Cell => {
    const v = limit(plan, feature);
    if (format) return format(v);
    return typeof v === 'boolean' ? v : String(v);
  };
  return { name, free: cell('web_starter'), plus: cell('plus'), complete: cell('complete') };
}

const storage = (v: FeatureValue): Cell => {
  const mb = Number(v);
  return mb >= 1024 ? `${Math.round(mb / 1024)} GB` : `${mb} MB`;
};
const countOrNone = (v: FeatureValue): Cell => (Number(v) > 0 ? `Up to ${v}` : false);

const comparisonCategories: { name: string; features: Row[] }[] = [
  {
    name: 'Talking to the other parent',
    features: [
      matrixRow('Messages with the other parent', 'messaging'),
      matrixRow('ARIA checks every message; threats are blocked', 'aria_safety_check'),
      matrixRow('ARIA suggests a calmer rewrite', 'aria_rewrites'),
      matrixRow('Voice and video calls', 'parent_calls'),
    ],
  },
  {
    name: 'Schedule and handoffs',
    features: [
      matrixRow('Shared calendar', 'manual_calendar'),
      matrixRow('Handoff check-in with GPS', 'silent_handoff'),
      matrixRow('Custody tracker', 'custody_tracker'),
      matrixRow('Schedule from your agreement or court order', 'auto_scheduling'),
      matrixRow('Reminders', 'reminders'),
      matrixRow('Agreement builder', 'agreement_builder'),
      matrixRow('QuickAccords', 'quick_accords'),
    ],
  },
  {
    name: 'Expenses (ClearFund)',
    features: [
      matrixRow('Log expenses and split them', 'clearfund_expense_log'),
      matrixRow('Pay by card', 'clearfund_payments'),
      matrixRow('Expense approval', 'expense_approval'),
    ],
  },
  {
    name: 'Your kids (KidSpace)',
    features: [
      matrixRow('Child login and chat with you', 'kidspace'),
      matrixRow('Video calls with you', 'kidspace_calls'),
      matrixRow('Games together', 'kidspace_games'),
      matrixRow('Age-filtered videos and books', 'kidspace_library'),
      matrixRow('Screen time controls', 'screen_time'),
      matrixRow('Watch together', 'watch_together'),
    ],
  },
  {
    name: 'Family and friends (Circle)',
    features: [
      matrixRow('Approved adults, like grandparents, chat and call your kids', 'circle'),
      matrixRow('Circle contacts', 'circle_contacts_limit', countOrNone),
      matrixRow('Supervised visits', 'supervised_visits'),
    ],
  },
  {
    name: 'Records and court',
    features: [
      matrixRow('PDF exports, including your agreement', 'exports_pdf'),
      matrixRow('Detailed case reports', 'court_reports'),
      matrixRow('Share your case with your attorney or mediator', 'professional_access'),
    ],
  },
  {
    name: 'Account',
    features: [
      matrixRow('Family files', 'family_files_limit'),
      matrixRow('Attachment storage', 'attachment_quota_mb', storage),
      matrixRow('Attachment types', 'attachment_types', (v) => (v === 'images' ? 'Images' : 'Any file')),
      matrixRow('Priority support', 'priority_support'),
    ],
  },
];

/*
 * Competitor rows — taken from each vendor's public pricing page as read on
 * 2026-11-28 (ourfamilywizard.com/pricing, talkingparents.com/pricing).
 * State only what those pages say; the full tables live on /vs-* pages.
 */
const OFW_ROWS = [
  { feature: 'Free plan', ours: 'Yes', theirs: 'None listed (fee waivers available)' },
  { feature: 'Paid plans', ours: '$17.99 or $34.99/mo per parent', theirs: '$110–$299.88/yr per parent' },
  { feature: 'Calmer-wording suggestions before you send', ours: 'Plus and Complete (free plan flags messages)', theirs: 'Essentials and up' },
  { feature: 'GPS check-in at handoffs', ours: 'Every plan, including free', theirs: 'Essentials and up' },
  { feature: 'Child space with calls, games, books', ours: 'KidSpace (Plus and Complete)', theirs: 'Limited-access child accounts' },
  { feature: 'On your phone', ours: 'Web app in your phone’s browser', theirs: 'iOS and Android apps' },
];

const TP_ROWS = [
  { feature: 'Free plan', ours: 'Yes', theirs: 'No (30-day trial)' },
  { feature: 'Paid plans', ours: '$17.99 or $34.99/mo per parent', theirs: '$7–$32/mo' },
  { feature: 'Calmer-wording suggestions before you send', ours: 'Plus and Complete (free plan flags messages)', theirs: 'Ultimate plan' },
  { feature: 'Schedule from your court order', ours: 'Import a PDF or photo (Plus)', theirs: 'Shared calendar' },
  { feature: 'Child space with calls, games, books', ours: 'KidSpace (Plus and Complete)', theirs: 'Not listed' },
  { feature: 'On your phone', ours: 'Web app in your phone’s browser', theirs: 'iOS and Android apps' },
];

/* ── What a hard week costs — no figures, just the situation ─────── */
const COSTS = [
  {
    icon: MessageSquare,
    title: 'A text you regret',
    body: 'Sent in a moment of anger, then read back to you later. ARIA flags it first, so you can change it before it sends.',
  },
  {
    icon: Scale,
    title: 'Paid hours untangling who said what',
    body: 'Your attorney or mediator sorting screenshots. A timestamped record and record exports do that for you.',
  },
  {
    icon: Clock,
    title: 'Evenings lost to the schedule',
    body: 'Arguing over whose weekend it is. On Plus, the schedule and reminders follow your agreement.',
  },
];

/* ── Pricing FAQ items (shared between visual FAQ + JSON-LD) ─────── */
const PRICING_FAQ_ITEMS: { question: string; answer: string }[] = [
  { question: 'Can I sign up today?', answer: 'CommonGround is in early access. Join the list free, with no card, and you’ll get first access when we open.' },
  { question: 'What if the other parent won’t join?', answer: 'You can start on your own and invite them later. The free plan means they never have to pay to join you.' },
  { question: 'Do both parents need to pay?', answer: 'No. One paid plan covers the shared parts of your family file, like KidSpace and Circle, for both parents and the kids. You can message each other whatever plan you’re on.' },
  { question: 'Which plan fits my situation?', answer: 'Start free if you mainly need to talk and keep track: messages checked by ARIA, a shared calendar, handoff check-ins, an expense log and the agreement builder (downloading the agreement as a PDF is part of Plus). Choose Plus if you want the schedule built for you, card payments, and KidSpace so your kids can reach you. Choose Complete if grandparents or other trusted adults should be in touch with your kids, or if your case is in court.' },
  { question: 'Can I use CommonGround records in court?', answer: 'Messages can’t be deleted and every one is timestamped. Plus includes PDF exports; Complete adds detailed case reports with a SHA-256 integrity check. Whether a record is accepted is up to the court.' },
  { question: 'Is it private?', answer: 'Your messages and records are encrypted in transit and at rest. Your data is never sold.' },
  { question: 'Which plan includes KidSpace for my kids?', answer: 'KidSpace starts on Plus: your kids get their own login to chat, call and play games with you, plus a small, age-filtered library of videos and books and screen time controls. Complete adds Circle, so up to 5 adults you approve, like grandparents, can chat and call them too, and adds Watch Together and supervised visits.' },
  { question: 'Can I cancel anytime?', answer: 'Yes. There are no contracts. Cancel from your settings.' },
  { question: 'When am I charged?', answer: 'Only when you choose a paid plan. Web Starter is free, and paying yearly saves up to 17% on paid plans. You can always move back to the free plan.' },
  { question: 'Can I switch plans anytime?', answer: 'Yes. Upgrade or downgrade from your settings. Changes take effect on your next billing cycle.' },
  { question: 'What happens to my data if I cancel?', answer: 'You keep read-only access for 90 days. Export everything you need before then.' },
  { question: 'Do you offer financial hardship discounts?', answer: 'Yes. Email support@find-commonground.com and we’ll work with you.' },
];

export default function PricingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'annual'>('monthly');

  useEffect(() => { trackViewPricing(); }, []);

  const getPrice = (plan: (typeof plans)[0]) => {
    if (plan.monthly === 0) return '$0';
    if (billingPeriod === 'monthly') return `$${plan.monthly}`;
    return `$${(plan.annual / 12).toFixed(2)}`;
  };

  const getPeriod = (plan: (typeof plans)[0]) => {
    if (plan.monthly === 0) return 'forever';
    if (billingPeriod === 'annual') return '/month (billed annually)';
    return '/month';
  };

  const getSavings = (plan: (typeof plans)[0]) => {
    if (plan.monthly === 0 || billingPeriod === 'monthly') return null;
    const savings = plan.monthly * 12 - plan.annual;
    return `Save $${savings.toFixed(0)}/year`;
  };

  const handleCTA = (planName?: string, price?: number) => {
    if (planName) trackBeginCheckout(planName, price);
    router.push(user ? '/settings/billing' : EARLY_ACCESS_HREF);
  };

  const renderCheckmark = (value: boolean | string) => {
    if (value === true) return <Check className="w-5 h-5 text-[var(--portal-primary)] mx-auto" />;
    if (value === false) return <Minus className="w-4 h-4 text-gray-300 mx-auto" />;
    return <span className="text-xs text-gray-600">{value}</span>;
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Hero */}
      <section className="relative pt-24 pb-16 px-6 overflow-hidden">
        <div className="absolute inset-0 opacity-5">
          <div className="absolute top-0 left-1/4 w-96 h-96 bg-[var(--portal-primary)] rounded-full blur-3xl" />
          <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-cg-amber rounded-full blur-3xl" />
        </div>

        <div className="relative max-w-4xl mx-auto text-center">
          <h1
            className="text-5xl sm:text-6xl lg:text-7xl font-serif text-foreground mb-6 leading-[1.05]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Calmer messages, <span className="text-[var(--portal-primary)]">free.</span>
          </h1>

          <p className="text-xl sm:text-2xl text-gray-600 mb-4 leading-relaxed max-w-2xl mx-auto">
            Talk to the other parent and keep track for free: messages checked by ARIA, a shared calendar, handoff check-ins and an expense log. Upgrade when you want the schedule handled for you, or a space where your kids can reach you.
          </p>
          <p className="text-base text-gray-600 mb-8 max-w-xl mx-auto">
            {EARLY_ACCESS.offer}
          </p>

          <div className="inline-flex items-center gap-4 bg-white/60 rounded-full p-2">
            <button
              onClick={() => setBillingPeriod('monthly')}
              className={`px-6 py-2 rounded-full font-medium transition-all duration-200 ${
                billingPeriod === 'monthly'
                  ? 'bg-[var(--portal-primary)] text-white shadow-md'
                  : 'text-gray-600 hover:text-[var(--portal-primary)]'
              }`}
            >
              Monthly
            </button>
            <button
              onClick={() => setBillingPeriod('annual')}
              className={`px-6 py-2 rounded-full font-medium transition-all duration-200 ${
                billingPeriod === 'annual'
                  ? 'bg-[var(--portal-primary)] text-white shadow-md'
                  : 'text-gray-600 hover:text-[var(--portal-primary)]'
              }`}
            >
              Annual
              <span className="ml-2 text-xs text-cg-amber font-bold">Save up to 17%</span>
            </button>
          </div>
        </div>
      </section>

      {/* Pricing Cards */}
      <section className="py-16 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="grid md:grid-cols-3 gap-8">
            {plans.map((plan) => (
              <div
                key={plan.code}
                className={`relative bg-white rounded-2xl p-8 shadow-sm hover:shadow-xl transition-all duration-300 ${
                  plan.recommended ? 'ring-2 ring-cg-amber scale-105' : ''
                }`}
              >
                {plan.recommended && (
                  <div className="absolute -top-4 left-1/2 -translate-x-1/2">
                    <span className="bg-cg-amber text-white text-sm font-medium px-4 py-1 rounded-full">
                      Recommended
                    </span>
                  </div>
                )}

                {user && plan.monthly > 0 && (
                  <div className="absolute top-4 right-4">
                    <span className="text-[var(--portal-primary)] bg-[var(--portal-primary)]/10 text-xs font-medium px-2 py-1 rounded-full">
                      14-day free trial
                    </span>
                  </div>
                )}

                <div className="text-center mb-6">
                  <h2
                    className="text-3xl font-serif text-foreground mb-2"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    {plan.name}
                  </h2>
                  <p className="text-sm text-gray-600 mb-4">{plan.tagline}</p>

                  <div className="mb-2">
                    <span className="text-5xl font-semibold tabular-nums" style={{ color: plan.color, fontFamily: 'var(--font-serif)' }}>
                      {getPrice(plan)}
                    </span>
                    <span className="text-gray-600 text-sm ml-1">{getPeriod(plan)}</span>
                  </div>

                  {getSavings(plan) && (
                    <div className="text-sm text-cg-amber font-medium">{getSavings(plan)}</div>
                  )}
                </div>

                <div className="mb-6 p-4 bg-gray-50 rounded-xl">
                  <p className="text-sm text-center">
                    <span className="font-medium text-gray-700">Right for you if:</span>{' '}
                    <span className="text-gray-600">{plan.whoFor}</span>
                  </p>
                </div>

                <ul className="space-y-3 mb-8">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-3">
                      <Check className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: plan.color }} />
                      <span className="text-gray-700 text-sm">{feature}</span>
                    </li>
                  ))}
                </ul>

                <button
                  onClick={() => handleCTA(plan.name, plan.monthly)}
                  className="w-full py-3 rounded-xl font-medium text-lg transition-all duration-200 shadow-md hover:shadow-xl hover:-translate-y-0.5"
                  style={{
                    backgroundColor: plan.recommended ? plan.color : 'white',
                    color: plan.recommended ? 'white' : plan.color,
                    border: plan.recommended ? 'none' : `2px solid ${plan.color}`,
                  }}
                >
                  {user ? plan.cta : EARLY_ACCESS_LABEL}
                </button>
              </div>
            ))}
          </div>

          <p className="text-center text-sm text-gray-600 mt-8">
            {user
              ? 'All paid plans include a 14-day free trial. Cancel anytime. No contracts.'
              : `${RISK_REVERSAL}.`}
          </p>
        </div>
      </section>

      {/* What a hard week costs — problem, then relief */}
      <section className="py-16 px-6 bg-white">
        <div className="max-w-4xl mx-auto text-center">
          <h2
            className="text-3xl sm:text-4xl font-serif text-foreground mb-4"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            What one hard week <span className="text-cg-amber">already costs you</span>
          </h2>
          <p className="text-lg text-gray-600 mb-10 max-w-2xl mx-auto">
            Most of it isn&apos;t money. It&apos;s the stress, the hours and the time away from your kids.
          </p>

          <div className="grid md:grid-cols-3 gap-6 text-left">
            {COSTS.map(({ icon: Icon, title, body }) => (
              <div key={title} className="bg-cg-amber-subtle rounded-xl p-6 border border-cg-amber/10">
                <div className="h-12 w-12 rounded-xl bg-cg-amber/10 flex items-center justify-center mb-3">
                  <Icon className="h-6 w-6 text-cg-amber" />
                </div>
                <h3 className="font-semibold text-foreground mb-2">{title}</h3>
                <p className="text-sm text-gray-600">{body}</p>
              </div>
            ))}
          </div>

          <div className="mt-10">
            <Link
              href={EARLY_ACCESS_HREF}
              className="inline-block px-8 py-4 bg-[var(--portal-primary)] text-white rounded-xl font-medium text-lg hover:bg-cg-slate transition-all duration-200 shadow-md hover:shadow-lg"
            >
              {EARLY_ACCESS_LABEL}
            </Link>
            <p className="mt-3 text-sm text-gray-500">{RISK_REVERSAL}</p>
          </div>
        </div>
      </section>

      {/* Free Tier Highlight */}
      <section className="py-16 px-6 bg-gradient-to-br from-[#E8F4F8] to-white">
        <div className="max-w-4xl mx-auto text-center">
          <h2
            className="text-3xl sm:text-4xl font-serif text-foreground mb-4"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Safer messages <span className="text-cg-sage">shouldn&apos;t be a paid extra</span>
          </h2>
          <p className="text-lg text-gray-600 mb-8 max-w-2xl mx-auto">
            ARIA checks every message before it sends, on the free plan. Threats are blocked, and heated messages are flagged so you can edit them. No ads, no trial that runs out.
          </p>
          <div className="grid sm:grid-cols-3 gap-6 max-w-3xl mx-auto">
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100">
              <p className="text-2xl font-bold text-[var(--portal-primary)] mb-1">$0</p>
              <p className="text-sm text-gray-600">ARIA safety checks, forever</p>
            </div>
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100">
              <p className="text-2xl font-bold text-[var(--portal-primary)] mb-1">No ads</p>
              <p className="text-sm text-gray-600">Nothing between you and the message</p>
            </div>
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100">
              <p className="text-2xl font-bold text-[var(--portal-primary)] mb-1">GPS</p>
              <p className="text-sm text-gray-600">Handoff check-ins on every plan</p>
            </div>
          </div>
        </div>
      </section>

      {/* Full Feature Comparison Table */}
      <section className="py-16 px-6 bg-white">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-12">
            <h2
              className="text-3xl sm:text-4xl font-serif text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Compare every <span className="text-cg-sage">feature</span>
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              See exactly what&apos;s included in each plan.
            </p>
          </div>

          {/* Desktop table */}
          <div className="hidden md:block bg-white rounded-2xl border-2 border-gray-100 overflow-hidden shadow-sm">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-foreground text-white surface-dark">
                  <th className="text-left py-4 px-6 font-semibold">Feature</th>
                  <th className="text-center py-4 px-4 font-semibold w-[110px]">
                    <div>Web Starter</div>
                    <div className="text-xs font-normal text-white/80 mt-0.5">Free</div>
                  </th>
                  <th className="text-center py-4 px-4 font-semibold w-[110px] bg-cg-amber/20">
                    <div className="text-cg-amber-tint">Plus</div>
                    <div className="text-xs font-normal text-white/80 mt-0.5">$17.99/mo</div>
                  </th>
                  <th className="text-center py-4 px-4 font-semibold w-[110px]">
                    <div>Complete</div>
                    <div className="text-xs font-normal text-white/80 mt-0.5">$34.99/mo</div>
                  </th>
                </tr>
              </thead>
              {comparisonCategories.map((category) => (
                <tbody key={category.name}>
                  <tr>
                    <td
                      colSpan={4}
                      className="py-3 px-6 bg-background font-semibold text-foreground text-xs uppercase tracking-wide border-t border-gray-200"
                    >
                      {category.name}
                    </td>
                  </tr>
                  {category.features.map((feature) => (
                    <tr
                      key={feature.name}
                      className="border-t border-gray-50 hover:bg-gray-50/50 transition-colors"
                    >
                      <td className="py-3 px-6 text-gray-700">{feature.name}</td>
                      <td className="py-3 px-4 text-center">{renderCheckmark(feature.free)}</td>
                      <td className="py-3 px-4 text-center bg-cg-amber/[0.03]">
                        {renderCheckmark(feature.plus)}
                      </td>
                      <td className="py-3 px-4 text-center">{renderCheckmark(feature.complete)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-6">
            {comparisonCategories.map((category) => (
              <div key={category.name} className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
                <div className="bg-background py-3 px-4 border-b border-gray-200">
                  <h3 className="font-semibold text-foreground text-xs uppercase tracking-wide">
                    {category.name}
                  </h3>
                </div>
                <div className="divide-y divide-gray-50">
                  {category.features.map((feature) => (
                    <div key={feature.name} className="px-4 py-3">
                      <div className="font-medium text-gray-700 text-sm mb-2">{feature.name}</div>
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="flex flex-col items-center gap-1 rounded-lg bg-gray-50 py-1.5">
                          <span className="text-gray-600 font-medium">Free</span>
                          {renderCheckmark(feature.free)}
                        </div>
                        <div className="flex flex-col items-center gap-1 rounded-lg bg-cg-amber/5 py-1.5 ring-1 ring-cg-amber/20">
                          <span className="text-cg-amber font-medium">Plus</span>
                          {renderCheckmark(feature.plus)}
                        </div>
                        <div className="flex flex-col items-center gap-1 rounded-lg bg-gray-50 py-1.5">
                          <span className="text-gray-600 font-medium">Complete</span>
                          {renderCheckmark(feature.complete)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Competitor Comparisons — vendor pricing pages, 2026-11-28 */}
      <section className="py-16 px-6 bg-white">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-10">
            <h2
              className="text-3xl sm:text-4xl font-serif text-foreground mb-3"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Switching from <span className="text-cg-sage">another app?</span>
            </h2>
            <p className="text-base sm:text-lg text-gray-600 max-w-2xl mx-auto">
              Here&apos;s how plans compare with the two apps parents ask us about most.
            </p>
          </div>

          <div className="mb-12">
            <h3 className="font-serif text-xl sm:text-2xl text-foreground mb-4 text-center">
              CommonGround vs OurFamilyWizard
            </h3>
            <ComparisonTable
              ourProduct="CommonGround"
              competitor="OurFamilyWizard"
              rows={OFW_ROWS}
            />
            <p className="text-center mt-4">
              <Link href="/vs-ourfamilywizard" className="text-sm font-medium text-cg-sage hover:underline">
                See the full OurFamilyWizard comparison
              </Link>
            </p>
          </div>

          <div className="mb-6">
            <h3 className="font-serif text-xl sm:text-2xl text-foreground mb-4 text-center">
              CommonGround vs TalkingParents
            </h3>
            <ComparisonTable
              ourProduct="CommonGround"
              competitor="TalkingParents"
              rows={TP_ROWS}
            />
            <p className="text-center mt-4">
              <Link href="/vs-talkingparents" className="text-sm font-medium text-cg-sage hover:underline">
                See the full TalkingParents comparison
              </Link>
            </p>
          </div>

          <p className="text-xs text-gray-500 text-center mt-6">
            Competitor plans and prices are taken from each vendor&apos;s public pricing page as of November 28, 2026, and may change.
          </p>
        </div>
      </section>

      {/* Professional Pricing */}
      <section className="py-12 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="bg-gradient-to-br from-foreground/5 to-white rounded-2xl p-8 border-2 border-[var(--portal-primary)]/10 text-center">
            <h2
              className="text-2xl font-serif text-foreground mb-3"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Are you an attorney, mediator or GAL?
            </h2>
            <p className="text-gray-600 mb-4 max-w-xl mx-auto">
              Reviewing a client&apos;s case is free. Practice plans from $49/mo add AI intake, court-order OCR, included reports and featured directory placement.
            </p>
            <Link
              href="/pricing/professionals"
              className="inline-block px-6 py-3 bg-white text-[var(--portal-primary)] border-2 border-[var(--portal-primary)] rounded-xl font-medium hover:bg-[var(--portal-primary)] hover:text-white transition-all duration-200"
            >
              See plans for professionals
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-20 px-6 bg-white">
        <FaqJsonLd items={PRICING_FAQ_ITEMS} />
        <div className="max-w-3xl mx-auto">
          <h2
            className="text-4xl font-serif text-foreground mb-12 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Common questions
          </h2>

          <div className="space-y-6">
            {PRICING_FAQ_ITEMS.map((faq) => (
              <details key={faq.question} className="group bg-gray-50 rounded-xl p-6">
                <summary className="cursor-pointer list-none flex items-center justify-between font-medium text-foreground">
                  {faq.question}
                  <span aria-hidden="true" className="text-gray-600 group-open:rotate-180 transition-transform">▼</span>
                </summary>
                <p className="mt-4 text-gray-600">{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Not Ready Yet — Newsletter Capture */}
      <section className="py-12 px-6">
        <div className="max-w-2xl mx-auto">
          <InlineNewsletterCta
            source="newsletter_pricing"
            headline="Not ready to join? Get co-parenting tips instead."
            subtext="Practical ideas for calmer handoffs and messages, plus news when CommonGround opens."
          />
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-20 px-6 bg-gradient-to-br from-[var(--portal-primary)] to-[#234846] text-white relative overflow-hidden">
        <div className="absolute inset-0" aria-hidden="true">
          <div className="absolute top-0 right-0 w-96 h-96 bg-white/10 rounded-full blur-3xl" />
          <div className="absolute bottom-0 left-0 w-96 h-96 bg-cg-amber/10 rounded-full blur-3xl" />
        </div>
        <div className="relative max-w-4xl mx-auto text-center">
          <h2
            className="text-4xl sm:text-5xl font-serif mb-6 leading-tight"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Your next message can be the calm one.
          </h2>
          <p className="text-xl text-white mb-10 max-w-2xl mx-auto">
            Join early access today. Start on the free plan, and add more only when you need it.
          </p>
          <Link
            href={EARLY_ACCESS_HREF}
            className="inline-block px-8 py-4 bg-white text-[var(--portal-primary)] rounded-xl font-medium text-lg hover:shadow-xl transition-all duration-200 hover:-translate-y-0.5"
          >
            {EARLY_ACCESS_LABEL}
          </Link>
          <p className="mt-6 text-sm text-white">{RISK_REVERSAL}</p>
        </div>
      </section>
    </div>
  );
}
