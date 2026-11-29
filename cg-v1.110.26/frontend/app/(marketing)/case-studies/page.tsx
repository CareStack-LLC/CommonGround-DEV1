import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Clock, Percent, Heart } from 'lucide-react';
import { HeroSection, CtaBand, InlineNewsletterCta } from '@/components/marketing';

/**
 * Case studies → honest pilot program page.
 *
 * CommonGround is pre-launch and has no customer case studies yet. The
 * former placeholder studies (invented firms, quotes, ratings and outcome
 * percentages) are no longer rendered. Publish a case study here only after
 * a real family or firm has agreed to share verified results.
 */

export const metadata: Metadata = {
  title: 'Case studies: join the CommonGround pilot',
  description:
    'We publish case studies only after real families and firms use CommonGround. Join the pilot free, with no card and 30% off paid plans for 3 years.',
  alternates: { canonical: '/case-studies' },
  openGraph: {
    type: 'website',
    title: 'Case studies: join the CommonGround pilot',
    description:
      'We publish case studies only after real families and firms use CommonGround. Join the pilot free, with no card and 30% off paid plans for 3 years.',
    url: 'https://www.find-commonground.com/case-studies',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Case studies: join the CommonGround pilot',
    description:
      'Real results take real families. Join the CommonGround pilot free.',
  },
};

const pilotPerks = [
  {
    icon: Clock,
    title: 'In before public launch',
    body: 'Early access families are the first to use CommonGround.',
  },
  {
    icon: Percent,
    title: '30% off for 3 years',
    body: 'Locked in on any paid plan. The free plan stays free.',
  },
  {
    icon: Heart,
    title: 'Free to join',
    body: 'No card needed. Start on your own and invite the other parent later.',
  },
];

export default function CaseStudiesIndexPage() {
  return (
    <>
      <HeroSection
        variant="centered"
        eyebrow="Pilot program"
        headline="Real results take real families. Yours could be first."
        headlineAccent="Yours could be first."
        subheadline="CommonGround is in early access, so there are no case studies yet. We'll publish them only after real families and firms have used it."
        primaryCta={{ label: 'Get early access', href: '/early-access' }}
        secondaryCta={{ label: 'For firms: book a 15-min demo', href: '/demo' }}
        trustItems={['Free to join', 'No card', '30% off paid plans for 3 years']}
      />

      <section className="px-6 py-12 sm:py-16">
        <div className="max-w-6xl mx-auto">
          <h2 className="font-serif text-2xl sm:text-3xl text-foreground text-center mb-10">
            What pilot families get
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
            {pilotPerks.map((perk) => {
              const Icon = perk.icon;
              return (
                <div
                  key={perk.title}
                  className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm"
                >
                  <div className="h-12 w-12 rounded-xl bg-cg-sage/10 flex items-center justify-center mb-4">
                    <Icon className="h-6 w-6 text-cg-sage" aria-hidden="true" />
                  </div>
                  <h3 className="font-serif text-xl text-foreground leading-snug">{perk.title}</h3>
                  <p className="mt-2 text-sm text-gray-600 leading-relaxed">{perk.body}</p>
                </div>
              );
            })}
          </div>
          <p className="mt-10 text-center text-gray-600">
            Want to hear from families already using it?{' '}
            <Link
              href="/testimonials"
              className="inline-flex items-center gap-1 font-semibold text-cg-sage hover:underline"
            >
              Read their stories
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </p>
        </div>
      </section>

      <section className="px-6 py-12">
        <div className="max-w-2xl mx-auto">
          <InlineNewsletterCta
            source="newsletter_case_studies"
            headline="Want case studies when they're real?"
            subtext="One email when we publish a case study with a real family or firm. Nothing else."
          />
        </div>
      </section>

      <CtaBand
        background="teal"
        headline="Be one of the first families in"
        subheadline="Join early access free. No card, and 30% off any paid plan for 3 years."
        primaryCta={{ label: 'Get early access', href: '/early-access' }}
        secondaryCta={{ label: 'For firms: book a demo', href: '/demo' }}
      />
    </>
  );
}
