import Link from 'next/link';
import { Check, ArrowRight, Sparkles, Shield, Heart } from 'lucide-react';
import { EarlyAdopterForm } from '@/components/marketing/early-adopter-form';

export const metadata = {
  title: 'Get Early Access | CommonGround',
  description:
    'Tired of every text turning into an argument? Join CommonGround early access free, with no card, and get 30% off any paid plan for 3 years.',
};

/** What changes for the reader — situation first, then how. */
const RELIEF = [
  'Calmer messages: ARIA suggests kinder wording before you send',
  'No more “is pickup 5 or 6?”: your schedule comes from your court order',
  'Reminders 24 hours and 2 hours before every handoff',
  'Shared costs split by your agreement, with receipts kept',
  'Video calls, games and books for your kids with both parents',
  'A timestamped record with court-ready exports',
];

const OBJECTIONS = [
  {
    q: 'What if the other parent won’t join?',
    a: 'You can start on your own and invite them later. The free plan means they never have to pay.',
  },
  {
    q: 'Is it private?',
    a: 'Everything is encrypted in transit and at rest. Your data is never sold.',
  },
  {
    q: 'Can I use it in court?',
    a: 'Messages can’t be deleted, and exports include a SHA-256 integrity check. Whether a record is accepted is up to the court.',
  },
];

export default function EarlyAccessPage() {
  return (
    <div className="min-h-screen bg-cg-sand">
      {/* Hero */}
      <section className="pt-16 pb-10 lg:pt-24 lg:pb-12">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <p className="text-cg-amber font-medium mb-5 tracking-widest uppercase text-xs flex items-center justify-center gap-3">
            <span className="w-8 h-px bg-cg-amber/40" />
            Early access
            <span className="w-8 h-px bg-cg-amber/40" />
          </p>

          <h1
            className="text-4xl sm:text-5xl lg:text-[3.5rem] text-foreground mb-6 leading-[1.15]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            When every text turns into an argument,{' '}
            <span className="text-cg-sage">there&apos;s a calmer way.</span>
          </h1>

          <p className="text-lg md:text-xl text-gray-600 max-w-2xl mx-auto leading-relaxed">
            CommonGround keeps messages calm and the schedule straight, so you can
            focus on your kids. Join now for first access and 30% off any paid plan for 3 years.
          </p>
          <p className="mt-4 text-sm text-gray-500">
            Free to join &middot; No card &middot; 30% off paid plans for 3 years
          </p>
        </div>
      </section>

      {/* Form + Benefits — form comes first on phones */}
      <section className="pb-16 lg:pb-24">
        <div className="max-w-5xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-start">
            {/* Form */}
            <div className="order-first lg:order-last lg:sticky lg:top-24">
              <EarlyAdopterForm source="early_access_page" />
            </div>

            {/* Benefits */}
            <div>
              <h2
                className="text-2xl sm:text-3xl text-foreground mb-8"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                What you get for <span className="text-cg-sage">joining early</span>
              </h2>

              <div className="space-y-6">
                <div className="flex gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cg-amber/10">
                    <Sparkles className="h-5 w-5 text-cg-amber" />
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">30% off for 3 years</p>
                    <p className="text-sm text-gray-500">
                      On any paid plan, locked in for 3 years. The free plan stays free.
                    </p>
                  </div>
                </div>

                <div className="flex gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cg-sage/10">
                    <Heart className="h-5 w-5 text-cg-sage" />
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">You get in first</p>
                    <p className="text-sm text-gray-500">
                      First access to CommonGround when it opens, before the public.
                    </p>
                  </div>
                </div>

                <div className="flex gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cg-sage/10">
                    <Shield className="h-5 w-5 text-cg-sage" />
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">Priority support</p>
                    <p className="text-sm text-gray-500">
                      Reach our team directly. Your feedback shapes what we build next.
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-10 bg-white rounded-2xl p-6 border border-gray-100">
                <h3
                  className="text-lg text-foreground mb-4"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  What changes for you
                </h3>
                <ul className="space-y-3">
                  {RELIEF.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2.5 text-sm text-gray-600"
                    >
                      <Check className="w-4 h-4 text-cg-sage mt-0.5 flex-shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
                <Link
                  href="/features"
                  className="inline-flex items-center gap-1 text-cg-sage text-sm font-medium mt-4 hover:underline"
                >
                  See how each feature works
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>

              <div className="mt-10">
                <h3
                  className="text-lg text-foreground mb-4"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  Before you join
                </h3>
                <dl className="space-y-4">
                  {OBJECTIONS.map((item) => (
                    <div key={item.q}>
                      <dt className="font-semibold text-foreground text-sm">{item.q}</dt>
                      <dd className="text-sm text-gray-600 mt-1">{item.a}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
