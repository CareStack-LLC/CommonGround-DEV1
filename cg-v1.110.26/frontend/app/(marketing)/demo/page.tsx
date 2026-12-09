import type { Metadata } from 'next';
import Image from 'next/image';
import {
  HeroSection,
  TrustBar,
  CtaBand,
  FaqJsonLd,
  FaqAccordion,
  ProfessionalInterestForm,
} from '@/components/marketing';

export const metadata: Metadata = {
  title: 'High-conflict cases, without the screenshots | Demo',
  description:
    'Book a 15-minute walkthrough of the professional portal: client intake, one case timeline, ARIA controls and exports with a SHA-256 integrity check. No commitment.',
  alternates: { canonical: '/demo' },
  openGraph: {
    type: 'website',
    title: 'High-conflict cases, without the screenshots',
    description:
      'Book a 15-minute walkthrough: client intake, one case timeline, ARIA controls and exports with a SHA-256 integrity check.',
    url: 'https://www.find-commonground.com/demo',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'High-conflict cases, without the screenshots',
    description:
      'Book a 15-minute walkthrough of the CommonGround professional portal.',
  },
};

const FAQ_ITEMS = [
  {
    question: "What's included in the demo?",
    answer:
      'A 15-minute walkthrough of the professional portal: firm setup, client intake, case timeline, ARIA sentiment controls, clear, printable PDF exports, and billing. We tailor the flow to your practice area — family law, mediation, or GAL work.',
  },
  {
    question: 'Is there a minimum contract or commitment?',
    answer:
      'No. Professionals join free when a client invites them. Paid plans are billed monthly or annually, and you can cancel anytime.',
  },
  {
    question: 'Can I invite my paralegal or associate to the demo?',
    answer:
      'Yes. Invite as many team members as you like — attorneys, paralegals, intake coordinators. We recommend including whoever will run client onboarding and daily case work.',
  },
  {
    question: 'How do I get access to a client’s case?',
    answer:
      'Your client invites you from their account. Access is scoped to that case, and every action is recorded in an audit log.',
  },
  {
    question: 'How does client data move between CommonGround and our case management system?',
    answer:
      'You export timestamped PDFs with a SHA-256 integrity hash and save them to Clio, MyCase, Smokeball or any document system you already use.',
  },
];

export default function DemoPage() {
  const embedUrl = process.env.NEXT_PUBLIC_DEMO_EMBED_URL;

  return (
    <>
      <HeroSection
        variant="split"
        eyebrow="For family-law professionals"
        headline="High-conflict cases, without the screenshots"
        headlineAccent="without the screenshots"
        subheadline="One timestamped record of messages, handoffs and payments for each client. See it in a 15-minute walkthrough: guided intake, one case timeline, ARIA controls and exports with a SHA-256 integrity check."
        primaryCta={{ label: 'Book my 15-min demo', href: '#book' }}
        secondaryCta={{ label: 'Try the ARIA demo', href: '/walkthrough' }}
        trustItems={['15-minute walkthrough', 'No commitment', 'exports with a SHA-256 integrity check']}
        media={
          <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
            <Image
              src="/images/marketing/pro1.jpg"
              alt="A family law professional using CommonGround"
              width={1200}
              height={800}
              priority
              className="w-full h-auto rounded-3xl shadow-xl object-cover"
            />
          </div>
        }
      />

      <section className="px-6 py-8 bg-cg-sand">
        <div className="max-w-6xl mx-auto">
          <TrustBar
            variant="stats"
            items={[
              { value: '15-min', label: 'Tailored walkthrough' },
              { value: 'SHA-256', label: 'Tamper-evident exports' },
              { value: 'Scoped', label: 'Per-case client access' },
            ]}
          />
        </div>
      </section>

      <section className="px-6 py-16 sm:py-20">
        <div className="max-w-6xl mx-auto">
          <h2 className="font-serif text-2xl sm:text-3xl md:text-4xl text-foreground leading-tight text-center mb-10">
            Sound familiar?
          </h2>
          <ul className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              'Clients forward screenshots with no dates and half the thread missing.',
              'Hearing prep turns into rebuilding who said what, and when.',
              'Every schedule dispute starts with “that’s not what we agreed.”',
            ].map((line) => (
              <li
                key={line}
                className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm text-gray-700 leading-relaxed"
              >
                {line}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="book" className="px-6 py-16 sm:py-20">
        <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-10 md:gap-14 items-start">
          <div>
            <p className="text-xs sm:text-sm font-semibold uppercase tracking-[0.18em] text-cg-sage mb-3">
              What you&rsquo;ll see
            </p>
            <h2 className="font-serif text-2xl sm:text-3xl md:text-4xl text-foreground leading-tight">
              A live tour of the professional portal
            </h2>
            <p className="mt-4 text-base sm:text-lg text-gray-600 leading-relaxed">
              Fifteen focused minutes on the parts of the portal you&rsquo;d use
              every day, shown with a high-conflict case in mind.
            </p>
            <ul className="mt-6 space-y-3 text-gray-700">
              <li className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="mt-2 inline-block h-1.5 w-1.5 rounded-full bg-cg-sage flex-shrink-0"
                />
                <span>
                  Client intake: guided onboarding that captures custody
                  status, court orders, and children&rsquo;s data.
                </span>
              </li>
              <li className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="mt-2 inline-block h-1.5 w-1.5 rounded-full bg-cg-sage flex-shrink-0"
                />
                <span>
                  Case timeline: a chronological feed of messages, exchanges,
                  and court events in one place.
                </span>
              </li>
              <li className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="mt-2 inline-block h-1.5 w-1.5 rounded-full bg-cg-sage flex-shrink-0"
                />
                <span>
                  ARIA controls: per-case sentiment thresholds and
                  intervention logging for high-conflict matters.
                </span>
              </li>
              <li className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="mt-2 inline-block h-1.5 w-1.5 rounded-full bg-cg-sage flex-shrink-0"
                />
                <span>
                  Record exports: timestamped PDFs with SHA-256
                  integrity hashing, so any change after export shows.
                </span>
              </li>
              <li className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="mt-2 inline-block h-1.5 w-1.5 rounded-full bg-cg-sage flex-shrink-0"
                />
                <span>
                  Firm billing and team roles: attorneys, paralegals, and
                  intake coordinators in one seat hierarchy.
                </span>
              </li>
            </ul>
          </div>

          <div className="rounded-3xl border border-gray-100 bg-white p-6 sm:p-8 shadow-sm">
            {embedUrl ? (
              <iframe
                src={embedUrl}
                style={{ width: '100%', height: '680px', border: 'none' }}
                title="Book a CommonGround demo"
              />
            ) : (
              <>
                <h3 className="font-serif text-xl text-foreground mb-2">
                  Book your 15-min demo
                </h3>
                <p className="text-sm text-gray-600 mb-6">
                  Tell us about your practice and we&rsquo;ll reach out to set
                  a time. No commitment, no card.
                </p>
                <ProfessionalInterestForm source="demo_page" />
              </>
            )}
          </div>
        </div>
      </section>

      <FaqAccordion
        heading="Common questions from firms and mediators"
        items={FAQ_ITEMS}
      />
      <FaqJsonLd items={FAQ_ITEMS} />

      <CtaBand
        background="gold"
        headline="See how it fits your caseload"
        subheadline="15 minutes, built around your practice. No commitment."
        primaryCta={{ label: 'Book my 15-min demo', href: '#book' }}
        secondaryCta={{ label: 'Try the ARIA demo', href: '/walkthrough' }}
      />
    </>
  );
}
