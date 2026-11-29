'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  Shield,
  DollarSign,
  Calendar,
  MessageSquare,
  Heart,
  FileCheck,
  ArrowRight,
  Check,
  Sparkles,
  Video,
  MapPin,
} from 'lucide-react';
import {
  FeatureGrid,
  ComparisonTable,
  FaqJsonLd,
} from '@/components/marketing';

/* Shared CTA copy — pre-launch: the parent funnel is the early-access list */
const PRIMARY_CTA = { label: 'Get early access', href: '/early-access' };
const RISK_REVERSAL = ['Free to join', 'No card', '30% off paid plans for 3 years'];

/* ── Features: 6 items rendered via FeatureGrid (columns=3) ─────── */
const PARENT_FEATURES = [
  {
    icon: MessageSquare,
    title: 'Messages that stay calm',
    description:
      'ARIA reviews each message before it sends, suggests calmer wording and blocks threats. You decide what to send.',
  },
  {
    icon: MapPin,
    title: 'Handoffs without a conversation',
    description:
      'Check in with one tap at the handoff spot. GPS check-in logs the time and place, so no talking is needed.',
  },
  {
    icon: Video,
    title: 'Time with your kids between visits',
    description:
      'In KidSpace, your kids call you from a tablet you set up, play games with you and read approved books.',
  },
  {
    icon: FileCheck,
    title: 'A record you can hand over',
    description:
      'Export messages, schedules and expenses as a court-ready file with a SHA-256 integrity check.',
  },
  {
    icon: Calendar,
    title: 'A schedule that follows your order',
    description:
      'Import your court order or build an agreement. Handoffs, holidays and reminders 24 hours and 2 hours ahead follow.',
  },
  {
    icon: DollarSign,
    title: 'Fair splits, no chasing',
    description:
      'ClearFund splits costs by your agreement. The other parent approves new expenses before payment, and receipts are kept.',
  },
];

/* ── Before / after comparison (string cells, not booleans) ─────── */
const BEFORE_AFTER_ROWS = [
  {
    feature: 'Messages',
    ours: 'Reviewed by ARIA before they send',
    theirs: 'Heated texts you regret by morning',
  },
  {
    feature: 'Handoffs',
    ours: 'One-tap GPS check-in, no conversation',
    theirs: 'Parking-lot arguments, missed pickups',
  },
  {
    feature: 'Shared costs',
    ours: 'Split by your agreement, receipts kept',
    theirs: 'Screenshots, payment-app notes, disputes',
  },
  {
    feature: 'Getting ready for court',
    ours: 'One export with a SHA-256 integrity check',
    theirs: 'Weeks rebuilding what happened',
  },
  {
    feature: 'Your kids',
    ours: 'Calls and games with each parent in KidSpace',
    theirs: 'Caught in the middle',
  },
];

/* ── Parents FAQ items (shared by visual + JSON-LD) ─────────────── */
const PARENTS_FAQ_ITEMS = [
  {
    question: 'What if the other parent won’t join?',
    answer:
      'You can start on your own. Set up your schedule, log expenses and keep your records, then invite the other parent when you’re ready.',
  },
  {
    question: 'Is it private?',
    answer:
      'Yes. Your data is encrypted in transit and at rest, and it is never sold. An attorney or mediator sees your records only with consent.',
  },
  {
    question: 'Can I use it in court?',
    answer:
      'You can export messages, schedules, handoffs and expenses as a court-ready file with a SHA-256 integrity check. What a court accepts is up to the court, so ask your attorney.',
  },
  {
    question: 'How does ARIA help?',
    answer:
      'Before a message sends, ARIA checks the tone and suggests calmer wording. You can use it, change it or send your own words. Messages with threats can’t be sent.',
  },
  {
    question: 'Does it work if things are high-conflict?',
    answer:
      'Yes. Handoffs can happen with a one-tap GPS check-in instead of a conversation, messages can’t be deleted, and threats are blocked before they send.',
  },
];

const story = [
  { time: 'Sunday, 4 PM', tone: 'before', text: 'The handoff is in an hour, and your shoulders are already up around your ears.' },
  { time: 'Every handoff so far', tone: 'before', text: 'It starts the same way: a comment, a look, a “we need to talk” the kids hear from the back seat.' },
  { time: 'The week it shifts', tone: 'turn', text: 'You set the schedule once and turn on GPS check-in for handoffs. ARIA reviews your messages before they send.' },
  { time: 'Now', tone: 'after', text: 'The handoff is a tap on your phone. Plans live in writing, calm and on the record.' },
  { time: 'One evening', tone: 'after', kicker: true, text: 'Your kids stop bracing at the curb. So do you.' },
];

function RiskReversal({ className = '' }: { className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-gray-600 ${className}`}>
      {RISK_REVERSAL.map((t) => (
        <span key={t} className="flex items-center gap-1.5">
          <Check className="w-4 h-4 text-cg-sage" />
          {t}
        </span>
      ))}
    </div>
  );
}

export function ParentsContent() {
  return (
    <div className="min-h-screen bg-background">
      <FaqJsonLd items={PARENTS_FAQ_ITEMS} />

      {/* Hero Section */}
      <section className="relative overflow-hidden">
        {/* Organic background shape */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div
            className="absolute -top-[40%] -right-[20%] w-[800px] h-[800px] rounded-full opacity-[0.03]"
            style={{
              background: 'radial-gradient(circle, var(--cg-sage) 0%, transparent 70%)',
            }}
          />
        </div>

        <div className="relative max-w-7xl mx-auto px-6 sm:px-8 lg:px-12 pt-20 pb-24 lg:pt-32 lg:pb-32">
          <div className="grid items-center gap-10 lg:gap-14 lg:grid-cols-2">
            {/* Left: Hero content */}
            <div className="space-y-8 text-center lg:text-left">
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-cg-sage/5 border border-cg-sage/10">
                <Sparkles className="w-4 h-4 text-cg-sage" />
                <span className="text-sm font-medium text-cg-sage">For separated and divorced parents</span>
              </div>

              <h1 className="font-serif text-foreground text-3xl sm:text-4xl md:text-5xl lg:text-6xl leading-tight tracking-tight">
                Every text turns into an argument.{' '}
                <span className="text-cg-sage">It doesn&apos;t have to.</span>
              </h1>

              <p className="text-lg sm:text-xl text-[#4b5563] leading-relaxed max-w-xl mx-auto lg:mx-0">
                Keep messages calm, handoffs predictable and shared costs fair. You get a
                clear record of all of it, in case you ever need one.
              </p>

              <div className="flex flex-col sm:flex-row gap-4 pt-4 justify-center lg:justify-start">
                <Link
                  href={PRIMARY_CTA.href}
                  className="group inline-flex items-center justify-center gap-2 px-8 py-4 bg-cg-sage text-white text-lg font-semibold rounded-xl hover:bg-[#2E9577] transition-all hover:scale-105 shadow-lg hover:shadow-xl"
                >
                  {PRIMARY_CTA.label}
                  <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                </Link>
                <Link
                  href="/pricing"
                  className="inline-flex items-center justify-center gap-2 px-8 py-4 bg-white text-cg-sage text-lg font-semibold rounded-xl border-2 border-cg-sage/20 hover:border-cg-sage transition-all"
                >
                  See plans and pricing
                </Link>
              </div>

              <RiskReversal className="justify-center lg:justify-start" />
            </div>

            {/* Right: Hero image */}
            <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
              <Image
                src="/images/marketing/cg_parents_coparents.jpg"
                alt="Two co-parents standing together calmly with their child at a youth soccer field"
                width={1200}
                height={800}
                priority
                className="w-full h-auto rounded-3xl shadow-xl object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Problem → Relief Section */}
      <section className="py-20 lg:py-32 bg-white">
        <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-serif text-foreground mb-4 leading-tight tracking-tight">
              You shouldn&apos;t have to dread{' '}
              <span className="text-cg-sage">every message</span>
            </h2>
            <p className="text-lg sm:text-xl text-[#6b7280] max-w-2xl mx-auto">
              Each of these has a fix that doesn&apos;t need another argument.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-8 lg:gap-12">
            {[
              {
                icon: MessageSquare,
                problem: '“Every message feels like a trap.”',
                solution: 'ARIA suggests calmer wording before you send, so your words land the way you meant them.',
                color: 'var(--cg-amber)',
              },
              {
                icon: DollarSign,
                problem: '“I paid for soccer again, and I’m still waiting.”',
                solution: 'ClearFund splits costs by your agreement and keeps every receipt. No chasing.',
                color: 'var(--cg-sage)',
              },
              {
                icon: FileCheck,
                problem: '“If this goes to court, I have nothing organized.”',
                solution: 'Every message, handoff and payment is timestamped and can’t be deleted.',
                color: 'var(--cg-slate)',
              },
            ].map((item, i) => (
              <div key={i} className="space-y-6">
                {/* Icon */}
                <div
                  className="inline-flex items-center justify-center w-16 h-16 rounded-2xl"
                  style={{ backgroundColor: `${item.color}15` }}
                >
                  <item.icon className="w-8 h-8" style={{ color: item.color }} />
                </div>

                {/* Problem */}
                <div className="space-y-2">
                  <div className="text-sm font-semibold text-[#6b7280] uppercase tracking-wide">
                    The problem
                  </div>
                  <div className="text-xl font-serif text-foreground italic">
                    {item.problem}
                  </div>
                </div>

                {/* Arrow */}
                <div className="flex items-center">
                  <div className="flex-1 h-px bg-gradient-to-r from-[#e5e7eb] to-transparent" />
                  <ArrowRight className="w-5 h-5 text-cg-sage mx-2" />
                  <div className="flex-1 h-px bg-gradient-to-l from-[#e5e7eb] to-transparent" />
                </div>

                {/* Relief */}
                <div className="space-y-2">
                  <div className="text-sm font-semibold uppercase tracking-wide" style={{ color: item.color }}>
                    What changes
                  </div>
                  <div className="text-lg text-[#374151] font-medium leading-snug">
                    {item.solution}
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
            <p className="font-medium mb-3 tracking-wide uppercase text-sm" style={{ color: 'var(--cg-sage)' }}>
              What it can look like
            </p>
            <h2
              className="text-3xl sm:text-4xl lg:text-[2.75rem] text-foreground leading-[1.15]"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              The handoff that finally goes quiet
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
            Your situation doesn&apos;t have to change for your week to get calmer.
            Here&apos;s what does the work.
          </p>
        </div>
      </section>

      {/* How it works — FeatureGrid columns=3 */}
      <section className="bg-background">
        <FeatureGrid
          columns={3}
          heading="Set it up once. Then get on with your week."
          subheading="Each tool takes one job off your plate."
          features={PARENT_FEATURES}
        />
      </section>

      {/* Before vs after — descriptive comparison */}
      <section className="py-20 lg:py-28 bg-white">
        <div className="max-w-5xl mx-auto px-6 sm:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-serif text-foreground mb-4 leading-tight tracking-tight">
              Your week, <span className="text-cg-sage">before and after</span>
            </h2>
            <p className="text-lg text-[#6b7280] max-w-2xl mx-auto">
              Same family, same schedule. Less friction around it.
            </p>
          </div>
          <ComparisonTable
            ourProduct="With CommonGround"
            competitor="Without it"
            rows={BEFORE_AFTER_ROWS}
          />

          {/* Mid-page CTA */}
          <div className="mt-14 flex flex-col items-center gap-4 text-center">
            <Link
              href={PRIMARY_CTA.href}
              className="group inline-flex items-center justify-center gap-2 px-8 py-4 bg-cg-sage text-white text-lg font-semibold rounded-xl hover:bg-[#2E9577] transition-all hover:scale-105 shadow-lg hover:shadow-xl"
            >
              {PRIMARY_CTA.label}
              <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
            </Link>
            <RiskReversal className="justify-center" />
          </div>
        </div>
      </section>

      {/* Proof — 4Ever Forward grant family */}
      <section className="py-20 lg:py-32 bg-background">
        <div className="max-w-4xl mx-auto px-6 sm:px-8">
          <div className="bg-white rounded-3xl p-8 sm:p-12 border border-gray-100">
            <blockquote className="text-xl sm:text-2xl font-serif text-foreground mb-6 leading-relaxed">
              CommonGround gave us structure when everything felt chaotic. The automated
              schedule means neither of us can &ldquo;forget&rdquo; anymore — and our
              daughter stopped getting caught in the middle.
            </blockquote>
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-cg-sage/10 flex items-center justify-center">
                <Heart className="w-6 h-6 text-cg-sage" />
              </div>
              <div>
                <div className="font-semibold text-foreground">The Rivera Family</div>
                <div className="text-sm text-[#6b7280]">4Ever Forward Foundation Grant Program</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ — Parents (objections) */}
      <section className="py-16 lg:py-24 bg-white">
        <div className="max-w-3xl mx-auto px-6 sm:px-8">
          <h2 className="text-3xl sm:text-4xl font-serif text-foreground mb-10 text-center leading-tight tracking-tight">
            Questions parents ask
          </h2>
          <div className="space-y-4">
            {PARENTS_FAQ_ITEMS.map((faq) => (
              <details key={faq.question} className="group bg-white rounded-xl p-6 border border-[#e5e7eb]">
                <summary className="cursor-pointer list-none flex items-center justify-between font-medium text-foreground">
                  {faq.question}
                  <span className="text-[#6b7280] group-open:rotate-180 transition-transform">▼</span>
                </summary>
                <p className="mt-4 text-[#4b5563] leading-relaxed">{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Cross-link to For Moms / For Dads */}
      <section className="py-16 bg-background">
        <div className="max-w-5xl mx-auto px-6 sm:px-8">
          <div className="grid md:grid-cols-2 gap-6">
            <Link
              href="/for-moms"
              className="group rounded-2xl border-2 border-[#e5e7eb] p-6 sm:p-8 bg-gradient-to-br from-background to-white hover:border-cg-sage/40 transition-all hover:shadow-md"
            >
              <div className="flex items-center gap-3 mb-3">
                <Shield className="h-6 w-6 text-cg-sage" />
                <h3 className="font-serif text-xl sm:text-2xl text-foreground">For moms</h3>
              </div>
              <p className="text-[#4b5563] mb-3 leading-relaxed">
                Tired of being the one who remembers every pickup, payment and form?
                See how to hand some of it off.
              </p>
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-cg-sage group-hover:underline">
                Read the guide for moms
                <ArrowRight className="h-4 w-4" />
              </span>
            </Link>
            <Link
              href="/for-dads"
              className="group rounded-2xl border-2 border-[#e5e7eb] p-6 sm:p-8 bg-gradient-to-br from-cg-amber-subtle to-white hover:border-cg-amber/40 transition-all hover:shadow-md"
            >
              <div className="flex items-center gap-3 mb-3">
                <Shield className="h-6 w-6 text-cg-amber" />
                <h3 className="font-serif text-xl sm:text-2xl text-foreground">For dads</h3>
              </div>
              <p className="text-[#4b5563] mb-3 leading-relaxed">
                Want your parenting time on the record and your messages kept calm?
                See how to stay close to your kids.
              </p>
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-cg-amber group-hover:underline">
                Read the guide for dads
                <ArrowRight className="h-4 w-4" />
              </span>
            </Link>
          </div>
        </div>
      </section>

      {/* Final CTA Section */}
      <section className="py-20 lg:py-32 bg-white">
        <div className="max-w-4xl mx-auto px-6 sm:px-8 text-center">
          <h2 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-serif text-foreground mb-6 leading-tight tracking-tight">
            Make the next handoff{' '}
            <span className="text-cg-sage">a quiet one</span>
          </h2>
          <p className="text-lg sm:text-xl text-[#6b7280] mb-10 max-w-2xl mx-auto">
            Join early access for calmer messages, predictable handoffs and a record you can rely on.
          </p>

          <Link
            href={PRIMARY_CTA.href}
            className="group inline-flex items-center justify-center gap-3 px-12 py-5 bg-cg-sage text-white text-xl font-semibold rounded-2xl hover:bg-[#2E9577] transition-all hover:scale-105 shadow-2xl hover:shadow-3xl"
          >
            {PRIMARY_CTA.label}
            <ArrowRight className="w-6 h-6 group-hover:translate-x-1 transition-transform" />
          </Link>

          <RiskReversal className="justify-center mt-6" />

          <p className="mt-4 text-sm text-[#6b7280]">
            Questions? <Link href="/help/contact" className="text-cg-sage hover:underline">Contact us</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
