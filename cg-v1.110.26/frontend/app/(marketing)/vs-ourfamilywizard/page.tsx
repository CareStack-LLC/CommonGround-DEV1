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
  title: 'OurFamilyWizard Alternative | CommonGround',
  description:
    'Leaving OurFamilyWizard? Calmer wording before every message sends, a free plan the other parent can join, and a safe space for your kids.',
  alternates: { canonical: '/vs-ourfamilywizard' },
  openGraph: {
    type: 'website',
    title: 'OurFamilyWizard Alternative | CommonGround',
    description:
      'Calmer wording before every message sends, a free plan the other parent can join, and a safe space for your kids.',
    url: 'https://www.find-commonground.com/vs-ourfamilywizard',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'OurFamilyWizard Alternative | CommonGround',
    description:
      'Calmer messages, a free plan the other parent can join, and a safe space for your kids.',
  },
};

const PRIMARY_CTA = { label: 'Get early access', href: '/early-access' };
const TRUST_ITEMS = ['Free to join', 'No card', '30% off paid plans for 3 years'];

/** Why parents start looking — reader's situation first, then the relief. */
const REASONS = [
  {
    problem: 'Every message feels like it could start a fight.',
    relief:
      'Before a message sends, ARIA suggests a calmer way to say it and blocks threats. That’s on the free plan.',
  },
  {
    problem: 'The other parent won’t pay for another app.',
    relief:
      'They don’t have to. You can start on your own and invite them later. The free plan covers messaging, the calendar and shared expenses.',
  },
  {
    problem: 'Your kids want to talk to you between handoffs.',
    relief:
      'KidSpace gives them video calls, games, books and videos with both parents, on a tablet you set up.',
  },
];

/*
 * Competitor cells reflect ourfamilywizard.com/pricing as read on 2026-11-28.
 * Keep them to what that page states; when unsure, describe what CommonGround
 * does instead of what they lack.
 */
const COMPARISON_ROWS: ComparisonTableRow[] = [
  {
    feature: 'Free plan',
    ours: 'Yes: messaging, calendar, expenses',
    theirs: 'None listed (fee waivers available)',
  },
  {
    feature: 'Paid plans',
    ours: '$17.99 or $34.99/mo per parent',
    theirs: '$110–$299.88/yr per parent',
    note: 'Both apps bill each parent separately. You can message each other on any plan.',
  },
  {
    feature: 'Calmer-wording suggestions before you send',
    ours: 'Every plan, including free',
    theirs: 'Writing Assistant, Essentials and up',
  },
  {
    feature: 'GPS check-in at handoffs',
    ours: 'Complete plan',
    theirs: 'Essentials and up',
  },
  {
    feature: 'Shared expenses',
    ours: 'Tracking free; splits and payments on Plus',
    theirs: 'Expense tracking and OFWpay',
  },
  {
    feature: 'Court-ready records',
    ours: 'PDF exports on Plus; SHA-256 evidence packages on Complete',
    theirs: 'PDF records; certified records on Premium',
  },
  {
    feature: 'A space for your kids',
    ours: 'KidSpace calls, games, books and videos (Complete)',
    theirs: 'Free limited-access child accounts',
  },
  {
    feature: 'Free access for your attorney or mediator',
    ours: true,
    theirs: true,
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
    question: 'Can I switch from OurFamilyWizard mid-case?',
    answer:
      'Yes. Download your OurFamilyWizard records as a PDF first so you keep them. CommonGround starts a new timestamped record from the day you join.',
  },
  {
    question: 'Can I use CommonGround records in court?',
    answer:
      'Every message is timestamped and can’t be deleted. Exports include a SHA-256 integrity check so anyone can confirm the file hasn’t changed. Whether a record is accepted is up to the court.',
  },
  {
    question: 'How does ARIA help with messages?',
    answer:
      'ARIA reviews each message before it sends. It suggests calmer wording you can accept, edit or ignore, and it blocks threats. It’s included on the free plan.',
  },
  {
    question: 'What does it cost?',
    answer:
      'The free plan includes ARIA messaging, the shared calendar and expense tracking. Plus is $17.99/mo and Complete is $34.99/mo, and each parent chooses their own plan. Early-access members get 30% off any paid plan for 3 years.',
  },
  {
    question: 'Can my attorney see the case?',
    answer:
      'Yes, at no cost to them. You invite them by email. Their access covers only what you allow, and every view is logged.',
  },
  {
    question: 'Is it private?',
    answer:
      'Your messages and records are encrypted in transit and at rest. Your data is never sold.',
  },
];

export default function VsOurFamilyWizardPage() {
  return (
    <>
      <HeroSection
        variant="centered"
        eyebrow="Thinking of switching?"
        headline="Leaving OurFamilyWizard? Keep your record and calm the messages"
        headlineAccent="calm the messages"
        subheadline="Before a message sends, ARIA suggests a calmer way to say it. You can start on your own and invite the other parent later, and the free plan means they never have to pay."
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
            competitor="OurFamilyWizard"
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
          OurFamilyWizard plans and prices are taken from ourfamilywizard.com/pricing
          as of November 28, 2026. They may change; check the vendor&rsquo;s site
          before you decide.
        </p>
      </footer>
    </>
  );
}
