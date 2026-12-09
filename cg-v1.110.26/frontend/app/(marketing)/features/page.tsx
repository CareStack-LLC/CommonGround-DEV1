import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { JsonLd } from '@/components/marketing/json-ld';
import {
  SectionHeading,
  FaqJsonLd,
} from '@/components/marketing';
import { BrandIcon, type BrandIconName } from '@/components/brand/brand-icon';
import {
  Clock,
  FileCheck,
  Shield,
  Bell,
  CheckCircle,
  ChevronDown,
  ArrowRight,
  Sparkles,
  BookOpen,
  Lock,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { EARLY_ACCESS } from '@/lib/early-access';

export const metadata: Metadata = {
  title: 'Fewer fights over texts, pickups and money | CommonGround',
  description:
    'Calmer messages with ARIA, a schedule built from your court order, shared expenses the other parent approves, and organized records you can export. Free to join.',
  alternates: { canonical: '/features' },
  openGraph: {
    type: 'website',
    title: 'Fewer fights over texts, pickups and money',
    description:
      'Calmer messages, a schedule built from your court order, shared expenses the other parent approves, and organized records you can export.',
    url: 'https://www.find-commonground.com/features',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Fewer fights over texts, pickups and money',
    description:
      'Calmer messages, one shared schedule, fair expense splits and organized records you can export.',
  },
};

/* ── Category feature sets ─────────────────────────────────────── */

type FeatureItem = { title: string; description: string; accent?: string } & (
  | { brandIcon: BrandIconName; icon?: never }
  | { icon: LucideIcon; brandIcon?: never }
);

const MESSAGE_FEATURES: FeatureItem[] = [
  {
    brandIcon: 'aria',
    title: 'A second look before you send',
    description:
      'ARIA flags wording that could start a fight and suggests a calmer version. You choose what sends. Threats are blocked.',
  },
  {
    icon: Lock,
    title: 'No more "I never said that"',
    description:
      'Messages can’t be deleted. Each one is timestamped, with read receipts, so you both see the same record.',
  },
];

const SCHEDULE_FEATURES: FeatureItem[] = [
  {
    brandIcon: 'agreement',
    title: 'Set it up once',
    description:
      'Upload your court order as a PDF or photo, or build an agreement step by step with ARIA’s help.',
  },
  {
    brandIcon: 'schedule',
    title: 'The calendar follows your agreement',
    description:
      'Handoffs, holidays and swaps fill in from it. View it in Google or Apple Calendar with a private feed.',
  },
  {
    icon: Bell,
    title: 'Reminders before every handoff',
    description:
      'You both get a reminder 24 hours and 2 hours before each handoff, in your own time zone.',
  },
  {
    icon: Clock,
    title: 'Overnights, counted for you',
    description:
      'The custody tracker shows planned versus actual overnights, so nobody has to keep score by hand.',
  },
];

const MONEY_FEATURES: FeatureItem[] = [
  {
    brandIcon: 'clearfund',
    title: 'Split by what you agreed',
    description:
      'Add an expense and a receipt. ClearFund splits it by your agreement, and the other parent approves it before anyone pays.',
    accent: 'gold',
  },
  {
    icon: FileCheck,
    title: 'Paid, with proof',
    description:
      'Pay by card through Stripe. Every expense, approval and payment is timestamped and kept with its receipt.',
    accent: 'gold',
  },
];

const RECORD_FEATURES: FeatureItem[] = [
  {
    brandIcon: 'checkin',
    title: 'One-tap GPS check-in',
    description:
      'Check in at the handoff location with one tap, or scan a QR code. A check-in without location is marked unverified.',
    accent: 'gold',
  },
  {
    brandIcon: 'export',
    title: 'Record exports',
    description:
      'Export messages, handoffs and payments as a PDF with a SHA-256 integrity check, so any later change shows.',
  },
  {
    brandIcon: 'professional',
    title: 'Bring in your attorney or mediator',
    description:
      'Give a professional access to your case, with consent, so they see the record instead of screenshots.',
  },
];

const CHILD_FEATURES: FeatureItem[] = [
  {
    brandIcon: 'kidspace',
    title: 'Calls with you, on their own',
    description:
      'Your child signs in with a picture and PIN on a tablet you set up, then calls you or approved family.',
  },
  {
    icon: BookOpen,
    title: 'Something to do together',
    description:
      'Play checkers or memory match during a call. Books and videos are curated and age-filtered, with no open YouTube.',
  },
  {
    icon: Shield,
    title: 'You set the limits',
    description:
      'Set screen-time limits and hide titles. An SOS button helps your child reach a grown-up.',
  },
];

/* ── Zig-zag category sections (image + features) ──────────────── */
interface Category {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  image: string;
  alt: string;
  features: FeatureItem[];
}

const CATEGORIES: Category[] = [
  {
    id: 'aria',
    eyebrow: 'Messages',
    title: 'Every text turns into an argument',
    description:
      'ARIA, the message coach, reviews each message before it sends. Conversations stay on the kids, not the past.',
    image: '/images/marketing/cg_howitworks_phone.jpg',
    alt: 'A parent calmly composing a message in the CommonGround app',
    features: MESSAGE_FEATURES,
  },
  {
    id: 'timebridge',
    eyebrow: 'Schedule',
    title: 'You never know if pickup is 5 or 6',
    description:
      'Your court order already says who has the kids when. CommonGround turns it into one calendar you both see.',
    image: '/images/marketing/cg_timebridge_calendar.jpg',
    alt: 'A parent checking the shared family calendar',
    features: SCHEDULE_FEATURES,
  },
  {
    id: 'clearfund',
    eyebrow: 'Expenses',
    title: 'You paid for soccer again, and you’re still waiting',
    description:
      'ClearFund, for shared expenses, shows who pays what before anyone pays. No more chasing by text.',
    image: '/images/marketing/cg_clearfund_money.jpg',
    alt: 'A parent calmly reviewing shared expenses at home',
    features: MONEY_FEATURES,
  },
  {
    id: 'safe-handoff',
    eyebrow: 'Handoffs and records',
    title: 'It’s your word against theirs',
    description:
      'Handoffs, messages and payments are kept in a record no one can quietly change. Export it when you need it.',
    image: '/images/marketing/cg_parents_coparents.jpg',
    alt: 'Co-parents calmly exchanging their child at a public location',
    features: RECORD_FEATURES,
  },
  {
    id: 'kidspace',
    eyebrow: 'Your kids',
    title: 'Your child misses you at the other home',
    description:
      'KidSpace, the children’s space, gives your child calls, games, books and videos with each parent, away from grown-up conflict.',
    image: '/images/marketing/cg_kidspace_call.jpg',
    alt: 'A child happily video-calling a parent from KidSpace',
    features: CHILD_FEATURES,
  },
];

/* ── Hero trust pills ──────────────────────────────────────────── */
const trustPoints = [
  { icon: Shield, text: 'Encrypted in transit and at rest' },
  { icon: Lock, text: 'Messages can’t be deleted' },
  { icon: CheckCircle, text: 'Record exports' },
];

const RISK_REVERSAL = EARLY_ACCESS.termsLine;

/* ── Features FAQ (shared by JSON-LD + visual) ─────────────────── */
const FEATURES_FAQ_ITEMS = [
  {
    question: 'What if the other parent won’t join?',
    answer:
      'You can start on your own. Set up your schedule and expenses, then invite the other parent when you’re ready.',
  },
  {
    question: 'Does ARIA change my messages?',
    answer:
      'No. ARIA suggests calmer wording. You can use it, edit it, or send your own words. Messages with threats are blocked.',
  },
  {
    question: 'Is it private?',
    answer:
      'Your information is encrypted in transit and at rest, and your data is never sold. Professionals only see your case if you give them access.',
  },
  {
    question: 'Can I use it in court?',
    answer:
      'You can export messages, handoffs and payments as a PDF with a SHA-256 integrity check, so any change after export shows. Whether it is accepted is up to the court.',
  },
];

/* ── Anchor sub-nav config ─────────────────────────────────────── */
const SUB_NAV = [
  { id: 'aria', label: 'Messages' },
  { id: 'timebridge', label: 'Schedule' },
  { id: 'clearfund', label: 'Expenses' },
  { id: 'safe-handoff', label: 'Handoffs and records' },
  { id: 'kidspace', label: 'Your kids' },
];

function PrimaryCta({ className = '' }: { className?: string }) {
  return (
    <Link
      href="/early-access"
      className={`group inline-flex items-center justify-center px-8 py-4 bg-[var(--portal-primary)] text-white font-semibold rounded-full hover:bg-cg-sage-dark transition-all shadow-lg hover:shadow-xl hover:-translate-y-0.5 ${className}`}
    >
      Get early access
      <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" />
    </Link>
  );
}

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-background">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: 'CommonGround',
          applicationCategory: 'LifestyleApplication',
          featureList: [
            'ARIA message coaching',
            'Court-order import and shared schedule',
            'Handoff reminders and private calendar feed',
            'ClearFund shared expenses',
            'One-tap GPS handoff check-in',
            'Record exports with SHA-256 integrity check',
            'KidSpace calls, games, books and videos for children',
          ],
        }}
      />
      <FaqJsonLd items={FEATURES_FAQ_ITEMS} />

      {/* Hero — two-column, light */}
      <section className="relative pt-16 pb-12 sm:pt-20 sm:pb-16 px-6 overflow-hidden">
        <div className="absolute inset-0 opacity-[0.06] pointer-events-none">
          <div className="absolute top-0 left-1/4 w-96 h-96 bg-[var(--portal-primary)] rounded-full blur-3xl" />
          <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-cg-amber rounded-full blur-3xl" />
        </div>

        <div className="relative max-w-6xl mx-auto grid items-center gap-10 lg:gap-14 lg:grid-cols-2">
          <div className="text-center lg:text-left">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/70 px-4 py-1.5 text-sm font-medium text-[var(--portal-primary)] mb-6">
              <Sparkles className="h-4 w-4 text-cg-amber" />
              For separated and divorced parents
            </span>
            <h1 className="font-serif text-foreground text-4xl sm:text-5xl md:text-6xl leading-[1.05] tracking-tight mb-6">
              Fewer fights over texts, pickups{' '}
              <span className="text-[var(--portal-primary)]">and&nbsp;money</span>
            </h1>
            <p className="text-lg sm:text-xl text-gray-600 mb-8 leading-relaxed max-w-xl mx-auto lg:mx-0">
              You handle your kids. CommonGround handles the coordination &mdash; calmer messages, one shared schedule and fair expense splits &mdash;{' '}
              <span className="font-medium text-foreground">
                and keeps an organized record you can export of all of it.
              </span>
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4 mb-3">
              <PrimaryCta />
              <Link
                href="/pricing"
                className="inline-flex items-center justify-center px-6 py-3 text-[var(--portal-primary)] font-semibold rounded-full hover:underline"
              >
                See plans &amp; pricing
              </Link>
            </div>
            <p className="text-sm text-gray-600 mb-7">{RISK_REVERSAL}</p>

            <div className="flex flex-wrap justify-center lg:justify-start gap-3 text-sm text-gray-600">
              {trustPoints.map((point) => {
                const Icon = point.icon;
                return (
                  <div
                    key={point.text}
                    className="flex items-center gap-2 bg-white/70 px-4 py-2 rounded-full"
                  >
                    <Icon className="w-4 h-4 text-[var(--portal-primary)]" />
                    <span>{point.text}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
            <Image
              src="/images/marketing/cg_features_hero.jpg"
              alt="A calm parent managing co-parenting from the CommonGround app"
              width={1200}
              height={800}
              priority
              className="w-full h-auto rounded-3xl shadow-xl object-cover"
            />
          </div>
        </div>
      </section>

      {/* Anchored sub-nav */}
      <nav
        aria-label="Feature categories"
        className="sticky top-16 z-10 bg-white border-y border-gray-100"
      >
        <div className="max-w-5xl mx-auto px-6 py-3 overflow-x-auto">
          <ul className="flex flex-nowrap gap-3 sm:gap-6 text-sm font-medium whitespace-nowrap">
            {SUB_NAV.map((link) => (
              <li key={link.id}>
                <a
                  href={`#${link.id}`}
                  className="text-foreground/70 hover:text-[var(--portal-primary)] transition-colors"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      {/* Zig-zag category sections, with a mid-page CTA after the third */}
      {CATEGORIES.map((cat, i) => {
        const imageLeft = i % 2 === 1;
        return (
          <div key={cat.id}>
            <section
              id={cat.id}
              className={`scroll-mt-28 py-16 sm:py-24 ${i % 2 === 0 ? 'bg-white' : 'bg-background'}`}
            >
              <div className="max-w-6xl mx-auto px-6 grid items-center gap-10 lg:gap-16 lg:grid-cols-2">
                {/* Image */}
                <div className={imageLeft ? 'lg:order-1' : 'lg:order-2'}>
                  <Image
                    src={cat.image}
                    alt={cat.alt}
                    width={1000}
                    height={667}
                    className="w-full h-auto rounded-3xl shadow-xl object-cover"
                  />
                </div>

                {/* Content */}
                <div className={imageLeft ? 'lg:order-2' : 'lg:order-1'}>
                  <p className="text-xs sm:text-sm font-semibold uppercase tracking-[0.18em] text-[var(--portal-primary)] mb-3">
                    {cat.eyebrow}
                  </p>
                  <h2 className="font-serif text-3xl sm:text-4xl text-foreground leading-tight tracking-tight mb-4 text-balance">
                    {cat.title}
                  </h2>
                  <p className="text-lg text-gray-600 leading-relaxed mb-8">
                    {cat.description}
                  </p>
                  <ul className="space-y-6">
                    {cat.features.map((f) => {
                      const Icon = f.icon;
                      const gold = f.accent === 'gold';
                      return (
                        <li key={f.title} className="flex gap-4">
                          <span
                            className={`flex-shrink-0 inline-flex h-11 w-11 items-center justify-center rounded-xl ${
                              gold ? 'bg-cg-amber/10' : 'bg-cg-sage/10'
                            }`}
                          >
                            {f.brandIcon ? (
                              <BrandIcon name={f.brandIcon} size={24} />
                            ) : Icon ? (
                              <Icon
                                className={`h-5 w-5 ${gold ? 'text-cg-amber' : 'text-cg-sage'}`}
                                aria-hidden="true"
                              />
                            ) : null}
                          </span>
                          <div>
                            <h3 className="font-serif text-lg text-foreground">
                              {f.title}
                            </h3>
                            <p className="mt-1 text-gray-600 leading-relaxed">
                              {f.description}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </section>

            {i === 2 && (
              <section className="py-20 px-6 bg-gradient-to-br from-[var(--portal-primary)] to-cg-slate text-white relative overflow-hidden">
                <div className="absolute inset-0" aria-hidden="true">
                  <div className="absolute top-0 right-0 w-96 h-96 bg-white/10 rounded-full blur-3xl" />
                  <div className="absolute bottom-0 left-0 w-96 h-96 bg-cg-amber/10 rounded-full blur-3xl" />
                </div>
                <div className="relative max-w-4xl mx-auto text-center">
                  <h2 className="text-3xl sm:text-4xl md:text-5xl font-serif mb-6 leading-tight tracking-tight">
                    Stop having the same argument{' '}
                    <span className="text-cg-amber-tint">every&nbsp;week</span>
                  </h2>
                  <p className="text-lg sm:text-xl text-white mb-8 leading-relaxed max-w-2xl mx-auto">
                    Your agreement already says who has the kids and who pays what. Set it up once, and the schedule, reminders and splits follow from it.
                  </p>
                  <Link
                    href="/early-access"
                    className="group inline-flex items-center justify-center px-8 py-4 bg-white text-foreground font-semibold rounded-full hover:bg-cg-sand transition-all shadow-lg hover:-translate-y-0.5"
                  >
                    Get early access
                    <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" />
                  </Link>
                  <p className="mt-4 text-sm text-white">{RISK_REVERSAL}</p>
                </div>
              </section>
            )}
          </div>
        );
      })}

      {/* Features FAQ — visual list paired with JSON-LD above */}
      <section className="py-20 px-6 bg-white">
        <div className="max-w-3xl mx-auto">
          <SectionHeading
            title="Questions parents ask first"
            align="center"
            className="mx-auto mb-10"
          />
          <div className="space-y-4">
            {FEATURES_FAQ_ITEMS.map((faq) => (
              <details key={faq.question} className="group bg-gray-50 rounded-xl p-6">
                <summary className="cursor-pointer list-none flex items-center justify-between gap-4 font-medium text-foreground">
                  {faq.question}
                  <ChevronDown
                    className="h-5 w-5 flex-shrink-0 text-gray-600 group-open:rotate-180 transition-transform"
                    aria-hidden="true"
                  />
                </summary>
                <p className="mt-4 text-gray-600">{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 px-6 bg-background">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-serif text-foreground mb-6 leading-tight tracking-tight text-balance">
            Make the next conversation a calmer one
          </h2>
          <p className="text-lg sm:text-xl text-gray-600 mb-10 max-w-2xl mx-auto">
            Join early access for free. Set things up on your own, and invite the other parent when you&apos;re ready.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
            <PrimaryCta />
            <Link
              href="/pricing"
              className="inline-flex items-center justify-center px-6 py-3 text-[var(--portal-primary)] font-semibold rounded-full hover:underline"
            >
              See plans &amp; pricing
            </Link>
          </div>
          <p className="mt-6 text-sm text-gray-600">{RISK_REVERSAL}</p>
          <p className="mt-3 text-sm text-gray-600">
            Family law professional?{' '}
            <Link href="/professionals" className="text-[var(--portal-primary)] hover:underline">
              See the professional portal
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
