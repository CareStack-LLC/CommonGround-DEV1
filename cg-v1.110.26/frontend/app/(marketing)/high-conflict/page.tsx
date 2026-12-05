import { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import {
  Shield,
  FileText,
  MessageSquare,
  Scale,
  Eye,
  Lock,
  ArrowRight,
  Check,
  Heart,
  Calendar,
  MapPin,
  Video,
  Gavel,
  Phone,
} from 'lucide-react';
import { FaqJsonLd } from '@/components/marketing';
import { EARLY_ACCESS } from '@/lib/early-access';

export const metadata: Metadata = {
  title: 'When co-parenting doesn’t feel safe | CommonGround',
  description:
    'Handoffs without a word, messages reviewed before they send, threats blocked, and a record no one can delete. Join early access, free.',
  keywords: 'co-parenting support, custody documentation app, parallel parenting app, structured co-parenting, custody records, co-parenting tools',
};

/**
 * High-conflict / safety landing page
 *
 * Readers may be in high-conflict or domestic-violence situations.
 * Calm, plain, no fear-mongering. Lead with less contact and the record.
 */

const PRIMARY_CTA = { label: 'Get early access', href: '/early-access' };
const RISK_REVERSAL = EARLY_ACCESS.terms;

const signsYouCouldBenefit = [
  'Your stomach drops when your phone lights up',
  'Handoffs are the hardest part of your week',
  'Plans change at the last minute, and it lands on you',
  'Your words get twisted or quoted out of context',
  'You’ve been told to “keep records” but don’t know how',
  'You’d rather not see or talk to the other parent at all',
  'You want your kids kept out of the middle',
  'You may need a clear record for court',
];

const story = [
  { time: '11:47 PM', tone: 'before', text: 'A message arrives late. Three long paragraphs. By the third line, your hands are shaking.' },
  { time: 'Until now', tone: 'before', text: 'You know the pattern: react, regret, then see your reply quoted later without the context.' },
  { time: 'This time', tone: 'turn', text: 'You write your reply in CommonGround. ARIA suggests a calmer version that sticks to the one fact that matters: pickup time.' },
  { time: 'The same night', tone: 'after', text: 'Two calm sentences, timestamped and saved. You put the phone down and sleep.' },
  { time: 'If it ever goes to court', tone: 'after', kicker: true, text: 'The record is already there. You don’t have to retell it.' },
];

const protectionFeatures = [
  {
    icon: MapPin,
    title: 'Handoffs with zero contact',
    description: 'Check in with one tap at the handoff spot. GPS check-in logs the time and place. A check-in without location is marked unverified.',
  },
  {
    icon: MessageSquare,
    title: 'Messages reviewed before they send',
    description: 'ARIA suggests calmer wording before you send. Messages with threats can’t be sent.',
  },
  {
    icon: FileText,
    title: 'Nothing can be deleted',
    description: 'Every message is timestamped and kept, with read receipts. Neither parent can quietly change or remove it.',
  },
  {
    icon: Calendar,
    title: 'A schedule that follows the order',
    description: 'Import your court order as a PDF or photo. Handoffs, holidays and reminders follow, so there’s less to discuss.',
  },
  {
    icon: Video,
    title: 'Supervised calls when required',
    description: 'When a court or both parents require it, KidSpace calls can be AI-supervised: a private warning, a pause, then the call ends, with a report.',
  },
  {
    icon: Scale,
    title: 'Court-ready exports',
    description: 'Export your record as a court-ready file with a SHA-256 integrity check, ready to share with your attorney.',
  },
];

const parallelParentingPoints = [
  {
    title: 'Less to negotiate',
    description: 'The schedule comes from your order or agreement, so there are fewer things to talk about.',
  },
  {
    title: 'No face-to-face handoffs',
    description: 'A one-tap GPS check-in replaces the conversation at the curb.',
  },
  {
    title: 'Kids kept out of the middle',
    description: 'Your children call each parent in KidSpace, so they don’t have to carry messages between homes.',
  },
];

const howItWorksSteps = [
  {
    title: 'Add your order or agreement',
    description: 'Upload a PDF or photo of your court order, or build an agreement step by step.',
  },
  {
    title: 'Start alone, or invite the other parent',
    description: 'You can set up your schedule and records on your own, and invite the other parent later.',
  },
  {
    title: 'Let the record build itself',
    description: 'Messages, handoffs and payments are timestamped and kept as you go.',
  },
];

const courtExportFeatures = [
  {
    title: 'Message history',
    description: 'Every message with its timestamp and read receipt.',
  },
  {
    title: 'Handoff log',
    description: 'Each check-in with its time, and its location when GPS confirmed it. Unverified check-ins are labeled.',
  },
  {
    title: 'Custody tracker',
    description: 'Planned overnights next to actual ones, straight from your schedule.',
  },
  {
    title: 'Expenses and payments',
    description: 'Shared costs, approvals, payments and receipts in one place.',
  },
  {
    title: 'Integrity check',
    description: 'Each export carries a SHA-256 hash, so anyone can confirm the file hasn’t changed.',
  },
  {
    title: 'Attorney access',
    description: 'Give your attorney or mediator access to your records, with consent.',
  },
];

const safetyPoints = [
  {
    icon: Lock,
    title: 'Encrypted',
    description: 'Your messages and records are encrypted in transit and at rest.',
  },
  {
    icon: Shield,
    title: 'Never sold',
    description: 'Your data is never sold to anyone, for any reason.',
  },
  {
    icon: Eye,
    title: 'You choose who sees it',
    description: 'Professionals such as an attorney or mediator see your records only with consent.',
  },
];

const faqs = [
  {
    question: 'How is this different from just texting?',
    answer: 'Texts can be deleted and screenshots questioned. Here, messages can’t be deleted, each one is timestamped with a read receipt, and exports carry a SHA-256 integrity check.',
  },
  {
    question: 'What if the other parent won’t use it?',
    answer: 'You can start alone. Add your order, set up the schedule and keep your own records, then invite the other parent when you’re ready.',
  },
  {
    question: 'Is it private?',
    answer: 'Yes. Your data is encrypted in transit and at rest, and it is never sold. Professionals such as your attorney see your records only with consent.',
  },
  {
    question: 'Can I use it in court?',
    answer: 'You can export a court-ready file with a SHA-256 integrity check. What a court accepts is up to the court, so ask your attorney.',
  },
  {
    question: 'Does AI supervision replace a supervised-visit provider?',
    answer: 'No. If a court orders supervision, follow that order. AI-supervised calls are an option when a court or both parents require it: a private warning, then a pause, then the call ends, with a report.',
  },
  {
    question: 'What about emergencies?',
    answer: 'CommonGround isn’t for emergencies. If you or your children are in danger, call 911. In the US, the National Domestic Violence Hotline is 1-800-799-7233, open 24 hours a day.',
  },
  {
    question: 'How long are records kept?',
    answer: 'Records are kept while your account is open. If you cancel, you keep read-only access for 90 days so you can export everything.',
  },
];

export default function HighConflictPage() {
  return (
    <div className="bg-background">
      {/* FAQPage structured data — paired with the visible FAQ below */}
      <FaqJsonLd items={faqs} />
      {/* Hero Section */}
      <section className="relative py-20 lg:py-28 overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 right-[10%] w-64 h-64 rounded-full bg-cg-amber/5 blur-3xl" />
          <div className="absolute bottom-20 left-[5%] w-48 h-48 rounded-full bg-cg-sage/5 blur-3xl" />
        </div>

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid items-center gap-10 lg:gap-14 lg:grid-cols-2">
            <div className="text-center lg:text-left">
              <div className="inline-flex items-center gap-2 px-4 py-2 bg-cg-amber/10 rounded-full mb-6">
                <Shield className="w-4 h-4 text-cg-amber" />
                <span className="text-sm font-medium text-cg-amber">
                  When co-parenting doesn&apos;t feel safe
                </span>
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-[3.4rem] font-serif text-foreground mb-6 leading-[1.1]">
                When every message puts you on edge,{' '}
                <span className="text-cg-sage">you can step back.</span>
              </h1>
              <p className="text-lg text-muted-foreground mb-8 max-w-xl mx-auto lg:mx-0 leading-relaxed">
                Handoffs can happen without a word, using a one-tap GPS check-in. Every
                message is reviewed before it sends, threats are blocked, and nothing can
                be deleted.
              </p>
              <div className="flex flex-col sm:flex-row gap-4 justify-center lg:justify-start">
                <Link
                  href={PRIMARY_CTA.href}
                  className="inline-flex items-center justify-center gap-2 bg-cg-sage text-white font-medium px-8 py-4 rounded-full text-lg transition-all duration-300 hover:bg-cg-sage-light hover:shadow-xl hover:-translate-y-1"
                >
                  {PRIMARY_CTA.label}
                  <ArrowRight className="w-5 h-5" />
                </Link>
                <Link
                  href="#how-it-works"
                  className="inline-flex items-center justify-center gap-2 border-2 border-cg-sage text-cg-sage font-medium px-8 py-4 rounded-full text-lg transition-all hover:bg-cg-sage hover:text-white"
                >
                  See how it protects you
                </Link>
              </div>
              <div className="mt-6 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-sm text-muted-foreground">
                {RISK_REVERSAL.map((t) => (
                  <span key={t} className="flex items-center gap-1.5">
                    <Check className="w-4 h-4 text-cg-sage" />
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
              <Image
                src="/images/blog/blog_highconflict.jpg"
                alt="A calm parent holding their child close at home"
                width={1000}
                height={667}
                priority
                className="w-full h-auto rounded-3xl shadow-xl object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Problem — does this sound familiar */}
      <section className="py-16 bg-cg-amber-subtle border-y border-cg-amber/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 className="text-2xl font-serif text-foreground mb-2">
              Does any of this sound familiar?
            </h2>
            <p className="text-muted-foreground">
              You&apos;re not overreacting. Each of these has a quieter way through.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 max-w-5xl mx-auto">
            {signsYouCouldBenefit.map((sign, index) => (
              <div key={index} className="flex items-start gap-3 p-4 bg-background rounded-lg border border-border/50">
                <Heart className="w-5 h-5 text-cg-amber flex-shrink-0 mt-0.5" />
                <span className="text-sm text-foreground">{sign}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════
          STORY — the reader's own night, before and after
      ═══════════════════════════════════════════════════ */}
      <section className="relative overflow-hidden py-20 lg:py-28 bg-gradient-to-b from-background to-white">
        <div className="max-w-3xl mx-auto px-6">
          <div className="text-center mb-16">
            <p className="font-medium mb-3 tracking-wide uppercase text-sm" style={{ color: 'var(--cg-error)' }}>
              What it can look like
            </p>
            <h2
              className="text-3xl sm:text-4xl lg:text-[2.75rem] text-foreground leading-[1.15]"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              The message that doesn&apos;t ruin your week
            </h2>
          </div>
          <div className="relative">
            <div className="absolute left-[19px] top-3 bottom-3 w-px bg-gradient-to-b from-cg-error/40 via-cg-amber/40 to-cg-sage/50" />
            <div className="space-y-10">
              {story.map((beat, i) => {
                const dot =
                  beat.tone === 'before'
                    ? 'var(--cg-error)'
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
            You can&apos;t control what the other parent sends. You can control how
            much of it reaches you, and what&apos;s on the record.
          </p>
        </div>
      </section>

      {/* Relief — what does the work */}
      <section id="how-it-works" className="py-20 scroll-mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-serif text-foreground mb-4">
              Less contact, calmer messages, a record that holds
            </h2>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              Each tool takes one hard moment out of your week.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {protectionFeatures.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="bg-card rounded-xl p-6 border border-border/50 hover:border-cg-sage/30 transition-colors"
                >
                  <div className="w-12 h-12 bg-cg-sage-subtle rounded-xl flex items-center justify-center mb-4">
                    <Icon className="w-6 h-6 text-cg-sage" />
                  </div>
                  <h3 className="font-serif text-foreground mb-2">{feature.title}</h3>
                  <p className="text-sm text-muted-foreground">{feature.description}</p>
                </div>
              );
            })}
          </div>

          {/* Mid-page CTA */}
          <div className="mt-14 flex flex-col items-center gap-4 text-center">
            <Link
              href={PRIMARY_CTA.href}
              className="inline-flex items-center justify-center gap-2 bg-cg-sage text-white font-medium px-8 py-4 rounded-full text-lg transition-all duration-300 hover:bg-cg-sage-light hover:shadow-xl hover:-translate-y-1"
            >
              {PRIMARY_CTA.label}
              <ArrowRight className="w-5 h-5" />
            </Link>
            <p className="text-sm text-muted-foreground">{RISK_REVERSAL.join(' · ')}</p>
          </div>
        </div>
      </section>

      {/* Parallel parenting + how it works in 3 steps */}
      <section className="py-20 bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <div className="inline-flex items-center gap-2 px-4 py-2 bg-cg-sage-subtle rounded-full mb-6">
                <Shield className="w-4 h-4 text-cg-sage" />
                <span className="text-sm font-medium text-cg-sage">Parallel parenting</span>
              </div>
              <h2 className="text-3xl sm:text-4xl font-serif text-foreground mb-6">
                You don&apos;t have to talk to co-parent
              </h2>
              <p className="text-lg text-muted-foreground mb-8">
                Parallel parenting means each of you parents on your own time, with
                little direct contact. CommonGround gives that a structure.
              </p>
              <div className="space-y-4">
                {parallelParentingPoints.map((feature) => (
                  <div key={feature.title} className="flex items-start gap-3">
                    <div className="w-5 h-5 rounded-full bg-cg-sage-subtle flex items-center justify-center mt-0.5">
                      <Check className="w-3 h-3 text-cg-sage" />
                    </div>
                    <div>
                      <span className="font-medium text-foreground">{feature.title}</span>
                      <p className="text-sm text-muted-foreground">{feature.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-background rounded-2xl p-8 border border-border">
              <h3 className="font-serif text-foreground mb-6">How it works</h3>
              <ol className="space-y-5">
                {howItWorksSteps.map((step, i) => (
                  <li key={step.title} className="flex items-start gap-4">
                    <span className="flex-shrink-0 w-8 h-8 rounded-full bg-cg-sage-subtle text-cg-sage font-semibold flex items-center justify-center">
                      {i + 1}
                    </span>
                    <div>
                      <p className="font-medium text-foreground">{step.title}</p>
                      <p className="text-sm text-muted-foreground">{step.description}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </section>

      {/* Court export features */}
      <section className="py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-16">
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-cg-amber/10 rounded-full mb-6">
              <Gavel className="w-4 h-4 text-cg-amber" />
              <span className="text-sm font-medium text-cg-amber">Court-ready</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-serif text-foreground mb-4">
              When you need to show what happened
            </h2>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              The record builds as you go. When you need it, export it in one file.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 max-w-5xl mx-auto">
            {courtExportFeatures.map((feature) => (
              <div key={feature.title} className="p-6 bg-card rounded-xl border border-border/50">
                <h3 className="font-serif text-foreground mb-2">{feature.title}</h3>
                <p className="text-sm text-muted-foreground">{feature.description}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 text-center">
            <Link
              href="/pricing"
              className="inline-flex items-center gap-2 text-cg-sage font-medium hover:underline"
            >
              See which plans include court-ready exports
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* Trust — safety and privacy */}
      <section className="py-20 bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-serif text-foreground mb-4">
              Your information stays yours
            </h2>
            <p className="text-lg text-muted-foreground">
              What you share here is protected, and you decide who else sees it.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            {safetyPoints.map((point) => {
              const Icon = point.icon;
              return (
                <div
                  key={point.title}
                  className="bg-background rounded-xl p-6 border border-border/50"
                >
                  <div className="w-12 h-12 bg-cg-sage-subtle rounded-xl flex items-center justify-center mb-4">
                    <Icon className="w-6 h-6 text-cg-sage" />
                  </div>
                  <h3 className="font-serif text-foreground mb-2">{point.title}</h3>
                  <p className="text-sm text-muted-foreground">{point.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-serif text-foreground mb-4">
              Questions you might have
            </h2>
          </div>

          <div className="max-w-3xl mx-auto space-y-4">
            {faqs.map((faq, index) => (
              <details
                key={index}
                className="group bg-card rounded-xl border border-border/50 overflow-hidden"
              >
                <summary className="flex items-center justify-between p-6 cursor-pointer list-none">
                  <span className="font-medium text-foreground">{faq.question}</span>
                  <span className="text-muted-foreground group-open:rotate-180 transition-transform">
                    &#9660;
                  </span>
                </summary>
                <div className="px-6 pb-6 text-muted-foreground">
                  {faq.answer}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 bg-gradient-to-br from-cg-sage-subtle to-cg-slate-subtle">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <Heart className="w-12 h-12 text-cg-sage mx-auto mb-6" />
          <h2 className="text-3xl sm:text-4xl font-serif text-foreground mb-6">
            You can step back. <span className="text-cg-sage">The record stays.</span>
          </h2>
          <p className="text-lg text-muted-foreground mb-10 max-w-xl mx-auto">
            Join early access for zero-contact handoffs, calmer messages and a record
            no one can delete.
          </p>
          <Link
            href={PRIMARY_CTA.href}
            className="inline-flex items-center justify-center gap-2 bg-cg-sage text-white font-medium px-8 py-4 rounded-full text-lg transition-all duration-300 hover:bg-cg-sage-light hover:shadow-xl hover:-translate-y-1"
          >
            {PRIMARY_CTA.label}
            <ArrowRight className="w-5 h-5" />
          </Link>
          <p className="text-sm text-muted-foreground mt-4">
            {RISK_REVERSAL.join(' · ')}
          </p>
          <p className="mt-8 inline-flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Phone className="w-4 h-4 text-cg-sage flex-shrink-0" />
            In danger right now? Call 911. National Domestic Violence Hotline: 1-800-799-7233.
          </p>
        </div>
      </section>
    </div>
  );
}
