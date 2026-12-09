import Link from 'next/link';
import Image from 'next/image';
import { JsonLd } from '@/components/marketing/json-ld';
import { ProfessionalInterestForm } from '@/components/marketing/professional-interest-form';
import { SectionTracker } from '@/components/marketing/analytics-tracker';
import {
  TrustBar,
  CtaBand,
  TestimonialCard,
  FaqJsonLd,
} from '@/components/marketing';
import { BrandIcon, type BrandIconName } from '@/components/brand/brand-icon';
import {
  Users,
  Building2,
  FileText,
  Shield,
  Eye,
  ArrowRight,
  Check,
  BarChart3,
  DollarSign,
  ClipboardCheck,
  HelpCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

type IconCard = {
  brandIcon?: BrandIconName;
  icon?: LucideIcon;
} & Record<string, unknown>;

const whoItsFor: (IconCard & { role: string; description: string; benefit: string })[] = [
  {
    role: 'Family law attorneys',
    brandIcon: 'court',
    description: 'Stop rebuilding the timeline from screenshots before every hearing.',
    benefit: 'Clear, printable PDF exports',
  },
  {
    role: 'Mediators',
    icon: Building2,
    description: 'See how the week went before parents walk into the session.',
    benefit: 'Message history with ARIA flags',
  },
  {
    role: 'Guardians ad litem',
    icon: Shield,
    description: 'Check what actually happened, not what each parent remembers.',
    benefit: 'Compliance view for each case',
  },
  {
    role: 'Custody evaluators',
    icon: FileText,
    description: 'Compare the planned schedule with the overnights that happened.',
    benefit: 'Custody tracker: planned vs. actual',
  },
  {
    role: 'Parenting coordinators',
    icon: Users,
    description: 'Know whether handoffs and payments follow the agreement.',
    benefit: 'Handoff and expense records',
  },
];

const dataAccess: (IconCard & { title: string; description: string })[] = [
  {
    brandIcon: 'messages',
    title: 'Messages',
    description:
      'Every message between the parents, timestamped, with read receipts. Messages can\'t be deleted after sending.',
  },
  {
    brandIcon: 'exchange',
    title: 'Handoffs',
    description:
      'Check-in times for each handoff. GPS check-ins show location; check-ins without location are marked unverified.',
  },
  {
    icon: BarChart3,
    title: 'Schedule and compliance',
    description:
      'The agreed schedule next to what happened: on-time, late and missed handoffs, and planned vs. actual overnights.',
  },
  {
    brandIcon: 'clearfund',
    title: 'Expenses',
    description:
      'Shared expenses, who approved them, what was paid by card, and the receipts attached.',
  },
  {
    brandIcon: 'aria',
    title: 'ARIA flags',
    description:
      'When ARIA flagged a message before it was sent, and whether the sender rewrote it.',
  },
  {
    brandIcon: 'export',
    title: 'Record exports',
    description:
      'Neutral PDF reports with a SHA-256 integrity check, so anyone can confirm the file hasn\'t changed.',
  },
];

const steps = [
  {
    step: '01',
    title: 'A parent invites you',
    description:
      'Your client adds you to their case, or you request access through the professional portal and the parent approves.',
  },
  {
    step: '02',
    title: 'Review the record',
    description:
      'Messages, handoffs, schedule and expenses, in one timeline, as they were logged.',
  },
  {
    step: '03',
    title: 'Export for court or mediation',
    description:
      'Generate a PDF with a SHA-256 integrity check, ready to file or share.',
  },
];

const objections = [
  {
    question: 'Will these records hold up in court?',
    answer:
      'Every message and handoff is timestamped, and messages can\'t be deleted. Exports carry a SHA-256 integrity check so anyone can confirm the file is unchanged. Whether a record is admitted is up to the court.',
    icon: Shield,
  },
  {
    question: "My clients won't adopt another app.",
    answer:
      'Families can join for free with just an email, no card. One parent can start alone and invite the other parent later.',
    icon: Users,
  },
  {
    question: 'My clients already use another co-parenting app.',
    answer:
      'CommonGround adds things families ask for: ARIA coaching before a message sends, one-tap GPS check-in at handoffs, and KidSpace video calls for the children.',
    icon: HelpCircle,
  },
  {
    question: 'Who decides what I can see?',
    answer:
      'The parent does. You see a case only after a parent invites you or approves your request.',
    icon: Eye,
  },
  {
    question: 'How much does it cost for professionals?',
    answer:
      'Professional access is free — reviewing cases clients invite you to costs nothing, and your clients choose and pay for their own plans. Optional practice plans (from $49/mo) add AI-assisted intake, court-order OCR, included compliance reports, and featured directory placement.',
    icon: DollarSign,
  },
];

const story = [
  { time: 'At intake', tone: 'before', text: 'Your client hands you a folder of screenshots and a calendar that doesn\'t match the other parent\'s.' },
  { time: 'Before every hearing', tone: 'before', text: 'Hours go into rebuilding a timeline that both sides dispute — before you can work on the case itself.' },
  { time: 'With CommonGround', tone: 'turn', text: 'The family\'s messages, handoffs and payments are already logged, with timestamps, in one place.' },
  { time: 'When you need it', tone: 'after', text: 'One export gives you a neutral PDF with a SHA-256 integrity check.' },
  { time: 'The result', tone: 'after', kicker: true, text: 'You spend your hours on the case, not on reconstructing it.' },
];

// Real, attributed professional testimonials only. The testimonials section
// renders exclusively from this list — when it is empty, an honest pilot band
// is shown instead. Never ship placeholder or invented attribution.
const professionalTestimonials: {
  quote: string;
  name: string;
  role: string;
  rating: number;
}[] = [];

export default function ProfessionalsPage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-background via-white to-[#F5F9F9]">
      <SectionTracker page="professionals" />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'ProfessionalService',
          name: 'CommonGround Professional Portal',
          description:
            'Timestamped co-parenting records for family law professionals: messages, handoffs, schedule compliance, expenses, and record exports with a SHA-256 integrity check.',
          serviceType: 'Family Law Technology',
        }}
      />

      {/* Hero */}
      <section className="pt-24 pb-16 sm:pt-32 sm:pb-24" data-section="hero">
        <div className="max-w-5xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <div className="inline-flex items-center gap-2 px-4 py-2 bg-foreground/10 rounded-full mb-6">
                <Eye className="w-4 h-4 text-foreground" />
                <span className="text-sm font-medium text-foreground">For attorneys, mediators and GALs</span>
              </div>
              <h1
                className="text-4xl sm:text-5xl lg:text-6xl text-foreground mb-6 leading-[1.1]"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Stop rebuilding he-said-she-said{' '}
                <span className="text-cg-sage">from screenshots</span>
              </h1>
              <p className="text-lg sm:text-xl text-gray-600 mb-6 leading-relaxed">
                When your client&apos;s family uses CommonGround, you see every message, handoff and
                payment as it was logged. Export it as a clear, printable PDF with a SHA-256 integrity check.
              </p>
              <p className="text-base text-[var(--portal-primary)] font-medium mb-8">
                Free for professionals. Your clients pay for their own plans.
              </p>
              <div className="flex flex-col sm:flex-row flex-wrap gap-4">
                <a
                  href="#demo"
                  className="inline-flex items-center justify-center whitespace-nowrap px-8 py-4 bg-foreground text-white font-semibold rounded-full hover:bg-cg-slate transition-all shadow-lg hover:shadow-xl hover:-translate-y-0.5 group surface-dark"
                >
                  Request a demo
                  <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" aria-hidden="true" />
                </a>
                <Link
                  href="/features"
                  className="inline-flex items-center justify-center whitespace-nowrap px-7 py-4 bg-white text-foreground font-semibold rounded-full border-2 border-foreground/20 hover:border-foreground/40 hover:bg-foreground/5 transition-all"
                >
                  See what your clients get
                </Link>
              </div>
              <p className="mt-5 text-sm text-gray-500">
                Free for professionals &middot; No install &middot; Parents grant access
              </p>
            </div>

            <div>
              <Image
                src="/images/marketing/pro1.jpg"
                alt="A family law attorney reviewing a case at her desk"
                width={640}
                height={480}
                className="rounded-2xl object-cover w-full"
              />
            </div>
          </div>
        </div>
      </section>

      {/* TrustBar — concrete mechanisms under the hero */}
      <section className="bg-white border-y border-gray-100" data-section="trust-bar">
        <div className="max-w-5xl mx-auto px-6">
          <TrustBar
            variant="stats"
            items={[
              { value: 'Free', label: 'for professionals' },
              { value: 'SHA-256', label: 'integrity-checked exports' },
              { value: 'No install', label: 'works in your browser' },
              { value: 'Consent', label: 'parents grant access' },
            ]}
          />
        </div>
      </section>

      {/* Problem → relief */}
      <section className="relative overflow-hidden py-20 lg:py-28 bg-gradient-to-b from-background to-white" data-section="problem">
        <div className="max-w-3xl mx-auto px-6">
          <div className="text-center mb-16">
            <p className="font-medium mb-3 tracking-wide uppercase text-sm" style={{ color: 'var(--cg-slate)' }}>
              Sound familiar?
            </p>
            <h2
              className="text-3xl sm:text-4xl lg:text-[2.75rem] text-foreground leading-[1.15]"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Two parents, two versions, and you&apos;re billing to sort it out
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
            CommonGround doesn&apos;t replace your judgment. It gives you the record to apply it to.
          </p>
        </div>
      </section>

      {/* Who It's For */}
      <section className="py-16 sm:py-24 bg-white" data-section="who-its-for">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-12">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Less time on the facts, <span className="text-cg-sage">more on the case</span>
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              Whether you represent a parent, evaluate a family or mediate, you start from the same record.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {whoItsFor.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.role}
                  className="flex flex-col bg-gradient-to-br from-[#F5F9F9] to-white rounded-2xl p-6 border-2 border-foreground/8 hover:border-cg-sage/30 transition-all hover:shadow-md"
                >
                  <div className="flex items-start gap-4 mb-3">
                    <div className="w-12 h-12 rounded-xl bg-cg-sage/10 flex items-center justify-center flex-shrink-0">
                      {item.brandIcon ? (
                        <BrandIcon name={item.brandIcon} size={24} />
                      ) : Icon ? (
                        <Icon className="w-6 h-6 text-cg-sage" />
                      ) : null}
                    </div>
                    <div>
                      <h3 className="font-semibold text-foreground mb-1">{item.role}</h3>
                      <p className="text-sm text-gray-600">{item.description}</p>
                    </div>
                  </div>
                  <div className="mt-auto pt-3 border-t border-gray-100">
                    <p className="text-xs font-medium text-[var(--portal-primary)]">
                      <Check className="w-3 h-3 inline mr-1" />
                      {item.benefit}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Data Access */}
      <section className="py-16 sm:py-24 bg-white" data-section="data-access">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-cg-sage/10 rounded-full mb-6">
              <ClipboardCheck className="w-4 h-4 text-cg-sage" />
              <span className="text-sm font-medium text-cg-sage">What you&apos;ll see</span>
            </div>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              What happened, <span className="text-cg-sage">as it was logged</span>
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              When a parent invites you, you get read access to their case records. Nothing is
              summarised away or rewritten.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
            {dataAccess.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="bg-white rounded-2xl p-6 border-2 border-gray-100 hover:border-cg-sage/30 hover:shadow-lg transition-all group"
                >
                  <div className="h-12 w-12 rounded-xl bg-foreground/8 flex items-center justify-center mb-4 group-hover:bg-cg-sage/10 transition-colors">
                    {item.brandIcon ? (
                      <BrandIcon name={item.brandIcon} size={24} />
                    ) : Icon ? (
                      <Icon className="h-6 w-6 text-foreground group-hover:text-cg-sage transition-colors" />
                    ) : null}
                  </div>
                  <h3
                    className="text-lg font-semibold text-foreground mb-2"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    {item.title}
                  </h3>
                  <p className="text-sm text-gray-600 leading-relaxed">{item.description}</p>
                </div>
              );
            })}
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <Image
              src="/images/marketing/pro2.jpg"
              alt="A mediator facilitating a calm conversation between co-parents"
              width={640}
              height={400}
              className="rounded-2xl object-cover w-full"
            />
            <Image
              src="/images/marketing/pro3.jpg"
              alt="A family law attorney reviewing case documents"
              width={640}
              height={400}
              className="rounded-2xl object-cover w-full"
            />
          </div>
        </div>
      </section>

      {/* Mid-page CTA */}
      <section data-section="book-demo">
        <CtaBand
          headline="See a real case view in 15 minutes"
          subheadline="We'll walk you through what a case looks like before you recommend CommonGround to a client."
          primaryCta={{ label: 'Request a demo', href: '#demo' }}
          background="gold"
        />
      </section>

      {/* How It Works */}
      <section className="py-16 sm:py-24 bg-background" data-section="how-it-works">
        <div className="max-w-4xl mx-auto px-6">
          <div className="text-center mb-16">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              How it <span className="text-cg-sage">works</span>
            </h2>
            <p className="text-lg text-gray-600 max-w-xl mx-auto">
              No software to install. You see a case only when a parent says so.
            </p>
          </div>

          <div className="space-y-8">
            {steps.map((item) => (
              <div key={item.step} className="flex gap-6 items-start">
                <div className="flex-shrink-0 w-14 h-14 rounded-2xl bg-foreground flex items-center justify-center surface-dark">
                  <span className="text-lg font-bold text-white">{item.step}</span>
                </div>
                <div className="flex-1 pt-1">
                  <h3
                    className="text-xl font-semibold text-foreground mb-2"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    {item.title}
                  </h3>
                  <p className="text-gray-600">{item.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Security & Trust */}
      <section className="py-16 sm:py-24 bg-white" data-section="security">
        <div className="max-w-6xl mx-auto px-6">
          <div className="bg-gradient-to-br from-foreground to-cg-slate rounded-3xl p-8 sm:p-12 text-white surface-dark">
            <div className="grid lg:grid-cols-2 gap-10 items-center">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-white/15 rounded-full mb-6">
                  <Shield className="w-4 h-4" />
                  <span className="text-sm font-medium">Security and integrity</span>
                </div>
                <h2
                  className="text-3xl sm:text-4xl mb-4"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  A record you can stand behind
                </h2>
                <p className="text-lg text-white/80">
                  Messages can&apos;t be deleted, every event is timestamped, and each export carries a
                  SHA-256 integrity check.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {[
                  'Encrypted in transit and at rest',
                  'SHA-256 integrity check on exports',
                  'Messages can\'t be deleted',
                  'Role-based access',
                  'Access only with parent consent',
                  'Data never sold',
                ].map((feature) => (
                  <div
                    key={feature}
                    className="bg-white/10 rounded-xl p-4 border border-white/10"
                  >
                    <Check className="w-5 h-5 text-cg-sage mb-2" />
                    <div className="text-sm font-medium text-white/90">{feature}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Professional Testimonials — real quotes only; honest pilot band until then */}
      {professionalTestimonials.length > 0 ? (
        <section className="py-16 sm:py-24 bg-white" data-section="testimonials">
          <div className="max-w-6xl mx-auto px-6">
            <div className="text-center mb-10">
              <h2
                className="text-3xl sm:text-4xl text-foreground mb-4"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                What professionals <span className="text-cg-sage">are saying</span>
              </h2>
            </div>
            <div className="grid md:grid-cols-3 gap-6">
              {professionalTestimonials.map((t) => (
                <TestimonialCard
                  key={t.name}
                  variant="featured"
                  quote={t.quote}
                  name={t.name}
                  role={t.role}
                  rating={t.rating}
                />
              ))}
            </div>
          </div>
        </section>
      ) : (
        <section className="py-16 sm:py-24 bg-white" data-section="testimonials">
          <div className="max-w-4xl mx-auto px-6 text-center">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Help shape the tool <span className="text-cg-sage">your practice will use</span>
            </h2>
            <p className="text-base sm:text-lg text-gray-600 max-w-2xl mx-auto">
              CommonGround is in pilot with family law professionals. We&apos;ll publish reviews once
              our first cohort has taken real cases through it — not before.
            </p>
          </div>
        </section>
      )}

      {/* Professional Interest Form — Demo CTA */}
      <section className="py-16 sm:py-24 bg-gradient-to-b from-background to-white" id="demo" data-section="demo-form">
        <div className="max-w-4xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-10 items-start">
            <div>
              <h2
                className="text-3xl sm:text-4xl text-foreground mb-4"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                See your next case <span className="text-cg-sage">the clean way</span>
              </h2>
              <p className="text-lg text-gray-600 mb-6">
                Tell us about your practice. We&apos;ll show you a case view and answer your questions.
              </p>
              <ul className="space-y-3 mb-8">
                {[
                  'Free for professionals',
                  'Your clients choose and pay for their own plans',
                  'No software to install',
                  'You see a case only with a parent’s consent',
                ].map((item) => (
                  <li key={item} className="flex items-center gap-3 text-gray-700">
                    <div className="w-5 h-5 rounded-full bg-cg-sage flex items-center justify-center flex-shrink-0">
                      <Check className="w-3 h-3 text-white" />
                    </div>
                    {item}
                  </li>
                ))}
              </ul>
              <Link
                href="/early-access"
                className="inline-flex items-center gap-2 text-cg-sage font-medium hover:underline"
              >
                Or send a client to early access
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
            <ProfessionalInterestForm source="professionals_page" />
          </div>
        </div>
      </section>

      {/* FAQ — Questions Professionals Ask */}
      <section className="py-16 sm:py-24 bg-background" data-section="faq">
        <FaqJsonLd
          items={objections.map((o) => ({ question: o.question, answer: o.answer }))}
        />
        <div className="max-w-4xl mx-auto px-6">
          <div className="text-center mb-12">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Questions professionals <span className="text-cg-sage">ask</span>
            </h2>
          </div>

          <div className="space-y-4">
            {objections.map((obj) => {
              const Icon = obj.icon;
              return (
                <div
                  key={obj.question}
                  className="bg-white rounded-2xl p-6 border border-gray-100"
                >
                  <div className="flex items-start gap-4">
                    <div className="w-10 h-10 rounded-xl bg-foreground/8 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Icon className="w-5 h-5 text-foreground" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-foreground mb-2">{obj.question}</h3>
                      <p className="text-gray-600 leading-relaxed">{obj.answer}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Final CTA */}
          <div className="text-center mt-12">
            <a
              href="#demo"
              className="inline-flex items-center justify-center px-8 py-4 bg-foreground text-white font-semibold rounded-full hover:bg-cg-slate transition-all shadow-lg hover:shadow-xl hover:-translate-y-0.5 group surface-dark"
            >
              Request a demo
              <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" />
            </a>
            <p className="mt-4 text-sm text-gray-500">
              Free for professionals &middot; No install &middot; Parents grant access
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
