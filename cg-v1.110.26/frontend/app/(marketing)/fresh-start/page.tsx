import type { Metadata } from 'next';
import Image from 'next/image';
import { EarlyAdopterForm } from '@/components/marketing/early-adopter-form';
import { JsonLd } from '@/components/marketing/json-ld';
import { FaqJsonLd } from '@/components/marketing';
import { BrandIcon, type BrandIconName } from '@/components/brand/brand-icon';
import {
  ArrowDown,
  CheckCircle,
  ChevronDown,
  Quote,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Newly separated? Start co-parenting calmly | CommonGround',
  description:
    'Newly separated? Put your plan in writing, set the schedule once and split costs fairly before small things become big fights. Join early access.',
  alternates: { canonical: '/fresh-start' },
  openGraph: {
    type: 'website',
    title: 'Newly separated? Start co-parenting calmly | CommonGround',
    description:
      'Put your plan in writing, set the schedule once and split costs fairly. Join early access, free.',
    url: 'https://www.find-commonground.com/fresh-start',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Newly separated? Start co-parenting calmly | CommonGround',
    description:
      'A written plan, one shared schedule and fair expense splits for newly separated parents.',
  },
};

/* Pre-launch: the primary CTA goes to the early-access form on this page. */
const PRIMARY_CTA = { label: 'Get early access', href: '#early-adopter' };
const RISK_REVERSAL = ['Free to join', 'No card', '30% off paid plans for 3 years'];

const painPoints = [
  {
    old: 'Verbal agreements that get "remembered" differently every week',
    cg: 'Put it in writing with the Agreement Builder. Both parents review and approve it.',
  },
  {
    old: 'Texting back and forth about who has the kids this weekend',
    cg: 'Set the schedule once. Handoffs, holidays and reminders follow.',
  },
  {
    old: 'Splitting soccer fees on Venmo with no record of what\'s been paid',
    cg: 'ClearFund splits costs by your agreement and keeps every receipt.',
  },
  {
    old: 'One bad exchange undoing months of keeping things civil',
    cg: 'ARIA suggests calmer wording before a message sends.',
  },
];

const story = [
  { time: 'For a year', tone: 'before', text: 'Your phone is a tripwire. Every buzz could be a fight, a guilt trip or a plan changed at the last minute.' },
  { time: 'Trying to move on', tone: 'before', text: 'It’s hard to start over when every plan has to be renegotiated by text.' },
  { time: 'The first week', tone: 'turn', text: 'You set the schedule once and turn on ARIA. The plan lives in one place you can both see.' },
  { time: 'Now', tone: 'after', text: 'Reminders go out before every handoff. Your messages are calmer before they send. What happened is on the record, so you can set it down.' },
  { time: 'One quiet morning', tone: 'after', kicker: true, text: 'You make coffee, glance at a phone that isn’t buzzing, and realize the new chapter has started.' },
];

const features: {
  brandIcon: BrandIconName;
  name: string;
  tagline: string;
  description: string;
  accent: string;
}[] = [
  {
    brandIcon: 'agreement',
    name: 'Agreement Builder',
    tagline: '1. Put the plan in writing',
    description:
      'Build your parenting plan step by step: schedule, holidays, handoffs, communication. Both parents review and approve it, and each version is kept.',
    accent: 'var(--cg-amber)',
  },
  {
    brandIcon: 'timebridge',
    name: 'Schedule',
    tagline: '2. Set the schedule once',
    description:
      'Week on/week off, 2-2-3 or every other weekend, plus holidays and swaps. Both parents get reminders 24 hours and 2 hours before handoffs.',
    accent: 'var(--cg-sage)',
  },
  {
    brandIcon: 'clearfund',
    name: 'ClearFund',
    tagline: '3. Share costs fairly',
    description:
      'Costs split by your agreement. The other parent approves new expenses before payment, and receipts are kept.',
    accent: 'var(--cg-amber)',
  },
];

const faqs = [
  {
    q: 'We\'re actually getting along right now. Do we need this?',
    a: 'That\'s a good time to set it up. With the plan in writing and the schedule in one place, small misunderstandings are less likely to become big ones.',
  },
  {
    q: 'What if the other parent won\'t join yet?',
    a: 'You can start alone. Set up the schedule, log expenses and keep your records, then invite the other parent when you\'re ready.',
  },
  {
    q: 'Can we set up our own custody schedule?',
    a: 'Yes. Week on/week off, 2-2-3, every other weekend or a custom pattern, plus holidays and swaps. Set it once, and handoffs and reminders follow.',
  },
  {
    q: 'What if we already have a court order?',
    a: 'Import it as a PDF or photo and the schedule is built from it. The custody tracker shows planned vs actual overnights, so you can see you\'re following it.',
  },
  {
    q: 'Is it private?',
    a: 'Yes. Your data is encrypted in transit and at rest, and it is never sold. An attorney or mediator sees your records only with consent.',
  },
  {
    q: 'What does "30% off for 3 years" actually mean?',
    a: 'Early-access families get 30% off any paid plan, locked in for 3 years. The discount stays with your account regardless of future price changes.',
  },
];

export default function FreshStartPage() {
  return (
    <div className="min-h-screen">
      {/* FAQPage structured data — paired with the visible FAQ below */}
      <FaqJsonLd
        items={faqs.map((f) => ({ question: f.q, answer: f.a }))}
      />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: 'CommonGround Fresh Start',
          description: 'Co-parenting app for newly separated parents who want a written plan, one shared schedule and fair expense splits.',
          url: 'https://www.find-commonground.com/fresh-start',
          provider: {
            '@type': 'Organization',
            name: 'CommonGround',
            url: 'https://www.find-commonground.com',
          },
          offers: {
            '@type': 'Offer',
            name: 'Early Adopter — 30% Off for 3 Years',
            description: 'Free to join, no card. Early-access families get 30% off any paid plan, locked in for 3 years.',
            eligibleQuantity: { '@type': 'QuantitativeValue', value: 50 },
          },
        }}
      />

      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-cg-sand via-cg-sand to-white" />
        <div className="absolute top-0 right-0 w-[600px] h-[600px] rounded-full bg-cg-sage/[0.04] blur-3xl -translate-y-1/3 translate-x-1/4" />

        <div className="relative max-w-6xl mx-auto px-6 pt-16 pb-20 lg:pt-24 lg:pb-28">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
            <div>
              <p className="text-cg-sage font-medium mb-4 tracking-wide uppercase text-sm">
                Newly separated
              </p>
              <h1
                className="text-4xl sm:text-5xl lg:text-[3.4rem] text-foreground mb-6 leading-[1.1] tracking-tight"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Who has the kids this weekend?{' '}
                <span className="text-cg-sage">Settle it once, in writing.</span>
              </h1>
              <p className="text-lg text-gray-600 leading-relaxed mb-8 max-w-xl">
                Put your plan in writing, set the schedule once and split costs fairly.
                Small misunderstandings stay small, and everything is on the record.
              </p>
              <a
                href={PRIMARY_CTA.href}
                className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-cg-sage-dark hover:shadow-lg hover:shadow-cg-sage/20 text-base"
              >
                {PRIMARY_CTA.label}
                <ArrowDown className="w-4 h-4" />
              </a>
              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-gray-600">
                {[...RISK_REVERSAL, 'Start on your own'].map((t) => (
                  <span key={t} className="flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4 text-cg-sage" />
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <div className="relative">
              <div className="relative rounded-2xl overflow-hidden shadow-2xl shadow-cg-sage/10">
                <Image
                  src="/images/marketing/cg_freshstart_hopeful.jpg"
                  alt="A hopeful parent and child in a bright new home, starting fresh"
                  width={1000}
                  height={667}
                  className="w-full h-auto object-cover"
                  priority
                  sizes="(max-width: 768px) 100vw, 50vw"
                />
              </div>
              <div className="absolute -bottom-4 -left-4 w-24 h-24 rounded-full border-2 border-cg-amber/30 -z-10" />
              <div className="absolute -top-4 -right-4 w-16 h-16 rounded-full bg-cg-sage/10 -z-10" />
            </div>
          </div>
        </div>
      </section>

      {/* PAIN POINTS */}
      <section className="py-20 lg:py-28 bg-white">
        <div className="max-w-4xl mx-auto px-6">
          <div className="text-center mb-14">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Sound familiar?
            </h2>
            <p className="text-gray-600 text-lg">
              Small cracks like these are how a good start unravels.
            </p>
          </div>

          <div className="space-y-6">
            {painPoints.map((point, i) => (
              <div
                key={i}
                className="group relative bg-cg-sand rounded-2xl p-6 sm:p-8 border border-transparent hover:border-cg-sage/20 transition-colors duration-300"
              >
                <div className="flex flex-col sm:flex-row gap-4 sm:gap-8">
                  <div className="flex-1">
                    <span className="text-xs font-semibold uppercase tracking-wider text-gray-600 mb-2 block">
                      Without structure
                    </span>
                    <p className="text-gray-600 line-through decoration-[#E85D75]/40 decoration-2">
                      {point.old}
                    </p>
                  </div>
                  <div className="hidden sm:flex items-center">
                    <div className="w-8 h-px bg-cg-sage/40" />
                    <CheckCircle className="w-5 h-5 text-cg-sage mx-1 flex-shrink-0" />
                    <div className="w-8 h-px bg-cg-sage/40" />
                  </div>
                  <div className="sm:hidden flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-cg-sage" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-cg-sage">
                      With CommonGround
                    </span>
                  </div>
                  <div className="flex-1">
                    <span className="hidden sm:block text-xs font-semibold uppercase tracking-wider text-cg-sage mb-2">
                      With CommonGround
                    </span>
                    <p className="text-foreground font-medium">
                      {point.cg}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════
          STORY — the reader's own week, before and after
      ═══════════════════════════════════════════════════ */}
      <section className="relative overflow-hidden py-20 lg:py-28 bg-gradient-to-b from-background to-white">
        <div className="max-w-3xl mx-auto px-6">
          <div className="text-center mb-16">
            <p className="font-medium mb-3 tracking-wide uppercase text-sm" style={{ color: '#E85D75' }}>
              What it can look like
            </p>
            <h2
              className="text-3xl sm:text-4xl lg:text-[2.75rem] text-foreground leading-[1.15]"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              The first week that feels like a fresh start
            </h2>
          </div>
          <div className="relative">
            <div className="absolute left-[19px] top-3 bottom-3 w-px bg-gradient-to-b from-[#E85D75]/40 via-cg-amber/40 to-cg-sage/50" />
            <div className="space-y-10">
              {story.map((beat, i) => {
                const dot =
                  beat.tone === 'before'
                    ? '#E85D75'
                    : beat.tone === 'turn'
                    ? 'var(--cg-amber)'
                    : 'var(--cg-sage)';
                return (
                  <div key={i} className="relative pl-14">
                    <div className="absolute left-0 top-0.5">
                      <div
                        className="w-10 h-10 rounded-full bg-white border-2 flex items-center justify-center shadow-sm"
                        style={{ borderColor: dot }}
                      >
                        <div className="w-3 h-3 rounded-full" style={{ backgroundColor: dot }} />
                      </div>
                    </div>
                    <span
                      className="block text-xs font-semibold uppercase tracking-wider mb-2"
                      style={{ color: dot }}
                    >
                      {beat.time}
                    </span>
                    {beat.kicker ? (
                      <p
                        className="text-xl sm:text-2xl text-foreground leading-relaxed"
                        style={{ fontFamily: 'var(--font-serif)' }}
                      >
                        {beat.text}
                      </p>
                    ) : (
                      <p className="text-gray-600 leading-relaxed text-[17px]">{beat.text}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <p className="text-center text-gray-600 text-lg mt-16 max-w-2xl mx-auto">
            A fresh start isn&apos;t forgetting what happened. It&apos;s putting a
            calmer system in place. Here&apos;s how.
          </p>
        </div>
      </section>

      {/* FEATURES */}
      <section className="py-20 lg:py-28 bg-gradient-to-b from-white to-cg-sand">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-14">
            <p className="text-cg-sage font-medium mb-3 tracking-wide uppercase text-sm">
              How it works
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Set it up once. Then get on with your life.
            </h2>
            <p className="text-gray-600 text-lg max-w-2xl mx-auto">
              Put the plan in writing, set the schedule and share costs fairly.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6 lg:gap-8">
            {features.map((feature) => {
              return (
                <div
                  key={feature.name}
                  className="group relative bg-white rounded-2xl p-8 border border-gray-100 hover:border-gray-200 shadow-sm hover:shadow-md transition-all duration-300"
                >
                  <div
                    className="w-12 h-12 rounded-xl flex items-center justify-center mb-5"
                    style={{ backgroundColor: `${feature.accent}15` }}
                  >
                    <BrandIcon name={feature.brandIcon} size={24} />
                  </div>
                  <span
                    className="inline-block text-xs font-bold uppercase tracking-widest mb-2"
                    style={{ color: feature.accent }}
                  >
                    {feature.name}
                  </span>
                  <h3
                    className="text-xl text-foreground mb-3"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    {feature.tagline}
                  </h3>
                  <p className="text-gray-600 leading-relaxed text-[15px]">
                    {feature.description}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Mid-page CTA */}
          <div className="mt-12 text-center">
            <a
              href={PRIMARY_CTA.href}
              className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-cg-sage-dark hover:shadow-lg hover:shadow-cg-sage/20 text-base"
            >
              {PRIMARY_CTA.label}
              <ArrowDown className="w-4 h-4" />
            </a>
            <p className="mt-3 text-sm text-gray-600">{RISK_REVERSAL.join(' · ')}</p>
          </div>
        </div>
      </section>

      {/* SOCIAL PROOF — Rivera Family (4Ever Forward grant) */}
      <section className="py-20 lg:py-24 bg-cg-sand">
        <div className="max-w-4xl mx-auto px-6">
          <div className="relative bg-white rounded-3xl p-8 sm:p-12 shadow-sm border border-gray-100">
            <Quote className="w-10 h-10 text-cg-sage/20 mb-6" />
            <blockquote
              className="text-xl sm:text-2xl text-foreground leading-relaxed mb-8"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Their mediator said it was the first time she had seen them
              cooperate — on anything — after two years of conflict.
            </blockquote>
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-cg-sage/10 flex items-center justify-center">
                <span className="text-cg-sage font-semibold text-lg">R</span>
              </div>
              <div>
                <p className="font-semibold text-foreground">The Rivera Family</p>
                <p className="text-sm text-gray-600">
                  4Ever Forward Foundation Grant Program
                </p>
              </div>
            </div>
            <div className="absolute top-0 right-0 w-32 h-32 overflow-hidden rounded-tr-3xl">
              <div className="absolute -top-16 -right-16 w-32 h-32 rounded-full border-2 border-cg-amber/10" />
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-20 lg:py-24 bg-white">
        <div className="max-w-3xl mx-auto px-6">
          <h2
            className="text-3xl sm:text-4xl text-foreground mb-12 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Questions you might have
          </h2>
          <div className="space-y-4">
            {faqs.map((faq, i) => (
              <details
                key={i}
                className="group bg-white rounded-xl border border-gray-100 overflow-hidden"
              >
                <summary className="flex items-center justify-between gap-4 p-6 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <h3 className="font-semibold text-foreground text-left">{faq.q}</h3>
                  <ChevronDown className="w-5 h-5 text-gray-600 flex-shrink-0 transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <div className="px-6 pb-6 -mt-1">
                  <p className="text-gray-600 leading-relaxed">{faq.a}</p>
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* EARLY ACCESS — close */}
      <section id="early-adopter" className="py-20 lg:py-28 bg-cg-sand scroll-mt-20">
        <div className="max-w-2xl mx-auto px-6">
          <div className="text-center mb-10">
            <p className="text-cg-amber font-medium mb-3 tracking-wide uppercase text-sm">
              Early access
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Start your new chapter on calm footing
            </h2>
            <p className="text-gray-600 text-lg">
              Free to join, no card needed. Early members get 30% off any paid plan,
              locked in for 3 years.
            </p>
          </div>
          <EarlyAdopterForm source="fresh_start" />
        </div>
      </section>
    </div>
  );
}
