import type { Metadata } from 'next';
import Image from 'next/image';
import { EarlyAdopterForm } from '@/components/marketing/early-adopter-form';
import { JsonLd } from '@/components/marketing/json-ld';
import { FaqJsonLd } from '@/components/marketing';
import {
  MessageSquare,
  Calendar,
  DollarSign,
  ArrowDown,
  CheckCircle,
  ChevronDown,
  Quote,
  Shield,
  Lock,
  FileText,
  EyeOff,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Moms: stop being the one who remembers it all | CommonGround',
  description:
    'Carrying the whole mental load? Shared reminders, fair expense splits and calmer messages take some of it off you. Join early access, free.',
  alternates: { canonical: '/for-moms' },
  openGraph: {
    type: 'website',
    title: 'Moms: stop being the one who remembers it all | CommonGround',
    description:
      'Handoff reminders for both parents, fair expense splits and calmer messages. Join early access, free.',
    url: 'https://www.find-commonground.com/for-moms',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Moms: stop being the one who remembers it all | CommonGround',
    description:
      'Shared reminders, fair expense splits and calmer messages for moms.',
  },
};

/* Pre-launch: the primary CTA goes to the early-access form on this page. */
const PRIMARY_CTA = { label: 'Get early access', href: '#early-adopter' };
const RISK_REVERSAL = ['Free to join', 'No card', '30% off paid plans for 3 years'];

const outcomes = [
  {
    title: 'No more chasing payments',
    body: 'Costs are split and receipts kept in one place. You stop being the collections department.',
  },
  {
    title: 'No more "did you forget?"',
    body: 'Both of you get reminders before every handoff. Keeping track stops landing on you.',
  },
  {
    title: 'No more screenshot hunts',
    body: 'Every message is timestamped and kept. You never have to scroll back to prove what was said.',
  },
  {
    title: 'More of you for your kids',
    body: 'Less time coordinating means more time at the table, at the game and at bedtime.',
  },
  {
    title: 'Room to breathe',
    body: 'The mental load gets quieter. You get to be a mom, not a project manager.',
  },
];

const trustBand = [
  { icon: Shield, label: 'Court-ready records' },
  { icon: FileText, label: 'Messages can’t be deleted' },
  { icon: Lock, label: 'Encrypted in transit and at rest' },
  { icon: EyeOff, label: 'Your data is never sold' },
];

const testimonials = [
  {
    quote:
      'CommonGround gave us structure when everything felt chaotic. The automated schedule means neither of us can "forget" anymore.',
    name: 'The Rivera Family',
    sub: '4Ever Forward Foundation Grant Program',
    initial: 'R',
  },
  {
    quote:
      'I used to dread my phone lighting up. Now the hard stuff is just handled — logged, calm, done. I found focus instead of fear, and my kids got a calmer mom.',
    name: 'Diana M.',
    sub: 'Mom of two, co-parenting two years',
    initial: 'D',
  },
];

const story = [
  {
    time: '6:42 PM',
    tone: 'before',
    text:
      'Your phone lights up. Your stomach drops before you read it: a simple question about Friday’s pickup that somehow, again, turns into something else.',
  },
  {
    time: 'Every night before',
    tone: 'before',
    text:
      'You reread it five times. Draft a reply, delete it, screenshot it just in case. Then carry it into bedtime and the soccer game you barely see.',
  },
  {
    time: 'The evening it shifts',
    tone: 'turn',
    text:
      'You set the custody schedule once, turn on ARIA, and stop carrying it all alone.',
  },
  {
    time: 'This Tuesday',
    tone: 'after',
    text:
      'Friday’s pickup is on both calendars, and both of you get a reminder. The cleats receipt is logged. You read the text once, answer what matters and look back up.',
  },
  {
    time: 'That same night',
    tone: 'after',
    kicker: true,
    text:
      'Your daughter scores in the second half. For the first time in a long time, you see the whole game.',
  },
];

const features = [
  {
    icon: MessageSquare,
    name: 'ARIA',
    tagline: 'Reply once, and move on',
    description:
      'ARIA reviews your reply before it sends and suggests calmer wording, so you answer what matters and skip the rest. Every message is kept.',
    accent: 'var(--cg-amber)',
  },
  {
    icon: Calendar,
    name: 'Schedule and reminders',
    tagline: 'No more “did you forget?”',
    description:
      'Set the custody schedule once, or import your court order. Both parents get reminders 24 hours and 2 hours before each handoff.',
    accent: 'var(--cg-sage)',
  },
  {
    icon: DollarSign,
    name: 'ClearFund',
    tagline: 'Stop chasing payments',
    description:
      'Costs split by your agreement. The other parent approves new expenses before payment, can pay by card, and receipts are kept.',
    accent: '#E85D75',
  },
];

const faqs = [
  {
    q: 'What if the other parent won’t use it?',
    a: 'You can start alone. Track expenses, set up the schedule and keep your records, then invite the other parent when you’re ready.',
  },
  {
    q: 'Is it private?',
    a: 'Yes. Your data is encrypted in transit and at rest, and it is never sold. An attorney or mediator sees your records only with consent.',
  },
  {
    q: 'Can I use it in court?',
    a: 'Messages, schedules and expenses are timestamped and kept, and exports carry a SHA-256 integrity check. What a court accepts is up to the court, so ask your attorney.',
  },
  {
    q: 'How is this different from texting or a shared calendar?',
    a: 'Texts can be deleted and screenshots questioned. Here, messages are kept, reminders go to both parents, and the schedule, expenses and records live in one place.',
  },
  {
    q: 'Will this make co-parenting feel more combative?',
    a: 'It’s built to lower the temperature. ARIA suggests calmer wording before you send, reminders go out on their own, and the record is kept quietly in the background.',
  },
  {
    q: 'What does "30% off for 3 years" actually mean?',
    a: 'Early-access families get 30% off any paid plan, locked in for 3 years. The discount stays with your account regardless of future price changes.',
  },
];

export default function ForMomsPage() {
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
          name: 'CommonGround for Moms',
          description: 'Co-parenting app for moms carrying the mental load: shared handoff reminders, fair expense splits and calmer messages.',
          url: 'https://www.find-commonground.com/for-moms',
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

      {/* ═══════════════════════════════════════════════════
          HERO — Emotional, direct, editorial
      ═══════════════════════════════════════════════════ */}
      <section className="relative overflow-hidden">
        {/* Gradient backdrop */}
        <div className="absolute inset-0 bg-gradient-to-b from-background via-background to-white" />

        <div className="relative max-w-6xl mx-auto px-6 pt-16 pb-20 lg:pt-24 lg:pb-28">
          <div className="grid items-center gap-10 lg:gap-14 lg:grid-cols-2">
            {/* Copy */}
            <div className="text-center lg:text-left">
              <p className="text-[#E85D75] font-medium mb-4 tracking-wide uppercase text-sm">
                For moms carrying the mental load
              </p>
              <h1
                className="text-4xl sm:text-5xl lg:text-[3.4rem] text-foreground mb-6 leading-[1.1] tracking-tight"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                You shouldn&apos;t have to be{' '}
                <span className="text-cg-sage">the one who remembers everything.</span>
              </h1>
              <p className="text-lg text-gray-600 leading-relaxed mb-8 max-w-xl mx-auto lg:mx-0">
                Pickups, payments, forms and the texts that turn into something else.
                Share the reminders, split costs fairly and keep messages about the kids.
              </p>
              <a
                href={PRIMARY_CTA.href}
                className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-[#2E9577] hover:shadow-lg hover:shadow-cg-sage/20 text-base"
              >
                {PRIMARY_CTA.label}
                <ArrowDown className="w-4 h-4" />
              </a>

              {/* Trust microbar */}
              <ul className="mt-6 flex flex-wrap justify-center lg:justify-start gap-x-5 gap-y-2">
                {RISK_REVERSAL.map((point) => (
                  <li
                    key={point}
                    className="inline-flex items-center gap-1.5 text-sm text-gray-600"
                  >
                    <CheckCircle className="w-4 h-4 text-cg-sage flex-shrink-0" />
                    {point}
                  </li>
                ))}
              </ul>
            </div>

            {/* Hero — subtle looping video with the still image as poster/fallback */}
            <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
              <video
                autoPlay
                muted
                loop
                playsInline
                preload="auto"
                poster="/images/marketing/cg_formoms_calm.jpg"
                aria-label="A calm mother relaxing at home, smiling at her phone"
                className="w-full rounded-3xl shadow-xl object-cover aspect-[3/2]"
              >
                <source src="/videos/marketing/cg_formoms_hero.mp4" type="video/mp4" />
              </video>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════
          STORY — the reader's own week, before and after
      ═══════════════════════════════════════════════════ */}
      <section className="relative overflow-hidden py-20 lg:py-28 bg-gradient-to-b from-background to-white">
        <div className="max-w-3xl mx-auto px-6">
          <div className="text-center mb-16">
            <p className="text-[#E85D75] font-medium mb-3 tracking-wide uppercase text-sm">
              What it can look like
            </p>
            <h2
              className="text-3xl sm:text-4xl lg:text-[2.75rem] text-foreground leading-[1.15]"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              The Tuesday you stop bracing for your phone
            </h2>
          </div>

          {/* Narrative timeline */}
          <div className="relative">
            {/* Vertical connecting line */}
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
                    {/* Dot marker */}
                    <div className="absolute left-0 top-0.5">
                      <div
                        className="w-10 h-10 rounded-full bg-white border-2 flex items-center justify-center shadow-sm"
                        style={{ borderColor: dot }}
                      >
                        <div
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: dot }}
                        />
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
                      <p className="text-gray-600 leading-relaxed text-[17px]">
                        {beat.text}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Transition line to the solution */}
          <p className="text-center text-gray-600 text-lg mt-16 max-w-2xl mx-auto">
            You won&apos;t find more hours in the day. You can stop spending them
            on the chasing. Here&apos;s what carries the weight.
          </p>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════
          HOW CG HELPS — 3 Feature Cards
      ═══════════════════════════════════════════════════ */}
      <section className="py-20 lg:py-28 bg-gradient-to-b from-white to-background">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-14">
            <p className="text-cg-sage font-medium mb-3 tracking-wide uppercase text-sm">
              Built for this
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Three jobs you can hand off
            </h2>
            <p className="text-gray-600 text-lg max-w-2xl mx-auto">
              Set them up once. Then let them run in the background.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6 lg:gap-8">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.name}
                  className="group relative bg-white rounded-2xl p-8 border border-gray-100 hover:border-gray-200 shadow-sm hover:shadow-md transition-all duration-300"
                >
                  {/* Icon */}
                  <div
                    className="w-12 h-12 rounded-xl flex items-center justify-center mb-5"
                    style={{ backgroundColor: `${feature.accent}15` }}
                  >
                    <Icon className="w-6 h-6" style={{ color: feature.accent }} />
                  </div>
                  {/* Badge */}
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
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════
          OUTCOMES — "Your week, lighter"
      ═══════════════════════════════════════════════════ */}
      <section className="py-20 lg:py-28 bg-background">
        <div className="max-w-6xl mx-auto px-6">
          <div className="grid items-center gap-10 lg:gap-16 lg:grid-cols-2">
            {/* Image */}
            <div className="relative order-2 lg:order-1 mx-auto w-full max-w-xl lg:max-w-none">
              <Image
                src="/images/marketing/cg_features_hero.jpg"
                alt="A calm, confident mom checking her phone with a relaxed smile"
                width={1200}
                height={800}
                className="w-full h-auto rounded-3xl shadow-xl object-cover"
              />
            </div>

            {/* Copy */}
            <div className="order-1 lg:order-2 text-center lg:text-left">
              <p className="text-cg-sage font-medium mb-3 tracking-wide uppercase text-sm">
                What changes
              </p>
              <h2
                className="text-3xl sm:text-4xl text-foreground mb-4 leading-tight"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Your week, lighter
              </h2>
              <p className="text-gray-600 text-lg mb-8 max-w-xl mx-auto lg:mx-0">
                When the chasing stops, the weight you&apos;ve carried alone gets lighter.
              </p>

              <ul className="space-y-5 text-left">
                {outcomes.map((item) => (
                  <li key={item.title} className="flex gap-4">
                    <CheckCircle className="w-5 h-5 text-cg-sage flex-shrink-0 mt-1" />
                    <div>
                      <p className="font-semibold text-foreground">{item.title}</p>
                      <p className="text-gray-600 text-[15px] leading-relaxed">
                        {item.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>

              <a
                href={PRIMARY_CTA.href}
                className="mt-8 inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-[#2E9577] hover:shadow-lg hover:shadow-cg-sage/20 text-base"
              >
                {PRIMARY_CTA.label}
                <ArrowDown className="w-4 h-4" />
              </a>
              <p className="mt-3 text-sm text-gray-600">{RISK_REVERSAL.join(' · ')}</p>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════
          TRUST BAND — slim credibility row
      ═══════════════════════════════════════════════════ */}
      <section className="py-10 lg:py-12 bg-white border-y border-gray-100">
        <div className="max-w-5xl mx-auto px-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 md:gap-4">
            {trustBand.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="flex flex-col sm:flex-row items-center justify-center gap-2 text-center sm:text-left"
                >
                  <Icon className="w-5 h-5 text-cg-sage flex-shrink-0" />
                  <span className="text-sm font-medium text-foreground">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════
          SOCIAL PROOF — 4Ever Forward grant participants
      ═══════════════════════════════════════════════════ */}
      <section className="py-20 lg:py-24 bg-background">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-12">
            <h2
              className="text-3xl sm:text-4xl text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              In their words
            </h2>
          </div>

          <div className="grid md:grid-cols-2 gap-6 lg:gap-8">
            {testimonials.map((t) => (
              <div
                key={t.name}
                className="relative bg-white rounded-3xl p-8 sm:p-10 shadow-sm border border-gray-100 flex flex-col"
              >
                {/* Quote icon */}
                <Quote className="w-9 h-9 text-cg-sage/20 mb-5" />

                <blockquote
                  className="text-lg sm:text-xl text-foreground leading-relaxed mb-8 flex-1"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  {t.quote}
                </blockquote>

                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-cg-sage/10 flex items-center justify-center">
                    <span className="text-cg-sage font-semibold text-lg">
                      {t.initial}
                    </span>
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">{t.name}</p>
                    <p className="text-sm text-gray-600">{t.sub}</p>
                  </div>
                </div>

                {/* Decorative corner */}
                <div className="absolute top-0 right-0 w-32 h-32 overflow-hidden rounded-tr-3xl pointer-events-none">
                  <div className="absolute -top-16 -right-16 w-32 h-32 rounded-full border-2 border-cg-amber/10" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════
          FAQ
      ═══════════════════════════════════════════════════ */}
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
                  <h3 className="font-semibold text-foreground text-left">
                    {faq.q}
                  </h3>
                  <ChevronDown className="w-5 h-5 text-gray-600 flex-shrink-0 transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <div className="px-6 pb-6 -mt-1">
                  <p className="text-gray-600 leading-relaxed">
                    {faq.a}
                  </p>
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════
          EARLY ACCESS — close
      ═══════════════════════════════════════════════════ */}
      <section id="early-adopter" className="py-20 lg:py-28 bg-background scroll-mt-20">
        <div className="max-w-2xl mx-auto px-6">
          <div className="text-center mb-10">
            <p className="text-cg-amber font-medium mb-3 tracking-wide uppercase text-sm">
              Early access
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Put some of the weight down
            </h2>
            <p className="text-gray-600 text-lg">
              Free to join, no card needed. Early members get 30% off any paid plan,
              locked in for 3 years.
            </p>
          </div>

          <EarlyAdopterForm source="for_moms" />
        </div>
      </section>
    </div>
  );
}
