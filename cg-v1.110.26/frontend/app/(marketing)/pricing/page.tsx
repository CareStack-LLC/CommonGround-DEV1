'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { Check, Clock, MessageSquare, Scale, Minus } from 'lucide-react';
import { InlineNewsletterCta } from '@/components/marketing/inline-newsletter-cta';
import { ComparisonTable, FaqJsonLd } from '@/components/marketing';
import { trackViewPricing, trackBeginCheckout } from '@/lib/analytics';

const EARLY_ACCESS_HREF = '/early-access';
const EARLY_ACCESS_LABEL = 'Get early access';
const RISK_REVERSAL = 'Free to join · No card · 30% off paid plans for 3 years';

const plans = [
  {
    name: 'Web Starter',
    code: 'web_starter',
    tagline: 'Calm the messages first',
    whoFor: 'Your messages keep turning into arguments, and you want to start without asking anyone to pay.',
    monthly: 0,
    annual: 0,
    features: [
      'ARIA-assisted messaging',
      'Shared custody calendar',
      'ClearFund expense tracking',
      'Full web access',
    ],
    color: 'var(--portal-primary)',
    cta: 'Stay on free',
  },
  {
    name: 'Plus',
    code: 'plus',
    tagline: 'Stop renegotiating the schedule',
    whoFor: 'You’re tired of asking whose weekend it is and chasing who paid for what.',
    monthly: 17.99,
    annual: 199.99,
    recommended: true,
    features: [
      'Everything in Web Starter',
      'Automated recurring schedules',
      'Holiday rotation & auto reminders',
      'Quick Accords (one-time agreements)',
      'PDF court exports',
      'Mobile apps (coming soon)',
    ],
    color: 'var(--cg-amber)',
    cta: 'Start 14-day trial',
  },
  {
    name: 'Complete',
    code: 'complete',
    tagline: 'Keep your kids close and every handoff on record',
    whoFor: 'You need a record of every handoff, or your kids miss the parent they’re not with.',
    monthly: 34.99,
    annual: 349.99,
    features: [
      'Everything in Plus',
      'KidSpace for kids — up to 5 approved contacts',
      'Silent Handoff with one-tap GPS check-in',
      'Custody analytics & tracking',
      'Court-ready evidence packages',
      'Priority support',
    ],
    color: 'var(--portal-primary)',
    cta: 'Start 14-day trial',
  },
];

const comparisonCategories = [
  {
    name: 'Communication',
    features: [
      { name: 'ARIA-assisted messaging', free: true, plus: true, complete: true },
      { name: 'Message history & search', free: true, plus: true, complete: true },
      { name: 'Read receipts', free: false, plus: true, complete: true },
      { name: 'Message tone analysis', free: true, plus: true, complete: true },
    ],
  },
  {
    name: 'Scheduling',
    features: [
      { name: 'Shared custody calendar', free: true, plus: true, complete: true },
      { name: 'Automated recurring schedules', free: false, plus: true, complete: true },
      { name: 'Holiday rotation management', free: false, plus: true, complete: true },
      { name: 'Quick Accords (one-time agreements)', free: false, plus: true, complete: true },
      { name: 'Automatic reminders', free: false, plus: true, complete: true },
    ],
  },
  {
    name: 'Finances',
    features: [
      { name: 'ClearFund expense tracking', free: true, plus: true, complete: true },
      { name: 'Receipt uploads', free: true, plus: true, complete: true },
      { name: 'Auto-split calculations', free: false, plus: true, complete: true },
      { name: 'Payment tracking', free: false, plus: true, complete: true },
    ],
  },
  {
    name: 'Children (KidSpace)',
    features: [
      { name: 'KidSpace video & voice calls', free: false, plus: false, complete: true },
      { name: 'KidSpace messaging', free: false, plus: false, complete: true },
      { name: 'KidSpace movie nights & activities', free: false, plus: false, complete: true },
      { name: 'Circle approved contacts', free: false, plus: false, complete: 'Up to 5' },
      { name: 'Max call duration', free: false, plus: false, complete: '2 hours' },
      { name: 'Full parent control of the Circle', free: false, plus: false, complete: true },
    ],
  },
  {
    name: 'Handoffs',
    features: [
      { name: 'Silent Handoff GPS check-in', free: false, plus: false, complete: true },
      { name: 'QR code check-in confirmation', free: false, plus: false, complete: true },
      { name: 'Handoff history & logs', free: false, plus: false, complete: true },
    ],
  },
  {
    name: 'Documentation & evidence',
    features: [
      { name: 'PDF message exports', free: false, plus: true, complete: true },
      { name: 'Court-ready evidence packages', free: false, plus: false, complete: true },
      { name: 'SHA-256 tamper verification', free: false, plus: false, complete: true },
      { name: 'Custody analytics & time tracking', free: false, plus: false, complete: true },
    ],
  },
  {
    name: 'Support & access',
    features: [
      { name: 'Web access', free: true, plus: true, complete: true },
      { name: 'Mobile apps', free: false, plus: 'Coming soon', complete: 'Coming soon' },
      { name: 'Invite professionals (attorney, GAL, mediator)', free: true, plus: true, complete: true },
      { name: 'Priority support', free: false, plus: false, complete: true },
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
  { feature: 'Calmer-wording suggestions before you send', ours: 'Every plan, including free', theirs: 'Essentials and up' },
  { feature: 'GPS check-in at handoffs', ours: 'Complete', theirs: 'Essentials and up' },
  { feature: 'Child space with calls, games, books', ours: 'KidSpace (Complete)', theirs: 'Limited-access child accounts' },
  { feature: 'Mobile apps', ours: 'Coming soon', theirs: true },
];

const TP_ROWS = [
  { feature: 'Free plan', ours: 'Yes', theirs: 'No (30-day trial)' },
  { feature: 'Paid plans', ours: '$17.99 or $34.99/mo per parent', theirs: '$7–$32/mo' },
  { feature: 'Calmer-wording suggestions before you send', ours: 'Every plan, including free', theirs: 'Ultimate plan' },
  { feature: 'Schedule from your court order', ours: 'Import a PDF or photo', theirs: 'Shared calendar' },
  { feature: 'Child space with calls, games, books', ours: 'KidSpace (Complete)', theirs: 'Not listed' },
  { feature: 'Mobile apps', ours: 'Coming soon', theirs: true },
];

/* ── What a hard week costs — no figures, just the situation ─────── */
const COSTS = [
  {
    icon: MessageSquare,
    title: 'A text you regret',
    body: 'Sent in a moment of anger, then read back to you later. ARIA suggests a calmer version first.',
  },
  {
    icon: Scale,
    title: 'Paid hours untangling who said what',
    body: 'Your attorney or mediator sorting screenshots. A timestamped record and court-ready exports do that for you.',
  },
  {
    icon: Clock,
    title: 'Evenings lost to the schedule',
    body: 'Arguing over whose weekend it is. On Plus, the schedule and reminders follow your agreement.',
  },
];

/* ── Pricing FAQ items (shared between visual FAQ + JSON-LD) ─────── */
const PRICING_FAQ_ITEMS: { question: string; answer: string }[] = [
  { question: 'Can I sign up today?', answer: 'CommonGround is in early access. Join the list free, with no card, and you’ll get first access plus 30% off any paid plan for 3 years.' },
  { question: 'What if the other parent won’t join?', answer: 'You can start on your own and invite them later. The free plan means they never have to pay to join you.' },
  { question: 'Do both parents need to pay?', answer: 'No. Each parent chooses their own plan, and you can message each other whatever plan you’re on.' },
  { question: 'Which plan fits my situation?', answer: 'Start free if messages are the hard part. Choose Plus if the schedule and shared costs cause the most friction. Choose Complete if you need handoff records or want KidSpace for your kids.' },
  { question: 'Can I use CommonGround records in court?', answer: 'Messages can’t be deleted and every one is timestamped. Plus includes PDF exports; Complete adds evidence packages with a SHA-256 integrity check. Whether a record is accepted is up to the court.' },
  { question: 'Is it private?', answer: 'Your messages and records are encrypted in transit and at rest. Your data is never sold.' },
  { question: 'Which plan includes KidSpace for my kids?', answer: 'KidSpace is on the Complete plan. Your kids get video calls, activities and messages with up to 5 contacts you approve, like grandparents. Calls run up to 2 hours.' },
  { question: 'Can I cancel anytime?', answer: 'Yes. There are no contracts. Cancel from your settings.' },
  { question: 'What happens after the 14-day trial?', answer: 'You’re charged for the plan you chose. Cancel before the trial ends and you won’t be charged. You can always move to the free Web Starter plan.' },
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
            The free plan covers ARIA messaging, the shared calendar and expense tracking. Upgrade only when you want the schedule handled for you or a space for your kids.
          </p>
          <p className="text-base text-gray-600 mb-8 max-w-xl mx-auto">
            Join early access now and get 30% off any paid plan for 3 years.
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
              <span className="ml-2 text-xs text-cg-amber font-bold">Save 17%</span>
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

                {plan.monthly > 0 && (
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
                    <span className="text-5xl font-bold" style={{ color: plan.color }}>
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
              : `${RISK_REVERSAL}. Paid plans include a 14-day free trial.`}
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
            Calmer messages <span className="text-cg-sage">shouldn&apos;t be a paid extra</span>
          </h2>
          <p className="text-lg text-gray-600 mb-8 max-w-2xl mx-auto">
            ARIA suggests calmer wording before every message sends, on the free plan. No ads, no message limits, no trial that runs out.
          </p>
          <div className="grid sm:grid-cols-3 gap-6 max-w-3xl mx-auto">
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100">
              <p className="text-2xl font-bold text-[var(--portal-primary)] mb-1">$0</p>
              <p className="text-sm text-gray-600">ARIA messaging, forever</p>
            </div>
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100">
              <p className="text-2xl font-bold text-[var(--portal-primary)] mb-1">No ads</p>
              <p className="text-sm text-gray-600">Nothing between you and the message</p>
            </div>
            <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100">
              <p className="text-2xl font-bold text-[var(--portal-primary)] mb-1">Unlimited</p>
              <p className="text-sm text-gray-600">No message caps</p>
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
