import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import type { Metadata } from 'next';
import { MarketingHeader } from '@/components/marketing';
import { BrandIcon, type BrandIconName } from '@/components/brand/brand-icon';
import { JsonLd } from '@/components/marketing/json-ld';
import { formatPrice, planInfo, planName, planStories, PLANS, type PlanCode } from '@/lib/plans';
import {
  CtaBand,
  FaqJsonLd,
} from '@/components/marketing';
import {
  ArrowRight,
  Check,
  Lock,
  MessageCircle,
  Scale,
} from 'lucide-react';
import { EARLY_ACCESS } from '@/lib/early-access';

/* ── Per-page metadata (home = canonical "/") ────────────────────── */
const META_TITLE = 'CommonGround — Co-parent with fewer fights';
const META_DESC =
  'Fewer fights over texts, pickups and money. Calmer messages, a schedule from your court order, fair expense splits and a record that holds up in court.';

export const metadata: Metadata = {
  title: META_TITLE,
  description: META_DESC,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    title: META_TITLE,
    description: META_DESC,
    url: 'https://www.find-commonground.com/',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: META_TITLE,
    description: META_DESC,
  },
};

/* The one parent funnel while CommonGround is pre-launch. */
const PRIMARY_CTA = { label: 'Get early access', href: '/early-access' };
const RISK_REVERSAL = EARLY_ACCESS.terms;

/* ── Home FAQ items — shared by visual FAQ and FAQPage JSON-LD ──── */
const HOME_FAQ_ITEMS = [
  {
    question: "What if the other parent won't sign up?",
    answer:
      "You can start on your own. Your calendar, expenses and records work without them, and when they join, they see the same schedule and history you've built.",
  },
  {
    question: 'Will this hold up in court?',
    answer:
      "Messages can't be deleted or edited after they're sent, and every message, handoff and payment is timestamped. Exports include a SHA-256 fingerprint so a court or attorney can check nothing was changed.",
  },
  {
    question: 'Does ARIA read or change my messages without asking?',
    answer:
      'ARIA checks a message before it sends and suggests calmer wording. You can send it, edit it, or send your own words, and your choice is recorded. Threats, hate speech and sexual harassment are blocked outright.',
  },
  {
    question: 'What about my kids?',
    answer:
      'KidSpace gives children their own space on a tablet you set up: video calls with each parent (and, on Complete, approved family), games you play together during a call, and books and videos picked for their age. You control screen time and who they can call.',
  },
  {
    question: 'Is my information private?',
    answer:
      'Your data is encrypted in transit and at rest and is never sold. Only you, the other parent, and any professional you both invite can see your family file.',
  },
  {
    question: 'Can my attorney or mediator see my records?',
    answer:
      "Yes. You can invite your attorney, mediator or another family-law professional. They get read-only access to your records, and there's no cost to them.",
  },
  {
    question: 'What does early access mean?',
    answer:
      "CommonGround is opening to families in stages. Joining the list is free and needs no card. Early families get first access.",
  },
];

/* ── Client Islands ───────────────────────────────────────────────── */

const FAQSection = dynamic(() => import('@/components/marketing/faq-section'), {
  ssr: true,
});

const AuthRedirectGuard = dynamic(
  () => import('@/components/marketing/auth-redirect-guard'),
);

const MarketingFooter = dynamic(
  () => import('@/components/marketing').then((m) => ({ default: m.MarketingFooter })),
  { ssr: true },
);

const HomeARIADemo = dynamic(
  () => import('@/components/marketing/home-aria-demo').then((m) => ({ default: m.HomeARIADemo })),
);

/* ── Home pricing teaser tiers (names, prices and lines from lib/plans) ── */
const TEASER_HIGHLIGHTS: Record<PlanCode, string[]> = {
  web_starter: [
    'Messages checked by ARIA before they send',
    'Shared calendar and handoff check-in',
    'Expense log and split',
  ],
  plus: [
    'Schedule built from your agreement or court order',
    'ARIA suggests calmer rewrites',
    'KidSpace: your kids chat, call and play with you',
  ],
  complete: [
    'Circle: grandparents and trusted adults',
    'Supervised visits and watch together',
    'Detailed case reports',
  ],
};

const PRICING_TEASER_TIERS = planStories().map((story) => {
  const info = planInfo(story.code);
  return {
    name: info.name,
    price: formatPrice(info.price_monthly),
    period: info.price_monthly === 0 ? 'forever' : '/month',
    tagline: story.headline,
    features: story.includesPrevious
      ? [`Everything in ${planName(story.includesPrevious)}`, ...TEASER_HIGHLIGHTS[story.code]]
      : TEASER_HIGHLIGHTS[story.code],
    highlight: story.code === 'plus',
  };
});

const OFFER_DESCRIPTIONS: Record<PlanCode, string> = {
  web_starter: 'Talk and keep track, free',
  plus: 'Automatic schedules, and KidSpace for your kids',
  complete: 'Circle, supervised visits and detailed case reports',
};

const PROBLEMS: { icon: BrandIconName; problem: string; relief: string; how: string }[] = [
  {
    icon: 'aria',
    problem: 'You reread every text three times before you send it.',
    relief:
      'Your message is checked before it sends, with calmer wording suggested, so a quick question about pickup doesn’t turn into a two-day argument.',
    how: 'ARIA message coaching',
  },
  {
    icon: 'schedule',
    problem: '“Wait — is this your weekend or mine?”',
    relief:
      'Upload your court order or agreement once. The calendar, holidays, swaps and handoff reminders fill in from it, for both of you.',
    how: 'Shared schedule',
  },
  {
    icon: 'clearfund',
    problem: 'You paid for soccer again, and you’re still waiting.',
    relief:
      'Add the cost, and the split follows your agreement. The other parent approves it and can pay by card. Receipts stay attached.',
    how: 'ClearFund expenses',
  },
  {
    icon: 'exchange',
    problem: 'Handoffs are tense, or someone is always “running late”.',
    relief:
      'Check in with one tap when you arrive. Times and places are logged, so lateness is a fact, not an argument. No talking required.',
    how: 'GPS check-in',
  },
  {
    icon: 'kidspace',
    problem: 'Your kids end up carrying messages between homes.',
    relief:
      'Kids get their own space to video call you, play games and read, on a tablet you set up and control.',
    how: 'KidSpace',
  },
  {
    icon: 'court',
    problem: 'It’s your word against theirs.',
    relief:
      'Messages can’t be deleted, and every handoff and payment is timestamped. Export a report your attorney can verify.',
    how: 'Organized, exportable records',
  },
];

export default function HomePage() {
  return (
    <>
      <AuthRedirectGuard />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: 'CommonGround',
          applicationCategory: 'LifestyleApplication',
          operatingSystem: 'Web',
          offers: PLANS.map((plan) => ({
            '@type': 'Offer',
            price: plan.price_monthly.toFixed(2),
            priceCurrency: 'USD',
            description: `${plan.name} — ${OFFER_DESCRIPTIONS[plan.code]}`,
          })),
          description:
            'Co-parenting app that keeps messages calm, runs the custody schedule from your court order, splits shared expenses, and keeps organized records you can export.',
        }}
      />

      {/* FAQPage structured data — paired with visual FAQSection below */}
      <FaqJsonLd items={HOME_FAQ_ITEMS} />

      <div className="marketing-light min-h-screen bg-background">
        <MarketingHeader />

        {/* ═══════════════════════════════════════════════════════════════
            HERO — the reader's problem first, then the relief
        ═══════════════════════════════════════════════════════════════ */}
        <section className="relative overflow-hidden pt-24 pb-16 sm:pt-32 sm:pb-24">
          <div className="max-w-6xl mx-auto px-6 relative">
            <div className="grid items-center gap-10 lg:gap-14 lg:grid-cols-2">
              <div className="text-center lg:text-left">
                <p className="mb-4 text-sm font-semibold uppercase tracking-[0.14em] text-cg-sage">
                  The calm way to co-parent
                </p>
                <h1 className="font-serif text-foreground text-4xl sm:text-5xl md:text-6xl leading-[1.08] tracking-tight mb-6">
                  Fewer fights over texts, pickups and{' '}
                  <span className="text-cg-sage">money.</span>
                </h1>

                <p className="text-lg sm:text-xl text-gray-600 mb-8 leading-relaxed max-w-xl mx-auto lg:mx-0">
                  Raising kids across two homes is hard enough. CommonGround keeps your messages civil, the schedule straight and shared costs fair, and keeps a record you can trust if it ever goes to court.
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4 mb-6">
                  <Link
                    href={PRIMARY_CTA.href}
                    className="inline-flex items-center justify-center px-8 py-4 bg-[var(--portal-primary)] text-white font-semibold rounded-full hover:bg-cg-sage-dark transition-colors shadow-sm group"
                  >
                    {PRIMARY_CTA.label}
                    <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/how-it-works"
                    className="inline-flex items-center justify-center px-7 py-4 text-[var(--portal-primary)] font-semibold rounded-full hover:bg-cg-sage-subtle transition-colors"
                  >
                    See how it works
                  </Link>
                </div>

                <p className="flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-sm text-gray-600">
                  {RISK_REVERSAL.map((p) => (
                    <span key={p} className="flex items-center gap-1.5">
                      <Check className="h-4 w-4 text-[var(--portal-primary)]" aria-hidden="true" />
                      {p}
                    </span>
                  ))}
                </p>
                <p className="mt-3 text-sm text-gray-600">
                  You can start without the other parent.
                </p>
              </div>

              <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
                <Image
                  src="/images/marketing/cg_home_hero.jpg"
                  alt="A father and his young daughter sharing a calm, happy moment at home while he checks the CommonGround app"
                  width={1200}
                  height={800}
                  priority
                  className="w-full h-auto rounded-3xl object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════════
            TRUST STRIP — mechanisms we can stand behind
        ═══════════════════════════════════════════════════════════════ */}
        <section className="bg-cg-sage-subtle border-y border-cg-sage/15">
          <ul className="max-w-6xl mx-auto px-6 py-6 flex flex-wrap items-center justify-center gap-x-10 gap-y-3">
            {[
              { Icon: MessageCircle, label: 'Messages can’t be deleted or edited' },
              { Icon: Lock, label: 'Encrypted, and never sold' },
              { Icon: Scale, label: 'Exports a court can verify' },
            ].map(({ Icon, label }) => (
              <li key={label} className="flex items-center gap-2.5 text-[15px] font-medium text-foreground">
                <Icon className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                {label}
              </li>
            ))}
          </ul>
        </section>

        {/* ═══════════════════════════════════════════════════════════════
            SOUND FAMILIAR — the reader's week, then what changes
        ═══════════════════════════════════════════════════════════════ */}
        <section className="py-16 sm:py-24 bg-white">
          <div className="max-w-6xl mx-auto px-6">
            <div className="text-center mb-12 sm:mb-14">
              <h2 className="text-3xl sm:text-5xl font-serif text-foreground mb-4">
                Does any of this sound like your week?
              </h2>
              <p className="text-lg text-gray-600 max-w-2xl mx-auto">
                These are the arguments co-parents get stuck in. Here’s what changes when the details are handled for you.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {PROBLEMS.map(({ icon, problem, relief, how }) => (
                <div key={problem} className="flex flex-col rounded-2xl border border-gray-200 bg-white p-6">
                  <BrandIcon name={icon} size={28} />
                  <p className="mt-4 font-serif text-xl text-foreground leading-snug">{problem}</p>
                  <p className="mt-3 text-[15px] text-gray-600 leading-relaxed flex-1">{relief}</p>
                  <p className="mt-4 text-sm font-semibold text-cg-sage">{how}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════════
            HOW IT WORKS — 3 steps, ends in the CTA
        ═══════════════════════════════════════════════════════════════ */}
        <section className="py-16 sm:py-24 bg-cg-sand">
          <div className="max-w-6xl mx-auto px-6">
            <div className="text-center mb-14">
              <h2 className="text-3xl sm:text-5xl font-serif text-foreground mb-4">
                Set it up once. Stop renegotiating it.
              </h2>
              <p className="text-lg text-gray-600 max-w-2xl mx-auto">
                You don’t need the other parent’s permission to start.
              </p>
            </div>

            <ol className="grid md:grid-cols-3 gap-8">
              {[
                {
                  step: '1',
                  title: 'Start on your own',
                  description:
                    'Create your account in a few minutes. Your calendar, expenses and records work before the other parent joins.',
                  image: { alt: 'Parent setting up an account on their phone at home', src: '/images/marketing/home1.jpg' },
                },
                {
                  step: '2',
                  title: 'Add your schedule once',
                  description:
                    'Upload your court order or build your agreement. Handoffs, holidays and reminders follow from it.',
                  image: { alt: 'Relaxed parent at home with the week planned', src: '/images/marketing/home2.jpg' },
                },
                {
                  step: '3',
                  title: 'Invite the other parent',
                  description:
                    'When you’re ready, they see the same calendar, costs and history. Fewer details left to argue about.',
                  image: { alt: 'Parent and child laughing together outdoors', src: '/images/marketing/home3.jpg' },
                },
              ].map((item) => (
                <li key={item.step} className="text-center">
                  <div className="relative mb-6 mx-auto max-w-[300px]">
                    <Image
                      src={item.image.src}
                      alt={item.image.alt}
                      width={560}
                      height={420}
                      className="rounded-2xl object-cover w-full"
                    />
                    <span className="absolute -top-3 -left-3 w-10 h-10 rounded-full bg-foreground flex items-center justify-center text-white font-bold surface-dark" aria-hidden="true">
                      {item.step}
                    </span>
                  </div>
                  <h3 className="text-xl font-semibold text-foreground mb-2">
                    <span className="sr-only">Step {item.step}: </span>
                    {item.title}
                  </h3>
                  <p className="text-gray-600 leading-relaxed max-w-xs mx-auto">{item.description}</p>
                </li>
              ))}
            </ol>

            <div className="mt-12 text-center">
              <Link
                href={PRIMARY_CTA.href}
                className="inline-flex items-center justify-center px-8 py-4 bg-[var(--portal-primary)] text-white font-semibold rounded-full hover:bg-cg-sage-dark transition-colors"
              >
                {PRIMARY_CTA.label}
                <ArrowRight className="ml-2 h-5 w-5" aria-hidden="true" />
              </Link>
              <p className="mt-3 text-sm text-gray-600">{RISK_REVERSAL.join(' · ')}</p>
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════════
            ARIA LIVE DEMO — let the reader feel it
        ═══════════════════════════════════════════════════════════════ */}
        <section className="py-16 sm:py-24 bg-foreground text-white surface-dark">
          <div className="max-w-6xl mx-auto px-6">
            <HomeARIADemo />
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════════
            TOGETHER — game night and story time from either home
        ═══════════════════════════════════════════════════════════════ */}
        <section className="py-16 sm:py-24 bg-background" aria-labelledby="together-heading">
          <div className="max-w-6xl mx-auto px-6">
            <div className="grid gap-10 lg:grid-cols-12 lg:items-end mb-10 sm:mb-12">
              <div className="lg:col-span-7">
                <h2 id="together-heading" className="text-3xl sm:text-5xl font-serif text-foreground mb-4 text-balance">
                  Game night and story time, from either home.
                </h2>
                <p className="text-lg text-gray-600 max-w-2xl leading-relaxed">
                  Not your night? You can still be there. Call your kids and play a game together on the same
                  screen, or open the same video or book and enjoy it side by side.
                </p>
              </div>
              <div className="lg:col-span-5 lg:pb-2">
                <Link
                  href="/kidspace"
                  className="inline-flex items-center gap-1.5 font-semibold text-[var(--portal-primary)] hover:underline underline-offset-4"
                >
                  See what kids can do in KidSpace
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              {[
                {
                  src: '/images/marketing/cg_kidspace_play.jpg',
                  alt: 'Two children on the floor playing a game on a tablet during a call',
                  title: 'Play together',
                  body: 'Four in a Row, Checkers, Dots and Boxes and Memory Match, played live on the call. Your move shows up on their screen.',
                  plan: 'Included with Plus',
                },
                {
                  src: '/images/marketing/cg_kidspace_movie.jpg',
                  alt: 'A child on the sofa with popcorn, watching a show on a tablet',
                  title: 'Watch together',
                  body: 'Pick a video or a book from your family’s age-filtered library and enjoy it at the same moment, from two homes.',
                  plan: 'Included with Complete',
                },
              ].map((item) => (
                <figure key={item.title} className="flex flex-col">
                  <Image
                    src={item.src}
                    alt={item.alt}
                    width={1600}
                    height={1062}
                    sizes="(min-width: 768px) 50vw, 100vw"
                    className="w-full h-auto rounded-2xl object-cover"
                  />
                  <figcaption className="mt-5">
                    <h3 className="text-2xl font-serif text-foreground mb-2">{item.title}</h3>
                    <p className="text-base text-gray-600 leading-relaxed max-w-md">{item.body}</p>
                    <p className="mt-3 text-sm font-semibold text-cg-sage">{item.plan}</p>
                  </figcaption>
                </figure>
              ))}
            </div>

            <p className="mt-10 text-sm text-gray-600">
              Kids sign in with their picture and a PIN. You approve who they can call, and there is no open internet.
            </p>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════════
            SITUATIONS — find yourself
        ═══════════════════════════════════════════════════════════════ */}
        <section className="py-16 sm:py-24 bg-white">
          <div className="max-w-6xl mx-auto px-6">
            <div className="text-center mb-14">
              <h2 className="text-3xl sm:text-5xl font-serif text-foreground mb-4">
                Wherever you are in this
              </h2>
              <p className="text-lg text-gray-600 max-w-2xl mx-auto">
                A new separation and years of conflict need different things. Start with yours.
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {[
                {
                  title: 'You just separated',
                  description: 'Everything is new, and every conversation feels loaded.',
                  href: '/fresh-start',
                  link: 'Starting out',
                  points: [
                    'Set a calm tone in messages from day one',
                    'One calendar you both can see',
                    'Split costs without the awkward conversation',
                  ],
                },
                {
                  title: 'It’s been years of conflict',
                  description: 'You need boundaries, and proof of what really happened.',
                  href: '/high-conflict',
                  link: 'High-conflict co-parenting',
                  points: [
                    'Handoffs without talking to each other',
                    'A record that can’t be edited or deleted',
                    'Threats stopped before they’re sent',
                  ],
                },
                {
                  title: 'You live far from your kids',
                  description: 'You want to be part of their days, not just your weekends.',
                  href: '/kidspace',
                  link: 'Staying close with KidSpace',
                  points: [
                    'Video calls your kids can start themselves',
                    'Games and stories you share during calls',
                    'Schedules that handle time zones',
                  ],
                },
              ].map((s) => (
                <div key={s.title} className="flex flex-col rounded-2xl border border-gray-200 bg-cg-sand p-7">
                  <h3 className="text-xl font-semibold text-foreground mb-2">{s.title}</h3>
                  <p className="text-gray-600 mb-5">{s.description}</p>
                  <ul className="space-y-2.5 flex-1">
                    {s.points.map((point) => (
                      <li key={point} className="flex items-start gap-2 text-[15px] text-gray-700">
                        <Check className="h-4 w-4 text-[var(--portal-primary)] mt-1 flex-shrink-0" aria-hidden="true" />
                        {point}
                      </li>
                    ))}
                  </ul>
                  <Link href={s.href} className="mt-6 inline-flex items-center gap-1.5 font-semibold text-[var(--portal-primary)] hover:underline">
                    {s.link}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════════
            PRICING TEASER — framed by situation, early-access offer on top
        ═══════════════════════════════════════════════════════════════ */}
        <section className="py-16 sm:py-20 bg-white">
          <div className="max-w-6xl mx-auto px-6">
            <div className="text-center mb-12">
              <h2 className="text-3xl sm:text-4xl md:text-5xl font-serif text-foreground mb-4">
                Free to start. Pay only for what helps.
              </h2>
              <p className="text-base sm:text-lg text-gray-600 max-w-2xl mx-auto">
                {EARLY_ACCESS.offer}
              </p>
            </div>
            <div className="grid md:grid-cols-3 gap-6 lg:gap-8">
              {PRICING_TEASER_TIERS.map((tier) => (
                <div
                  key={tier.name}
                  className={`relative flex h-full flex-col rounded-2xl border p-6 lg:p-7 ${
                    tier.highlight
                      ? 'border-cg-amber ring-1 ring-cg-amber/30 bg-cg-amber-subtle'
                      : 'border-gray-200 bg-white'
                  }`}
                >
                  {tier.highlight && (
                    <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-cg-amber text-white text-xs font-semibold px-3 py-1 rounded-full">
                      Recommended
                    </span>
                  )}
                  <h3 className="font-serif text-xl text-foreground">{tier.name}</h3>
                  <p className="mt-1 text-sm text-gray-600">{tier.tagline}</p>
                  <div className="mt-4 flex items-baseline gap-1">
                    <span className="font-serif text-3xl sm:text-4xl text-foreground">{tier.price}</span>
                    <span className="text-sm text-gray-600">{tier.period}</span>
                  </div>
                  <ul className="mt-5 space-y-2 flex-1">
                    {tier.features.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-sm text-gray-700">
                        <Check className="h-4 w-4 text-cg-sage mt-0.5 flex-shrink-0" aria-hidden="true" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link
                href={PRIMARY_CTA.href}
                className="inline-flex items-center justify-center px-8 py-4 bg-[var(--portal-primary)] text-white font-semibold rounded-full hover:bg-cg-sage-dark transition-colors"
              >
                {PRIMARY_CTA.label}
                <ArrowRight className="ml-2 h-5 w-5" aria-hidden="true" />
              </Link>
              <Link
                href="/pricing"
                className="inline-flex items-center gap-2 text-[var(--portal-primary)] font-semibold hover:underline"
              >
                Compare every plan
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>

        {/* FAQ — the last objections before the close */}
        <FAQSection items={HOME_FAQ_ITEMS} />

        {/* ═══════════════════════════════════════════════════════════════
            CLOSE — parents vs professionals
        ═══════════════════════════════════════════════════════════════ */}
        <section className="grid md:grid-cols-2">
          <CtaBand
            headline="Your kids deserve a calmer week. So do you."
            subheadline="Join early access. It's free, needs no card, and you can start without the other parent."
            primaryCta={PRIMARY_CTA}
            background="teal"
          />
          <CtaBand
            headline="Attorneys and mediators"
            subheadline="Stop sorting screenshots. See your clients' records in one place in a 15-minute demo."
            primaryCta={{ label: 'Book a demo', href: '/demo' }}
            background="gold"
          />
        </section>

        <MarketingFooter />
      </div>
    </>
  );
}
