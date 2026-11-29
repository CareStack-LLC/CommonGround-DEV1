import type { Metadata } from 'next';
import Link from 'next/link';
import {
  HeroSection,
  ComparisonTable,
  CtaBand,
  FaqJsonLd,
  FaqAccordion,
  ctaPrimaryClasses,
} from '@/components/marketing';
import type { ComparisonTableRow } from '@/components/marketing/primitives/comparison-table';

export const metadata: Metadata = {
  title: 'TalkingParents Alternative | CommonGround',
  description:
    'Leaving TalkingParents? Calmer wording before every message sends, a schedule built from your court order, and a free plan to start.',
  alternates: { canonical: '/vs-talkingparents' },
  openGraph: {
    type: 'website',
    title: 'TalkingParents Alternative | CommonGround',
    description:
      'Calmer wording before every message sends, a schedule built from your court order, and a free plan to start.',
    url: 'https://www.find-commonground.com/vs-talkingparents',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'TalkingParents Alternative | CommonGround',
    description:
      'Calmer messages, a schedule built from your court order, and a free plan to start.',
  },
};

const PRIMARY_CTA = { label: 'Get early access', href: '/early-access' };
const TRUST_ITEMS = ['Free to join', 'No card', '30% off paid plans for 3 years'];

/** Why parents start looking — reader's situation first, then the relief. */
const REASONS = [
  {
    problem: 'A record of the argument still means you had the argument.',
    relief:
      'ARIA reviews each message before it sends, suggests calmer wording and blocks threats. That’s on every plan, including free.',
  },
  {
    problem: 'You’re never sure if pickup is 5 or 6.',
    relief:
      'Import your court order or build an agreement. On Plus, handoffs, holidays and reminders 24 hours and 2 hours ahead follow from it.',
  },
  {
    problem: 'Your kids miss the parent they’re not with.',
    relief:
      'KidSpace gives them video calls, games, books and videos with both parents, on a tablet you set up.',
  },
];

/*
 * Competitor cells reflect talkingparents.com/pricing as read on 2026-11-28.
 * Keep them to what that page states; when unsure, describe what CommonGround
 * does instead of what they lack.
 */
const COMPARISON_ROWS: ComparisonTableRow[] = [
  {
    feature: 'Free plan',
    ours: 'Yes: messaging, calendar, expenses',
    theirs: 'No (30-day free trial)',
  },
  {
    feature: 'Paid plans',
    ours: '$17.99 or $34.99/mo per parent',
    theirs: '$7–$32/mo',
    note: 'On CommonGround each parent chooses their own plan. You can message each other on any plan.',
  },
  {
    feature: 'Calmer-wording suggestions before you send',
    ours: 'Every plan, including free',
    theirs: 'Sentiment Scanner + Writing Assist on Ultimate',
  },
  {
    feature: 'Schedule from your court order',
    ours: 'Import a PDF or photo, or build an agreement; automated on Plus',
    theirs: 'Shared calendar',
  },
  {
    feature: 'GPS check-in at handoffs',
    ours: 'Complete plan',
    theirs: 'Not listed',
  },
  {
    feature: 'Shared expenses and payments',
    ours: 'ClearFund: split by your agreement, approved before payment',
    theirs: 'Accountable Payments (2–4% fee by plan)',
  },
  {
    feature: 'Calls',
    ours: 'KidSpace video calls for your kids (Complete)',
    theirs: 'Accountable Calling (minutes vary by plan)',
  },
  {
    feature: 'Court-ready records',
    ours: 'PDF exports on Plus; SHA-256 evidence packages on Complete',
    theirs: 'Unlimited PDF records on Enhanced and Ultimate',
  },
  {
    feature: 'Mobile apps',
    ours: 'Coming soon (works in your phone’s browser)',
    theirs: true,
  },
];

const FAQ_ITEMS = [
  {
    question: 'What if the other parent won’t join?',
    answer:
      'You can set up your schedule and start your record on your own, then invite them when you’re ready. The free plan means they never have to pay to join you.',
  },
  {
    question: 'Can I switch from TalkingParents mid-case?',
    answer:
      'Yes. Download your TalkingParents records as a PDF first so you keep them. CommonGround starts a new timestamped record from the day you join.',
  },
  {
    question: 'Can I use CommonGround records in court?',
    answer:
      'Every message is timestamped and can’t be deleted. Exports include a SHA-256 integrity check so anyone can confirm the file hasn’t changed. Whether a record is accepted is up to the court.',
  },
  {
    question: 'Do I lose my message history when I switch?',
    answer:
      'Your history stays with TalkingParents, so download it before you leave. Your CommonGround record starts the day you join.',
  },
  {
    question: 'What does it cost?',
    answer:
      'The free plan includes ARIA messaging, the shared calendar and expense tracking. Plus is $17.99/mo and Complete is $34.99/mo, and each parent chooses their own plan. Early-access members get 30% off any paid plan for 3 years.',
  },
  {
    question: 'Is it private?',
    answer:
      'Your messages and records are encrypted in transit and at rest. Your data is never sold.',
  },
];

export default function VsTalkingParentsPage() {
  return (
    <>
      <HeroSection
        variant="centered"
        eyebrow="Thinking of switching?"
        headline="Leaving TalkingParents? Stop the argument before it’s on record"
        headlineAccent="before it’s on record"
        subheadline="Before a message sends, ARIA suggests a calmer way to say it. Import your court order once, and your schedule, handoffs and reminders follow from it."
        primaryCta={PRIMARY_CTA}
        secondaryCta={{ label: 'Compare plans and prices', href: '/pricing' }}
        trustItems={TRUST_ITEMS}
      />

      {/* Why parents switch: problem → relief */}
      <section className="px-6 py-12 sm:py-16 bg-cg-sand">
        <div className="max-w-6xl mx-auto">
          <h2 className="font-serif text-2xl sm:text-3xl text-foreground text-center mb-10">
            Why parents look for something different
          </h2>
          <div className="grid gap-6 md:grid-cols-3">
            {REASONS.map((reason) => (
              <div
                key={reason.problem}
                className="rounded-2xl bg-white p-6 border border-gray-100 shadow-sm"
              >
                <h3 className="font-semibold text-foreground mb-2">{reason.problem}</h3>
                <p className="text-sm text-gray-600 leading-relaxed">{reason.relief}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="px-6 py-12 sm:py-16">
        <div className="max-w-6xl mx-auto">
          <h2 className="font-serif text-2xl sm:text-3xl text-foreground text-center mb-3">
            Side by side
          </h2>
          <p className="text-center text-gray-600 mb-10 max-w-2xl mx-auto">
            Both apps keep a record you can take to court. Here&apos;s where they differ.
          </p>
          <ComparisonTable
            ourProduct="CommonGround"
            competitor="TalkingParents"
            rows={COMPARISON_ROWS}
          />
          <div className="mt-10 text-center">
            <Link href={PRIMARY_CTA.href} className={ctaPrimaryClasses}>
              {PRIMARY_CTA.label}
            </Link>
            <p className="mt-3 text-sm text-gray-500">
              Free to join &middot; No card &middot; 30% off paid plans for 3 years
            </p>
          </div>
        </div>
      </section>

      <FaqAccordion heading="Questions about switching" items={FAQ_ITEMS} />
      <FaqJsonLd items={FAQ_ITEMS} />

      <CtaBand
        background="teal"
        headline="Keep your old record. Start a calmer one."
        subheadline="Join early access free, with no card. You’ll get 30% off any paid plan for 3 years."
        primaryCta={PRIMARY_CTA}
      />

      <footer className="px-6 py-8 bg-white">
        <p className="max-w-4xl mx-auto text-xs text-gray-500 leading-relaxed text-center">
          TalkingParents plans and prices are taken from talkingparents.com/pricing
          as of November 28, 2026. They may change; check the vendor&rsquo;s site
          before you decide.
        </p>
      </footer>
    </>
  );
}
