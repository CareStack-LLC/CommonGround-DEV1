import type { Metadata } from 'next';
import Image from 'next/image';
import { EarlyAdopterForm } from '@/components/marketing/early-adopter-form';
import { JsonLd } from '@/components/marketing/json-ld';
import { FaqJsonLd } from '@/components/marketing';
import { BrandIcon, type BrandIconName } from '@/components/brand/brand-icon';
import type { LucideIcon } from 'lucide-react';
import {
  Gamepad2,
  ArrowDown,
  CheckCircle,
  ChevronDown,
  Quote,
  Shield,
  Heart,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Call the kids without a go-between | CommonGround',
  description:
    "Once a parent adds you to their child's Circle, you can video call, play games and share stories with the kids in KidSpace, within limits the parents set.",
  alternates: { canonical: '/my-circle' },
  openGraph: {
    type: 'website',
    title: 'Call the kids without a go-between | CommonGround',
    description:
      'Grandparents and family: video calls, games and stories with the kids in KidSpace, approved by the parents.',
    url: 'https://www.find-commonground.com/my-circle',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Call the kids without a go-between | CommonGround',
    description:
      'Video calls, games and stories with the kids, approved by their parents.',
  },
};

const RISK_REVERSAL = 'Free to join · No card · 30% off paid plans for 3 years';

const painPoints = [
  {
    old: 'Every call goes through a parent’s phone, and you never know if it’s a good time',
    cg: 'The parents set calling hours once. Inside those hours, you call the kids directly',
  },
  {
    old: 'A phone call with a six-year-old runs out of words after two minutes',
    cg: 'Play connect four, checkers or memory match together while you talk',
  },
  {
    old: 'You worry about stepping on toes or getting pulled into the parents’ disagreements',
    cg: 'KidSpace is just for you and the kids. Parent business stays out of it',
  },
  {
    old: 'The parents want you involved, but they need to know the kids are safe',
    cg: 'Parents approve every contact, set the limits and can see each call in the activity log',
  },
];

const steps = [
  { title: 'A parent adds you', body: 'They invite you to their child’s Circle from CommonGround.' },
  { title: 'You accept the invite', body: 'Open the email link and set up your account. It takes a few minutes.' },
  { title: 'Call when the kids are free', body: 'Video call and play together inside the hours the parents set.' },
];

const features: {
  brandIcon?: BrandIconName;
  icon?: LucideIcon;
  name: string;
  tagline: string;
  description: string;
  accent: string;
}[] = [
  {
    brandIcon: 'kidspace',
    name: 'Video calls',
    tagline: 'Face time that fits their day',
    description:
      'Call the kids in KidSpace during the hours the parents set. A quick hello or a long catch-up, up to 2 hours.',
    accent: 'var(--cg-sage)',
  },
  {
    icon: Gamepad2,
    name: 'Play and share',
    tagline: 'More to do than talk',
    description:
      'Play games together on the call, or share a book or video from the curated, age-filtered KidSpace library.',
    accent: 'var(--cg-amber)',
  },
  {
    icon: Shield,
    name: 'Parent-approved',
    tagline: 'Why parents feel fine saying yes',
    description:
      'Parents choose who is in the Circle, set calling hours and can remove anyone at any time.',
    accent: '#E85D75',
  },
];

const faqs = [
  {
    q: 'Do the parents have to agree?',
    a: 'Yes. A parent adds you to their child’s Circle and sets the limits. That is what lets them say yes with confidence.',
  },
  {
    q: 'Do I have to pay anything?',
    a: 'No. You join free when a parent on the Complete plan adds you. Each family can approve up to 5 contacts.',
  },
  {
    q: 'Can either parent add me?',
    a: 'Either parent can invite you. Parents can see who is in the Circle and remove anyone at any time.',
  },
  {
    q: 'What ages is KidSpace for?',
    a: 'Children ages 3 to 12. Younger kids tap pictures to get around, and books and videos are filtered by age.',
  },
  {
    q: 'What do I need?',
    a: 'A phone, tablet or computer with a camera and a web browser.',
  },
  {
    q: 'What is early access?',
    a: 'CommonGround hasn’t launched yet. Joining the list is free, needs no card, and parents who join get 30% off paid plans for 3 years.',
  },
];

export default function MyCirclePage() {
  return (
    <div className="min-h-screen">
      {/* FAQPage structured data — paired with the visible FAQ below */}
      <FaqJsonLd
        items={faqs.map((f) => ({ question: f.q, answer: f.a }))}
      />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: 'CommonGround Circle — calls with the kids for grandparents and family',
          description: 'Video calls, games and stories with the kids in KidSpace for grandparents and family the parents approve.',
          url: 'https://www.find-commonground.com/my-circle',
          provider: {
            '@type': 'Organization',
            name: 'CommonGround',
            url: 'https://www.find-commonground.com',
          },
          offers: {
            '@type': 'Offer',
            name: 'Early access — 30% off paid plans for 3 years',
            description: 'Free to join, no card. Early-access families get 30% off any paid plan, locked in for 3 years.',
          },
        }}
      />

      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-cg-sand via-cg-sand to-white" />
        <div className="absolute top-0 left-0 w-[500px] h-[500px] rounded-full bg-cg-amber/[0.04] blur-3xl -translate-y-1/3 -translate-x-1/4" />

        <div className="relative max-w-6xl mx-auto px-6 pt-16 pb-20 lg:pt-24 lg:pb-28">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
            <div>
              <p className="text-cg-amber font-medium mb-4 tracking-wide uppercase text-sm flex items-center gap-2">
                <Heart className="w-4 h-4" />
                For grandparents, aunts, uncles and family
              </p>
              <h1
                className="text-4xl sm:text-5xl lg:text-[3.4rem] text-foreground mb-6 leading-[1.1] tracking-tight"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Calling the kids shouldn&apos;t need{' '}
                <span className="text-cg-sage">a go-between</span>
              </h1>
              <p className="text-lg text-gray-600 leading-relaxed mb-8 max-w-xl">
                Once a parent adds you to their child&apos;s Circle, you can video call
                and play games with the kids in KidSpace, inside the hours the parents set.
                No more asking for every hello.
              </p>
              <a
                href="#early-adopter"
                className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-cg-sage-dark hover:shadow-lg hover:shadow-cg-sage/20 text-base"
              >
                Get early access
                <ArrowDown className="w-4 h-4" />
              </a>
              <p className="mt-4 text-sm text-gray-600">{RISK_REVERSAL}</p>
            </div>

            <div className="relative">
              <div className="relative rounded-2xl overflow-hidden shadow-2xl shadow-cg-amber/10">
                <Image
                  src="/images/website/mycircle1.jpg"
                  alt="Three generations of a family together — grandparents, parents, and children"
                  width={800}
                  height={533}
                  className="w-full h-auto object-cover"
                  priority
                  sizes="(max-width: 768px) 100vw, 50vw"
                />
              </div>
              <div className="absolute -bottom-4 -right-4 w-24 h-24 rounded-full border-2 border-cg-amber/30 -z-10" />
              <div className="absolute -top-4 -left-4 w-16 h-16 rounded-full bg-[#E85D75]/10 -z-10" />
            </div>
          </div>
        </div>
      </section>

      {/* PAIN POINTS */}
      <section className="py-20 lg:py-28 bg-white">
        <div className="max-w-4xl mx-auto px-6">
          <div className="text-center mb-14">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Sound familiar?
            </h2>
            <p className="text-gray-600 text-lg">
              You love these kids. Staying in touch shouldn&apos;t be this hard.
            </p>
          </div>

          <div className="space-y-6">
            {painPoints.map((point, i) => (
              <div
                key={i}
                className="group relative bg-cg-sand rounded-2xl p-6 sm:p-8 border border-transparent hover:border-cg-sage/20 transition-colors duration-300"
              >
                <div className="flex flex-col sm:flex-row gap-4 sm:gap-8">
                  <div className="flex-1">
                    <span className="text-xs font-semibold uppercase tracking-wider text-gray-600 mb-2 block">
                      The distance
                    </span>
                    <p className="text-gray-600 line-through decoration-[#E85D75]/40 decoration-2">
                      {point.old}
                    </p>
                  </div>
                  <div className="hidden sm:flex items-center">
                    <div className="w-8 h-px bg-cg-sage/40" />
                    <CheckCircle className="w-5 h-5 text-cg-sage mx-1 flex-shrink-0" />
                    <div className="w-8 h-px bg-cg-sage/40" />
                  </div>
                  <div className="sm:hidden flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-cg-sage" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-cg-sage">
                      In the Circle
                    </span>
                  </div>
                  <div className="flex-1">
                    <span className="hidden sm:block text-xs font-semibold uppercase tracking-wider text-cg-sage mb-2">
                      In the Circle
                    </span>
                    <p className="text-foreground font-medium">
                      {point.cg}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS + FEATURES */}
      <section className="py-20 lg:py-28 bg-gradient-to-b from-white to-cg-sand">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-14">
            <p className="text-cg-sage font-medium mb-3 tracking-wide uppercase text-sm">
              How it works
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Three steps to your first call
            </h2>
          </div>

          <ol className="grid md:grid-cols-3 gap-6 lg:gap-8 mb-16">
            {steps.map((s, i) => (
              <li key={s.title} className="flex gap-4 items-start">
                <span className="w-10 h-10 bg-cg-sage rounded-full flex items-center justify-center text-white font-bold flex-shrink-0">
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-semibold text-foreground mb-1">{s.title}</h3>
                  <p className="text-gray-600 text-[15px] leading-relaxed">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="grid md:grid-cols-3 gap-6 lg:gap-8">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.name}
                  className="group relative bg-white rounded-2xl p-8 border border-gray-100 hover:border-gray-200 shadow-sm hover:shadow-md transition-all duration-300"
                >
                  <div
                    className="w-12 h-12 rounded-xl flex items-center justify-center mb-5"
                    style={{ backgroundColor: `${feature.accent}15` }}
                  >
                    {feature.brandIcon ? (
                      <BrandIcon name={feature.brandIcon} size={24} />
                    ) : Icon ? (
                      <Icon className="w-6 h-6" style={{ color: feature.accent }} />
                    ) : null}
                  </div>
                  <span
                    className="inline-block text-xs font-bold uppercase tracking-widest mb-2"
                    style={{ color: feature.accent }}
                  >
                    {feature.name}
                  </span>
                  <h3
                    className="text-xl text-foreground mb-3"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    {feature.tagline}
                  </h3>
                  <p className="text-gray-600 leading-relaxed text-[15px]">
                    {feature.description}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Mid-page CTA */}
          <div className="text-center mt-14">
            <a
              href="#early-adopter"
              className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-cg-sage-dark hover:shadow-lg hover:shadow-cg-sage/20 text-base"
            >
              Get early access
              <ArrowDown className="w-4 h-4" />
            </a>
            <p className="mt-4 text-sm text-gray-600">{RISK_REVERSAL}</p>
          </div>
        </div>
      </section>

      {/* SOCIAL PROOF — Marcus (KidSpace movie nights) */}
      <section className="py-20 lg:py-24 bg-cg-sand">
        <div className="max-w-4xl mx-auto px-6">
          <div className="relative bg-white rounded-3xl p-8 sm:p-12 shadow-sm border border-gray-100">
            <Quote className="w-10 h-10 text-cg-sage/20 mb-6" />
            <blockquote
              className="text-xl sm:text-2xl text-foreground leading-relaxed mb-8"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Now we have a standing KidSpace movie night every Wednesday — even
              on weeks when we&apos;re apart. The kids light up when the call connects.
            </blockquote>
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-cg-amber/10 flex items-center justify-center">
                <span className="text-cg-amber font-semibold text-lg">M</span>
              </div>
              <div>
                <p className="font-semibold text-foreground">Marcus</p>
                <p className="text-sm text-gray-600">
                  4Ever Forward Foundation Grant Program
                </p>
              </div>
            </div>
            <div className="absolute top-0 right-0 w-32 h-32 overflow-hidden rounded-tr-3xl">
              <div className="absolute -top-16 -right-16 w-32 h-32 rounded-full border-2 border-cg-amber/10" />
            </div>
          </div>
        </div>
      </section>

      {/* EARLY ACCESS CTA */}
      <section id="early-adopter" className="py-20 lg:py-28 bg-white scroll-mt-20">
        <div className="max-w-2xl mx-auto px-6">
          <div className="text-center mb-10">
            <p className="text-cg-amber font-medium mb-3 tracking-wide uppercase text-sm">
              Early access
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Stay part of their week
            </h2>
            <p className="text-gray-600 text-lg">
              Join the list and share it with the kids&apos; parents. {RISK_REVERSAL}.
            </p>
          </div>
          <EarlyAdopterForm source="my_circle" />
        </div>
      </section>

      {/* FAQ */}
      <section className="py-20 lg:py-24 bg-cg-sand">
        <div className="max-w-3xl mx-auto px-6">
          <h2
            className="text-3xl sm:text-4xl text-foreground mb-12 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Questions you might have
          </h2>
          <div className="space-y-4">
            {faqs.map((faq, i) => (
              <details
                key={i}
                className="group bg-white rounded-xl border border-gray-100 overflow-hidden"
              >
                <summary className="flex items-center justify-between gap-4 p-6 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <h3 className="font-semibold text-foreground text-left">{faq.q}</h3>
                  <ChevronDown className="w-5 h-5 text-gray-600 flex-shrink-0 transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <div className="px-6 pb-6 -mt-1">
                  <p className="text-gray-600 leading-relaxed">{faq.a}</p>
                </div>
              </details>
            ))}
          </div>
          <div className="text-center mt-14">
            <a
              href="#early-adopter"
              className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-cg-sage-dark hover:shadow-lg hover:shadow-cg-sage/20 text-base"
            >
              Get early access
              <ArrowDown className="w-4 h-4" />
            </a>
            <p className="mt-4 text-sm text-gray-600">{RISK_REVERSAL}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
