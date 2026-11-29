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
  Shield,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Need distance from the other parent? | CommonGround',
  description:
    'Hand off the kids with one-tap GPS check-in, keep every message in the app, and build a court-ready record. No need to share your phone number.',
  alternates: { canonical: '/safe-space' },
  openGraph: {
    type: 'website',
    title: 'Need distance from the other parent? | CommonGround',
    description:
      'One-tap GPS check-in at handoffs, messages that stay in the app, and a court-ready record.',
    url: 'https://www.find-commonground.com/safe-space',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Need distance from the other parent? | CommonGround',
    description:
      'Handoffs without the face-to-face, and a record you can take to court.',
  },
};

const RISK_REVERSAL = 'Free to join · No card · 30% off paid plans for 3 years';

const painPoints = [
  {
    old: 'Standing face to face with someone you need distance from, every handoff',
    cg: 'Silent handoff: one-tap GPS check-in at an agreed spot records the handoff, no conversation needed',
  },
  {
    old: 'Giving out your phone number and dreading every notification',
    cg: 'Messages stay inside CommonGround, and ARIA blocks threats before they are sent',
  },
  {
    old: 'Your word against theirs about who showed up, and when',
    cg: 'Every check-in is timestamped. One made without location is marked unverified, so the record stays honest',
  },
  {
    old: 'Paying a lawyer to sort through months of screenshots',
    cg: 'Export messages and handoffs by date as a court-ready record',
  },
];

const steps = [
  { title: 'Set up the schedule', body: 'Import your court order or build an agreement. Handoff times and places follow from it.' },
  { title: 'Check in at the handoff', body: 'Tap once at the agreed spot. GPS check-in records when and where.' },
  { title: 'Keep the record', body: 'Messages and handoffs are saved and can’t be deleted. Export them when you need to.' },
];

const features: {
  brandIcon: BrandIconName;
  name: string;
  tagline: string;
  description: string;
  accent: string;
}[] = [
  {
    brandIcon: 'exchange',
    name: 'Silent handoff',
    tagline: 'Handoffs without a conversation',
    description:
      'Each parent checks in with one tap at the handoff spot. GPS check-in records the time and place. QR check-in works too.',
    accent: 'var(--cg-sage)',
  },
  {
    brandIcon: 'aria',
    name: 'ARIA message review',
    tagline: 'Messages without the dread',
    description:
      'ARIA reviews each message before it sends, suggests calmer wording and blocks threats. Messages can’t be deleted.',
    accent: 'var(--cg-slate)',
  },
  {
    brandIcon: 'export',
    name: 'Court-ready records',
    tagline: 'A record you can hand to your attorney',
    description:
      'Messages, handoffs and schedule changes are timestamped. Exports include a SHA-256 integrity check.',
    accent: 'var(--cg-amber)',
  },
];

const faqs = [
  {
    q: 'Does the other parent get my phone number?',
    a: 'You don’t need to share it. Messages, schedules and handoffs all happen inside CommonGround.',
  },
  {
    q: 'Can the other parent see my location?',
    a: 'GPS check-in records whether you were at the agreed handoff spot when you checked in. It doesn’t show the other parent where you are the rest of the time.',
  },
  {
    q: 'What if I have a protective order?',
    a: 'Follow the terms of your order, and check with your attorney or advocate first. If written communication about the children is allowed, CommonGround keeps it in the app and on the record.',
  },
  {
    q: 'Can I use it in court?',
    a: 'You can export messages and handoffs as a court-ready record with a SHA-256 integrity check. What it shows is up to the court.',
  },
  {
    q: 'What if the other parent won’t join?',
    a: 'You can start alone: set up your schedule and record your own check-ins. Invite the other parent when you’re ready.',
  },
  {
    q: 'What is early access?',
    a: 'CommonGround hasn’t launched yet. Joining the list is free and needs no card, and early-access members get 30% off paid plans for 3 years.',
  },
];

export default function SafeSpacePage() {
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
          name: 'CommonGround Safe Space — co-parenting when you need distance',
          description: 'One-tap GPS check-in at handoffs, in-app messaging reviewed by ARIA, and court-ready records for parents who need distance from the other parent.',
          url: 'https://www.find-commonground.com/safe-space',
          provider: {
            '@type': 'Organization',
            name: 'CommonGround',
            url: 'https://www.find-commonground.com',
          },
          offers: {
            '@type': 'Offer',
            name: 'Early access — 30% off paid plans for 3 years',
            description: 'Free to join, no card. Early-access families get 30% off any paid plan, locked in for 3 years.',
          },
        }}
      />

      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-cg-sand via-cg-sand to-white" />
        <div className="absolute top-0 right-0 w-[500px] h-[500px] rounded-full bg-cg-sage/[0.04] blur-3xl -translate-y-1/2 translate-x-1/3" />

        <div className="relative max-w-6xl mx-auto px-6 pt-16 pb-20 lg:pt-24 lg:pb-28">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
            <div>
              <p className="text-cg-sage font-medium mb-4 tracking-wide uppercase text-sm flex items-center gap-2">
                <Shield className="w-4 h-4" />
                For parents who need distance
              </p>
              <h1
                className="text-4xl sm:text-5xl lg:text-[3.4rem] text-foreground mb-6 leading-[1.1] tracking-tight"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Need distance from the other parent?{' '}
                <span className="text-cg-sage">Co-parent without the face-to-face.</span>
              </h1>
              <p className="text-lg text-gray-600 leading-relaxed mb-8 max-w-xl">
                Check in at handoffs with one tap, keep every message inside the app,
                and build a record you can take to court. You don&apos;t need to share
                your phone number.
              </p>
              <a
                href="#early-adopter"
                className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-cg-sage-dark hover:shadow-lg hover:shadow-cg-sage/20 text-base"
              >
                Get early access
                <ArrowDown className="w-4 h-4" />
              </a>
              <p className="mt-4 text-sm text-gray-600">{RISK_REVERSAL}</p>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-gray-600">
                {['One-tap GPS check-in', 'No phone number needed', 'Encrypted in transit and at rest', 'Court-ready exports'].map((t) => (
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
                  src="/images/marketing/cg_safespace_calm.jpg"
                  alt="A calm, composed parent feeling safe and at ease at home"
                  width={1000}
                  height={667}
                  className="w-full h-auto object-cover"
                  priority
                  sizes="(max-width: 768px) 100vw, 50vw"
                />
              </div>
              <div className="absolute -bottom-4 -left-4 w-24 h-24 rounded-full border-2 border-cg-sage/30 -z-10" />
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
              You shouldn&apos;t have to give up your peace of mind to share parenting.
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
                      Today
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

      {/* HOW IT WORKS */}
      <section className="py-20 lg:py-24 bg-white">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-14">
            <p className="font-medium mb-3 tracking-wide uppercase text-sm" style={{ color: 'var(--cg-slate)' }}>
              How it works
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground leading-[1.15]"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Less contact, a clearer record
            </h2>
          </div>
          <ol className="grid md:grid-cols-3 gap-6 lg:gap-8">
            {steps.map((step, i) => (
              <li key={step.title} className="flex gap-4 items-start">
                <span className="w-10 h-10 bg-cg-sage rounded-full flex items-center justify-center text-white font-bold flex-shrink-0">
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-semibold text-foreground mb-1">{step.title}</h3>
                  <p className="text-gray-600 text-[15px] leading-relaxed">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* FEATURES */}
      <section className="py-20 lg:py-28 bg-gradient-to-b from-white to-cg-sand">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-14">
            <p className="text-cg-sage font-medium mb-3 tracking-wide uppercase text-sm">
              Safety by design
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              What keeps the distance
            </h2>
            <p className="text-gray-600 text-lg max-w-2xl mx-auto">
              Fewer moments face to face, fewer messages you dread, and a record
              that holds up.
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
          <div className="text-center mt-14">
            <a
              href="#early-adopter"
              className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-cg-sage-dark hover:shadow-lg hover:shadow-cg-sage/20 text-base"
            >
              Get early access
              <ArrowDown className="w-4 h-4" />
            </a>
            <p className="mt-4 text-sm text-gray-600">{RISK_REVERSAL}</p>
          </div>
        </div>
      </section>

      {/* SOCIAL PROOF — Diana */}
      <section className="py-20 lg:py-24 bg-cg-sand">
        <div className="max-w-4xl mx-auto px-6">
          <div className="relative bg-white rounded-3xl p-8 sm:p-12 shadow-sm border border-gray-100">
            <Quote className="w-10 h-10 text-cg-sage/20 mb-6" />
            <blockquote
              className="text-xl sm:text-2xl text-foreground leading-relaxed mb-8"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              For the first time in years, I could focus on my daughter —
              helping with homework, planning weekend adventures — instead
              of bracing for the next fight.
            </blockquote>
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-cg-sage/10 flex items-center justify-center">
                <span className="text-cg-sage font-semibold text-lg">D</span>
              </div>
              <div>
                <p className="font-semibold text-foreground">Diana</p>
                <p className="text-sm text-gray-600">
                  4Ever Forward Foundation Grant Program
                </p>
              </div>
            </div>
            <div className="absolute top-0 right-0 w-32 h-32 overflow-hidden rounded-tr-3xl">
              <div className="absolute -top-16 -right-16 w-32 h-32 rounded-full border-2 border-cg-sage/10" />
            </div>
          </div>
        </div>
      </section>

      {/* EARLY ADOPTER CTA */}
      <section id="early-adopter" className="py-20 lg:py-28 bg-white scroll-mt-20">
        <div className="max-w-2xl mx-auto px-6">
          <div className="text-center mb-10">
            <p className="text-cg-amber font-medium mb-3 tracking-wide uppercase text-sm">
              Early access
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Get the tools before your next handoff
            </h2>
            <p className="text-gray-600 text-lg">
              Join the list and be first to set up CommonGround. {RISK_REVERSAL}.
            </p>
          </div>
          <EarlyAdopterForm source="safe_space" />
        </div>
      </section>

      {/* FAQ */}
      <section className="py-20 lg:py-24 bg-cg-sand">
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
          <p className="mt-10 text-sm text-gray-600 text-center">
            CommonGround reduces contact and keeps a record. It can&apos;t guarantee your
            physical safety. If you&apos;re in danger, call 911 or the National Domestic
            Violence Hotline at 1-800-799-7233.
          </p>
          <div className="text-center mt-10">
            <a
              href="#early-adopter"
              className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-cg-sage-dark hover:shadow-lg hover:shadow-cg-sage/20 text-base"
            >
              Get early access
              <ArrowDown className="w-4 h-4" />
            </a>
            <p className="mt-4 text-sm text-gray-600">{RISK_REVERSAL}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
