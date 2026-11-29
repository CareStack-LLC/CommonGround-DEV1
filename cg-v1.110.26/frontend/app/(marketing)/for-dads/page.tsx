import type { Metadata } from 'next';
import Image from 'next/image';
import { EarlyAdopterForm } from '@/components/marketing/early-adopter-form';
import { JsonLd } from '@/components/marketing/json-ld';
import { FaqJsonLd } from '@/components/marketing';
import {
  MessageSquare,
  Video,
  FileText,
  ArrowDown,
  CheckCircle,
  ChevronDown,
  Quote,
  Shield,
  Lock,
  FileCheck,
  EyeOff,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Dads: co-parent without walking on eggshells | CommonGround',
  description:
    'Worried every text gets twisted? Keep messages calm, your parenting time on the record and your kids close between visits. Join early access, free.',
  alternates: { canonical: '/for-dads' },
  openGraph: {
    type: 'website',
    title: 'Dads: co-parent without walking on eggshells | CommonGround',
    description:
      'Calmer messages, your parenting time on the record, and KidSpace calls with your kids between visits. Join early access, free.',
    url: 'https://www.find-commonground.com/for-dads',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Dads: co-parent without walking on eggshells | CommonGround',
    description:
      'Calmer messages, your time on the record, and calls with your kids between visits.',
  },
};

/* Pre-launch: the primary CTA goes to the early-access form on this page. */
const PRIMARY_CTA = { label: 'Get early access', href: '#early-adopter' };
const RISK_REVERSAL = ['Free to join', 'No card', '30% off paid plans for 3 years'];

const outcomes = [
  {
    icon: Video,
    text: 'Time with your kids between visits: video calls and games together in KidSpace.',
  },
  {
    icon: FileText,
    text: 'Every message timestamped and kept, so there’s no arguing over who said what.',
  },
  {
    icon: MessageSquare,
    text: 'A calmer reply when you’re upset: ARIA suggests better wording before you send.',
  },
  {
    icon: FileCheck,
    text: 'An organized file your attorney can use, ready the day you need it.',
  },
  {
    icon: CheckCircle,
    text: 'Handoffs with a one-tap GPS check-in, so there’s less to argue about at the curb.',
  },
];

const trustBand = [
  { icon: Shield, label: 'SHA-256 integrity-checked exports' },
  { icon: FileText, label: 'Messages can’t be deleted' },
  { icon: Lock, label: 'Encrypted in transit and at rest' },
  { icon: EyeOff, label: 'Your data is never sold' },
];

const features = [
  {
    icon: MessageSquare,
    name: 'ARIA',
    tagline: 'Say what you mean, without the heat',
    description:
      'ARIA reviews your message before it sends and suggests calmer wording. You stay clear and child-focused, and every message is timestamped and kept.',
    accent: 'var(--cg-amber)',
  },
  {
    icon: Video,
    name: 'KidSpace',
    tagline: 'Stay close between visits',
    description:
      'Your kids video call you in KidSpace and play games with you during the call, like checkers or connect four. Parents set the controls.',
    accent: 'var(--cg-sage)',
  },
  {
    icon: FileText,
    name: 'Court-ready exports',
    tagline: 'Your time, on the record',
    description:
      'Messages, handoffs and planned vs actual overnights, exported in one file with a SHA-256 integrity check. Not a folder of screenshots.',
    accent: 'var(--cg-slate)',
  },
];

const faqs = [
  {
    q: 'What if the other parent won’t join?',
    a: 'You can start alone. Set up your schedule, check in at handoffs and keep your records, then invite the other parent when you’re ready.',
  },
  {
    q: 'Will using this make things worse?',
    a: 'It’s built to lower the temperature. ARIA suggests calmer wording before you send, and handoffs can happen with a check-in instead of a conversation.',
  },
  {
    q: 'Is it private?',
    a: 'Yes. Your data is encrypted in transit and at rest, and it is never sold. An attorney or mediator sees your records only with consent.',
  },
  {
    q: 'Can I use it in court?',
    a: 'Every message, schedule change and handoff is timestamped and kept, and exports carry a SHA-256 integrity check. What a court accepts is up to the court, so ask your attorney.',
  },
  {
    q: 'What does "30% off for 3 years" actually mean?',
    a: 'Early-access families get 30% off any paid plan, locked in for 3 years. The discount stays with your account regardless of future price changes.',
  },
];

const story = [
  { time: 'Championship week', tone: 'before', text: 'The group text about the big game lands. You offer to drive. The reply turns into a list of everything that went wrong since March.' },
  { time: 'Every time before', tone: 'before', text: 'You’d let it go and skip the game rather than start a fight, and hope the kids knew you tried.' },
  { time: 'The week it shifts', tone: 'turn', text: 'You put the schedule into CommonGround, turn on ARIA and check in at every handoff. Not to win anything, just to show up clearly.' },
  { time: 'This season', tone: 'after', text: 'Your parenting time is on the record. The game is on both calendars. Your messages stay short and about your son.' },
  { time: 'Game night', tone: 'after', kicker: true, text: 'You’re in the third row when he looks up into the stands. You’re already there.' },
];

export default function ForDadsPage() {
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
          name: 'CommonGround for Dads',
          description: 'Co-parenting app for dads who want calm messages, their parenting time on the record and time with their kids between visits.',
          url: 'https://www.find-commonground.com/for-dads',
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
        <div className="absolute inset-0 bg-gradient-to-b from-background via-background to-white" />

        <div className="relative max-w-6xl mx-auto px-6 pt-16 pb-20 lg:pt-24 lg:pb-28">
          <div className="grid items-center gap-10 lg:gap-14 lg:grid-cols-2">
            <div className="text-center lg:text-left">
              <p className="text-cg-slate font-medium mb-4 tracking-wide uppercase text-sm">
                For dads who want to stay close
              </p>
              <h1
                className="text-4xl sm:text-5xl lg:text-[3.4rem] text-foreground mb-6 leading-[1.1] tracking-tight"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Being a good dad shouldn&apos;t mean{' '}
                <span className="text-cg-sage">walking on eggshells</span>
              </h1>
              <p className="text-lg text-gray-600 leading-relaxed mb-8 max-w-xl mx-auto lg:mx-0">
                When every text feels like it could be used against you, it&apos;s hard to
                just be Dad. Keep your messages calm, your parenting time on the record
                and your kids close between visits.
              </p>
              <a
                href={PRIMARY_CTA.href}
                className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-[#2E9577] hover:shadow-lg hover:shadow-cg-sage/20 text-base"
              >
                {PRIMARY_CTA.label}
                <ArrowDown className="w-4 h-4" />
              </a>

              <ul className="mt-6 flex flex-wrap justify-center lg:justify-start gap-x-5 gap-y-2">
                {RISK_REVERSAL.map((item) => (
                  <li
                    key={item}
                    className="flex items-center gap-1.5 text-sm text-gray-600"
                  >
                    <CheckCircle className="w-4 h-4 text-cg-sage flex-shrink-0" />
                    {item}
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
                poster="/images/marketing/cg_fordads_bond.jpg"
                aria-label="A father and his son laughing together outdoors"
                className="w-full rounded-3xl shadow-xl object-cover aspect-[3/2]"
              >
                <source src="/videos/marketing/cg_fordads_hero.mp4" type="video/mp4" />
              </video>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════
          STORY — the reader's own season, before and after
      ═══════════════════════════════════════════════════ */}
      <section className="relative overflow-hidden py-20 lg:py-28 bg-gradient-to-b from-background to-white">
        <div className="max-w-3xl mx-auto px-6">
          <div className="text-center mb-16">
            <p className="font-medium mb-3 tracking-wide uppercase text-sm" style={{ color: 'var(--cg-slate)' }}>
              What it can look like
            </p>
            <h2
              className="text-3xl sm:text-4xl lg:text-[2.75rem] text-foreground leading-[1.15]"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              The season you stop feeling like a visitor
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
            You don&apos;t have to argue your way into your kids&apos; lives. You just
            keep showing up, and it&apos;s on the record.
          </p>
        </div>
      </section>

      {/* FEATURES */}
      <section className="py-20 lg:py-28 bg-gradient-to-b from-white to-background">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-14">
            <p className="text-cg-sage font-medium mb-3 tracking-wide uppercase text-sm">
              Your corner
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Tools that have your back
            </h2>
            <p className="text-gray-600 text-lg max-w-2xl mx-auto">
              You shouldn&apos;t need to be a lawyer to stay close to your kids.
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
                  <div
                    className="w-12 h-12 rounded-xl flex items-center justify-center mb-5"
                    style={{ backgroundColor: `${feature.accent}15` }}
                  >
                    <Icon className="w-6 h-6" style={{ color: feature.accent }} />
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
        </div>
      </section>

      {/* OUTCOME / TRANSFORMATION */}
      <section className="py-20 lg:py-28 bg-background">
        <div className="max-w-6xl mx-auto px-6">
          <div className="grid items-center gap-10 lg:gap-14 lg:grid-cols-2">
            <div className="relative order-last lg:order-first mx-auto w-full max-w-xl lg:max-w-none">
              <Image
                src="/images/marketing/cg_home_hero.jpg"
                alt="A dad and his daughter sharing a calm moment together using the CommonGround app"
                width={1200}
                height={800}
                className="w-full h-auto rounded-3xl shadow-xl object-cover"
              />
            </div>

            <div className="text-center lg:text-left">
              <p className="text-cg-slate font-medium mb-3 tracking-wide uppercase text-sm">
                What changes
              </p>
              <h2
                className="text-3xl sm:text-4xl text-foreground mb-5 leading-tight"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Show up, and have it on the record
              </h2>
              <p className="text-gray-600 text-lg leading-relaxed mb-8 max-w-xl mx-auto lg:mx-0">
                You don&apos;t need to win an argument. You need to be there, with a
                clear record while you are.
              </p>

              <ul className="space-y-4 text-left">
                {outcomes.map((outcome) => {
                  const Icon = outcome.icon;
                  return (
                    <li key={outcome.text} className="flex gap-4">
                      <span
                        className="flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center mt-0.5"
                        style={{ backgroundColor: '#3DAA8A15' }}
                      >
                        <Icon className="w-5 h-5 text-cg-sage" />
                      </span>
                      <p className="text-foreground leading-relaxed pt-1">
                        {outcome.text}
                      </p>
                    </li>
                  );
                })}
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

      {/* TRUST / CREDIBILITY BAND */}
      <section className="py-10 bg-white border-y border-gray-100">
        <div className="max-w-5xl mx-auto px-6">
          <ul className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4 sm:gap-x-12">
            {trustBand.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.label}
                  className="flex items-center gap-2 text-sm font-medium text-foreground"
                >
                  <Icon className="w-5 h-5 text-cg-sage flex-shrink-0" />
                  {item.label}
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* SOCIAL PROOF — 4Ever Forward grant participant */}
      <section className="py-20 lg:py-24 bg-background">
        <div className="max-w-3xl mx-auto px-6">
          <div className="relative bg-white rounded-3xl p-8 sm:p-10 shadow-sm border border-gray-100 overflow-hidden">
            <Quote className="w-10 h-10 text-cg-sage/20 mb-6" />
            <blockquote
              className="text-xl text-foreground leading-relaxed mb-8"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              My son stopped asking &ldquo;is Mom mad?&rdquo; because the tension
              at handoffs had disappeared. Now we have a standing KidSpace movie
              night every Wednesday — even on weeks when we&apos;re apart.
            </blockquote>
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-cg-slate/10 flex items-center justify-center flex-shrink-0">
                <span className="text-cg-slate font-semibold text-lg">M</span>
              </div>
              <div>
                <p className="font-semibold text-foreground">Marcus</p>
                <p className="text-sm text-gray-600">
                  4Ever Forward Foundation Grant Program
                </p>
              </div>
            </div>
            <div className="absolute top-0 right-0 w-32 h-32 overflow-hidden rounded-tr-3xl pointer-events-none">
              <div className="absolute -top-16 -right-16 w-32 h-32 rounded-full border-2 border-cg-amber/10" />
            </div>
          </div>
        </div>
      </section>

      {/* FAQ — objections before the sign-up */}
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
              Your kids need you there
            </h2>
            <p className="text-gray-600 text-lg">
              Free to join, no card needed. Early members get 30% off any paid plan,
              locked in for 3 years.
            </p>
          </div>
          <EarlyAdopterForm source="for_dads" />
        </div>
      </section>
    </div>
  );
}
