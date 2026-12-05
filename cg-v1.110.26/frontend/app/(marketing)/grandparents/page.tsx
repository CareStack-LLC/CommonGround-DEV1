import type { Metadata } from 'next';
import Image from 'next/image';
import { EarlyAdopterForm } from '@/components/marketing/early-adopter-form';
import { JsonLd } from '@/components/marketing/json-ld';
import { FaqJsonLd } from '@/components/marketing';
import {
  Video,
  BookOpen,
  Gamepad2,
  ShieldCheck,
  CheckCircle,
  ChevronDown,
  ArrowDown,
  Heart,
  Smartphone,
} from 'lucide-react';
import { EARLY_ACCESS } from '@/lib/early-access';

export const metadata: Metadata = {
  title: 'Lost touch with the grandkids? | CommonGround',
  description:
    'After a separation, staying close can get hard. With a parent’s OK, video call, play games and share stories with the grandkids in KidSpace.',
  alternates: { canonical: '/grandparents' },
  openGraph: {
    type: 'website',
    title: 'Lost touch with the grandkids since the separation?',
    description:
      'With a parent’s approval, video call, play games and share stories with the grandkids in KidSpace, without taking sides.',
    url: 'https://www.find-commonground.com/grandparents',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Lost touch with the grandkids? | CommonGround',
    description:
      'Video calls, games and stories with the grandkids, approved by their parents.',
  },
};

const RISK_REVERSAL = EARLY_ACCESS.termsLine;

const heroTrust = [
  'Parents approve every contact',
  'Free for approved family',
  'Phone, tablet or computer',
];

const problems = [
  'Calls go through one parent, and you never know if it’s a good time.',
  'Visits depend on a schedule you aren’t part of.',
  'You don’t want to take sides, so you wait, and birthdays pass with a text.',
];

const steps = [
  { title: 'Ask a parent to add you', body: 'Either parent can invite you to their child’s Circle. Unless the family changes the setting, both parents approve. Share this page if they haven’t heard of it.' },
  { title: 'Accept the invite', body: 'Open the email link and set up your account in a few minutes.' },
  { title: 'Call when the kids are free', body: 'Video call and play together inside the hours the parents set.' },
];

const doTogether = [
  {
    icon: Video,
    title: 'Video calls',
    body: 'A quick goodnight or a long catch-up. Call the grandkids in their own safe space, inside the hours the parents set.',
    accent: 'var(--cg-sage)',
  },
  {
    icon: Gamepad2,
    title: 'Games you play together',
    body: 'Four in a Row, Checkers, Memory Match, Dots and Boxes and Tic Tac Toe, played together on the call.',
    accent: '#E85D75',
  },
  {
    icon: BookOpen,
    title: 'Books and videos for their age',
    body: 'The KidSpace library has curated, age-filtered books and videos to share. No open YouTube.',
    accent: 'var(--cg-amber)',
  },
];

const safeSimple = [
  {
    icon: ShieldCheck,
    title: 'Parents approve every contact',
    body: 'A parent adds you to the Circle. You only reach the children their parents have approved.',
  },
  {
    icon: Heart,
    title: 'Limits the parents set',
    body: 'Calling hours, call time limits, and an activity log the parents can check.',
  },
  {
    icon: Smartphone,
    title: 'Simple enough for anyone',
    body: 'Tap to call, tap to play. Works in the web browser on the phone, tablet or computer you have.',
  },
];

const faqs = [
  {
    q: 'Is this taking sides?',
    a: 'No. A parent invites you, and KidSpace is only for you and the kids. Parent business stays out of it.',
  },
  {
    q: 'Who decides whether I can reach the kids?',
    a: 'The children’s parents. A parent adds you to the Circle and sets calling hours, and can change them at any time.',
  },
  {
    q: 'Is it safe for the children?',
    a: 'Every contact is approved by a parent, calls have time limits, and parents can see each call in the activity log.',
  },
  {
    q: 'Do I need to be good with technology?',
    a: 'No. You tap to start a call or a game. If you can video chat on a phone, you can use KidSpace.',
  },
  {
    q: 'Do I have to pay?',
    a: 'No. You join free when a parent on the Complete plan adds you to their child’s Circle.',
  },
  {
    q: 'What devices does it work on?',
    a: 'A phone, tablet or computer with a camera and a web browser. A tablet’s bigger screen is nice for games.',
  },
];

export default function GrandparentsPage() {
  return (
    <div className="min-h-screen">
      <FaqJsonLd items={faqs.map((f) => ({ question: f.q, answer: f.a }))} />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: 'KidSpace for grandparents and extended family',
          description:
            'Parent-approved video calls, games, books and videos that help grandparents, aunts and uncles stay close to the children after a separation.',
          url: 'https://www.find-commonground.com/grandparents',
          provider: {
            '@type': 'Organization',
            name: 'CommonGround',
            url: 'https://www.find-commonground.com',
          },
        }}
      />

      {/* ═══════════════ HERO ═══════════════ */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-background via-background to-white" />
        <div className="relative max-w-6xl mx-auto px-6 pt-16 pb-20 lg:pt-24 lg:pb-28">
          <div className="grid items-center gap-10 lg:gap-14 lg:grid-cols-2">
            <div className="text-center lg:text-left">
              <p className="text-cg-amber font-medium mb-4 tracking-wide uppercase text-sm">
                For grandparents, aunts &amp; uncles
              </p>
              <h1
                className="text-4xl sm:text-5xl lg:text-[3.4rem] text-foreground mb-6 leading-[1.1] tracking-tight"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Lost touch with the grandkids since the separation?{' '}
                <span className="text-cg-sage">There&apos;s a calm way back in.</span>
              </h1>
              <p className="text-lg text-gray-600 leading-relaxed mb-8 max-w-xl mx-auto lg:mx-0">
                When a parent adds you to their child&apos;s Circle, you can video call,
                play games and share stories with the kids in KidSpace. No taking sides,
                no asking for every call.
              </p>
              <a
                href="#early-adopter"
                className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-[#2E9577] hover:shadow-lg hover:shadow-cg-sage/20 text-base"
              >
                Get early access
                <ArrowDown className="w-4 h-4" />
              </a>
              <p className="mt-4 text-sm text-gray-600">{RISK_REVERSAL}</p>
              <div className="mt-4 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-sm text-gray-600">
                {heroTrust.map((t) => (
                  <span key={t} className="flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4 text-cg-sage" />
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
              <Image
                src="/images/marketing/cg_grandparents_call.jpg"
                alt="A grandmother joyfully waving at her grandchild during a KidSpace video call"
                width={1200}
                height={800}
                priority
                className="w-full h-auto rounded-3xl shadow-xl object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════ PROBLEM ═══════════════ */}
      <section className="py-20 lg:py-24 bg-white">
        <div className="max-w-3xl mx-auto px-6">
          <h2
            className="text-3xl sm:text-4xl text-foreground mb-4 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            You didn&apos;t stop caring. <span className="text-cg-sage">The easy contact stopped.</span>
          </h2>
          <p className="text-gray-600 text-lg leading-relaxed text-center mb-10">
            A separation changes who holds the phone and who sets the schedule.
          </p>
          <ul className="space-y-4">
            {problems.map((p) => (
              <li key={p} className="bg-background rounded-2xl p-5 text-lg text-gray-700">
                {p}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ═══════════════ HOW IT WORKS ═══════════════ */}
      <section className="py-20 lg:py-24 bg-gradient-to-b from-background to-white">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-14">
            <p className="font-medium mb-3 tracking-wide uppercase text-sm" style={{ color: 'var(--cg-amber)' }}>
              How it works
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground leading-[1.15]"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Three steps to your first call
            </h2>
          </div>
          <ol className="grid md:grid-cols-3 gap-6 lg:gap-8">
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
        </div>
      </section>

      {/* ═══════════════ WHAT YOU CAN DO TOGETHER ═══════════════ */}
      <section className="py-20 lg:py-28 bg-gradient-to-b from-white to-background">
        <div className="max-w-6xl mx-auto px-6">
          <div className="grid items-center gap-10 lg:gap-16 lg:grid-cols-2 mb-16">
            <div className="order-2 lg:order-1">
              <p className="text-cg-sage font-medium mb-3 tracking-wide uppercase text-sm">
                More than a phone call
              </p>
              <h2
                className="text-3xl sm:text-4xl text-foreground mb-4 leading-tight"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Do things together, not just talk
              </h2>
              <p className="text-gray-600 text-lg leading-relaxed">
                Small talk with a six-year-old runs out fast. A game or a story gives you
                something to share.
              </p>
            </div>
            <div className="order-1 lg:order-2 relative mx-auto w-full max-w-xl lg:max-w-none">
              <Image
                src="/images/marketing/cg_grandparents_together.jpg"
                alt="A grandfather and grandchild reading a story together on a tablet"
                width={1000}
                height={667}
                className="w-full h-auto rounded-3xl shadow-xl object-cover"
              />
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-6 lg:gap-8">
            {doTogether.map((d) => {
              const Icon = d.icon;
              return (
                <div
                  key={d.title}
                  className="bg-white rounded-2xl p-8 border border-gray-100 shadow-sm hover:shadow-md transition-all duration-300"
                >
                  <div
                    className="w-12 h-12 rounded-xl flex items-center justify-center mb-5"
                    style={{ backgroundColor: `${d.accent}15` }}
                  >
                    <Icon className="w-6 h-6" style={{ color: d.accent }} />
                  </div>
                  <h3
                    className="text-xl text-foreground mb-2"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    {d.title}
                  </h3>
                  <p className="text-gray-600 leading-relaxed text-[15px]">{d.body}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══════════════ SAFE & SIMPLE ═══════════════ */}
      <section className="py-20 lg:py-24 bg-white">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-14">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Safe for the kids. <span className="text-cg-sage">Simple for you.</span>
            </h2>
            <p className="text-gray-600 text-lg max-w-2xl mx-auto">
              The parents stay in control, which is what makes it easy for them to say yes.
            </p>
          </div>
          <div className="grid md:grid-cols-3 gap-6 lg:gap-8">
            {safeSimple.map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.title} className="bg-background rounded-2xl p-8 text-center">
                  <div className="w-14 h-14 bg-cg-sage/10 rounded-2xl flex items-center justify-center mx-auto mb-5">
                    <Icon className="w-7 h-7 text-cg-sage" />
                  </div>
                  <h3 className="font-bold text-foreground mb-2">{s.title}</h3>
                  <p className="text-gray-600 leading-relaxed text-[15px]">{s.body}</p>
                </div>
              );
            })}
          </div>

          {/* Mid-page CTA */}
          <div className="text-center mt-14">
            <a
              href="#early-adopter"
              className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-[#2E9577] hover:shadow-lg hover:shadow-cg-sage/20 text-base"
            >
              Get early access
              <ArrowDown className="w-4 h-4" />
            </a>
            <p className="mt-4 text-sm text-gray-600">{RISK_REVERSAL}</p>
          </div>
        </div>
      </section>

      {/* ═══════════════ EARLY ACCESS CTA ═══════════════ */}
      <section id="early-adopter" className="py-20 lg:py-28 bg-background scroll-mt-20">
        <div className="max-w-2xl mx-auto px-6">
          <div className="text-center mb-10">
            <p className="text-cg-amber font-medium mb-3 tracking-wide uppercase text-sm">
              Early access
            </p>
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Be ready when the parents say yes
            </h2>
            <p className="text-gray-600 text-lg">
              Join the list, then share this page with the kids&apos; parents. {RISK_REVERSAL}.
            </p>
          </div>
          <EarlyAdopterForm source="grandparents" />
        </div>
      </section>

      {/* ═══════════════ FAQ ═══════════════ */}
      <section className="py-20 lg:py-24 bg-white">
        <div className="max-w-3xl mx-auto px-6">
          <h2
            className="text-3xl sm:text-4xl text-foreground mb-12 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Questions families ask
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
              className="inline-flex items-center gap-2 bg-cg-sage text-white font-semibold px-8 py-4 rounded-xl transition-all duration-200 hover:bg-[#2E9577] hover:shadow-lg hover:shadow-cg-sage/20 text-base"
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
