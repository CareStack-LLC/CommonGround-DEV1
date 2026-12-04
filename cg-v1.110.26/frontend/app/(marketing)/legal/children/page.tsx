import type { Metadata } from 'next';
import Link from 'next/link';
import { Baby } from 'lucide-react';
import {
  CHILD_DATA_COLLECTED,
  OPERATOR_ADDRESS,
  OPERATOR_NAME,
  POLICY_EFFECTIVE_DATE,
  PRIVACY_EMAIL,
  RETENTION_SCHEDULE,
} from '../privacy/_data';

/**
 * Children's Privacy Notice: the short, parent-facing summary of how KidSpace
 * handles children's information. The full text is the "Children's Privacy
 * (COPPA)" section of /legal/privacy.
 *
 * Draft for counsel review. Not legal advice.
 */

export const metadata: Metadata = {
  title: "Children's Privacy Notice | CommonGround",
  description:
    'For parents: what KidSpace collects from your child, why, who sees it, how long we keep it, and how to review, download or delete it.',
  alternates: { canonical: '/legal/children' },
  openGraph: {
    type: 'website',
    title: "Children's Privacy Notice | CommonGround",
    description: 'What KidSpace collects from your child and the controls you have as a parent.',
    url: 'https://www.find-commonground.com/legal/children',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary',
    title: "Children's Privacy Notice | CommonGround",
    description: 'What KidSpace collects from your child and your controls as a parent.',
  },
};

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-2xl p-6 border-2 border-cg-sage/10">
      <h2 className="text-xl font-semibold text-foreground mb-3">{title}</h2>
      <div className="text-gray-700 space-y-3">{children}</div>
    </section>
  );
}

export default function ChildrensPrivacyNoticePage() {
  // Adult-only rows (account deletion, co-parent records) stay on the full policy.
  const retention = RETENTION_SCHEDULE.filter((r) => r.child);

  return (
    <div className="min-h-screen bg-gradient-to-b from-cg-sand via-white to-cg-mist">
      <section className="pt-24 pb-10 sm:pt-32">
        <div className="max-w-3xl mx-auto px-6 text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-gradient-to-br from-cg-sage/10 to-cg-sage/5 rounded-2xl mb-6">
            <Baby className="w-8 h-8 text-cg-sage" />
          </div>
          <h1
            className="text-4xl sm:text-5xl font-serif text-foreground mb-4 leading-[1.1]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Children&apos;s Privacy <span className="text-cg-amber">Notice</span>
          </h1>
          <p className="text-lg text-gray-600 mb-2">
            For parents. What KidSpace collects from your child, and the controls you have.
          </p>
          <p className="text-sm text-gray-400">Last updated: {POLICY_EFFECTIVE_DATE}</p>
        </div>
      </section>

      <div className="max-w-3xl mx-auto px-6 pb-20 space-y-6">
        <Block title="You decide first">
          <p>
            Your child can&apos;t sign up alone. You create their KidSpace profile, and KidSpace stays
            closed until you give consent. We check that consent comes from an adult with a card check
            through Stripe. We never see the full card number.
          </p>
          <p>
            Your child can only message and call adults that you (or both parents, if your family file
            needs both) have approved.
          </p>
        </Block>

        <Block title="What we collect from your child">
          <ul className="space-y-2">
            {CHILD_DATA_COLLECTED.map((row) => (
              <li key={row.item}>
                <span className="font-medium text-foreground">{row.item}.</span> {row.why}
              </li>
            ))}
          </ul>
          <p>
            KidSpace doesn&apos;t ask your child for an address, phone number, email, school or
            location.
          </p>
        </Block>

        <Block title="Calls and recordings">
          <p>
            Calls aren&apos;t recorded by default. A call is recorded only when our safety checks flag
            it or a court order requires it. Recordings are kept for 30 days, unless they&apos;re
            needed for an open safety review or a legal hold.
          </p>
          <p>
            During monitored calls, only the adult&apos;s microphone is sent for transcription. It may
            pick up your child&apos;s voice from the adult&apos;s speaker.
          </p>
        </Block>

        <Block title="What we never do">
          <ul className="list-disc pl-5 space-y-1">
            <li>Sell your child&apos;s information.</li>
            <li>Use it for advertising or to track your child across other sites and apps.</li>
            <li>Load Google Analytics on your child&apos;s screens.</li>
            <li>Let our vendors use it to train AI models.</li>
          </ul>
        </Block>

        <Block title="Who sees it">
          <ul className="list-disc pl-5 space-y-1">
            <li>You and the other parent on the family file.</li>
            <li>Approved adults, only for their own messages and calls with your child.</li>
            <li>
              The service providers that run KidSpace, only for their job. They&apos;re all listed in
              the{' '}
              <Link href="/legal/privacy#childrens-privacy" className="text-cg-sage font-medium hover:underline">
                full Privacy Policy
              </Link>
              .
            </li>
            <li>A court or the police, only if the law requires it or a child is at risk.</li>
          </ul>
        </Block>

        <section className="bg-white rounded-2xl p-6 border-2 border-cg-sage/10">
          <h2 className="text-xl font-semibold text-foreground mb-3">How long we keep it</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <caption className="sr-only">How long we keep your child&apos;s data</caption>
              <thead>
                <tr className="border-b border-cg-sage/20 text-foreground">
                  <th scope="col" className="py-2 pr-4 font-semibold">Data</th>
                  <th scope="col" className="py-2 font-semibold">Kept for</th>
                </tr>
              </thead>
              <tbody className="text-gray-700">
                {retention.map((row) => (
                  <tr key={row.data} className="border-b border-cg-sage/10 align-top">
                    <th scope="row" className="py-2 pr-4 font-medium text-foreground">{row.data}</th>
                    <td className="py-2">{row.kept}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <Block title="Your controls">
          <ul className="list-disc pl-5 space-y-1">
            <li><strong>See</strong> your child&apos;s information in the app at any time.</li>
            <li><strong>Download</strong> a copy of it from the app.</li>
            <li><strong>Delete</strong> it from the app. Deletion is finished within 30 days.</li>
            <li><strong>Withdraw consent.</strong> KidSpace closes straight away, then the data is deleted.</li>
          </ul>
          <p>
            Prefer email? Write to{' '}
            <a href={`mailto:${PRIVACY_EMAIL}`} className="text-cg-sage font-medium hover:underline">
              {PRIVACY_EMAIL}
            </a>
            . We reply within 5 business days and finish within 30 days.
          </p>
        </Block>

        <Block title="Who we are">
          <p>
            {OPERATOR_NAME}, {OPERATOR_ADDRESS}.{' '}
            <a href={`mailto:${PRIVACY_EMAIL}`} className="text-cg-sage font-medium hover:underline">
              {PRIVACY_EMAIL}
            </a>
          </p>
          <p>
            This is a summary. The full details are in our{' '}
            <Link href="/legal/privacy" className="text-cg-sage font-medium hover:underline">
              Privacy Policy
            </Link>
            .
          </p>
        </Block>
      </div>
    </div>
  );
}
