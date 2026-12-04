'use client';

import Link from 'next/link';
import {
  Shield,
  Lock,
  Eye,
  KeyRound,
  FileCheck,
  Ban,
  ArrowRight,
  Check,
} from 'lucide-react';

/**
 * Security Page
 *
 * Reader: a parent worried about who can see their messages and records.
 * Concrete mechanisms only — no "bank-level" / "military-grade" adjectives,
 * no uptime or backup promises we can't point to.
 */

const securityFeatures = [
  {
    icon: Lock,
    title: 'Encrypted in transit and at rest',
    description:
      'Every connection uses HTTPS (TLS). Our hosting providers encrypt the database, files and backups at rest, and sensitive child details get extra field-level encryption.',
  },
  {
    icon: Eye,
    title: 'You choose who sees your case',
    description:
      'An attorney, mediator or GAL sees your case only after you invite them or approve their request.',
  },
  {
    icon: KeyRound,
    title: 'Two-step sign-in',
    description:
      'Add an authenticator app so a password alone can’t open your account.',
  },
  {
    icon: FileCheck,
    title: 'Messages can’t be deleted',
    description:
      'Nothing either parent sends can be deleted later. Every message is timestamped.',
  },
  {
    icon: Shield,
    title: 'Court-ready exports',
    description:
      'PDF exports carry a SHA-256 integrity check, so anyone can confirm the file hasn’t changed.',
  },
  {
    icon: Ban,
    title: 'Never sold, never used for ads',
    description:
      'We don’t sell your data, and we don’t use it to target advertising.',
  },
];

const commitments = [
  'We never sell your data',
  'We never use it for advertising',
  'You can download your account data anytime',
  'You can delete your account anytime',
];

const questions = [
  {
    q: 'Can the other parent delete or change messages?',
    a: 'No. Neither parent can delete a message after it’s sent, and every message is timestamped.',
  },
  {
    q: 'Can I use the record in court?',
    a: 'You can export messages, handoffs and payments as a PDF with a SHA-256 integrity check. The court decides what it admits.',
  },
  {
    q: 'What if the other parent won’t join?',
    a: 'You can start alone, set up your schedule and records, and invite the other parent later.',
  },
];

export function SecurityContent() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-cg-sand via-white to-cg-mist">
      {/* Hero */}
      <section className="pt-24 pb-16 sm:pt-32 sm:pb-24">
        <div className="max-w-5xl mx-auto px-6 text-center">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-gradient-to-br from-cg-sage/10 to-cg-sage/5 rounded-3xl mb-8 shadow-lg">
            <Shield className="w-10 h-10 text-cg-sage" />
          </div>
          <h1
            className="text-5xl sm:text-6xl lg:text-7xl font-serif text-foreground mb-6 leading-[1.05]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Worried who could see{' '}
            <span className="text-cg-amber">your family&apos;s messages?</span>
          </h1>
          <p className="text-xl sm:text-2xl text-gray-600 mb-10 max-w-2xl mx-auto">
            Your messages, schedule and records are encrypted and never sold. You decide which
            professionals can see your case.
          </p>
          <div className="flex flex-col items-center gap-3">
            <Link
              href="/early-access"
              className="inline-flex items-center justify-center px-10 py-5 bg-cg-sage text-white font-bold text-lg rounded-full hover:bg-cg-sage-dark transition-all shadow-lg group"
            >
              Get early access
              <ArrowRight className="ml-2 h-6 w-6 group-hover:translate-x-1 transition-transform" />
            </Link>
            <p className="text-sm text-gray-500">
              Free to join &middot; No card &middot; 30% off paid plans for 3 years
            </p>
          </div>
        </div>
      </section>

      {/* Security Features */}
      <section className="py-16 sm:py-24 bg-white">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-16">
            <h2
              className="text-3xl sm:text-4xl font-serif text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              What protects your family&apos;s information
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              Specific safeguards you can check, not slogans.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {securityFeatures.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="bg-gradient-to-br from-cg-mist to-white rounded-3xl p-8 border-2 border-cg-sage/10 hover:border-cg-sage/30 transition-all hover:shadow-lg group"
                >
                  <div className="h-14 w-14 rounded-2xl bg-cg-sage/10 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                    <Icon className="h-7 w-7 text-cg-sage" />
                  </div>
                  <h3
                    className="text-xl font-semibold text-foreground mb-3"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    {feature.title}
                  </h3>
                  <p className="text-gray-600">{feature.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Our Commitment */}
      <section className="py-16 sm:py-24">
        <div className="max-w-6xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <h2
                className="text-3xl sm:text-4xl font-serif text-foreground mb-6"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Your information <span className="text-cg-amber">isn&apos;t for sale</span>
              </h2>
              <p className="text-lg text-gray-600 mb-8">
                We share data only with the services that run CommonGround, such as payments and
                video calls, as described in our Privacy Policy.
              </p>
              <ul className="space-y-4">
                {commitments.map((item) => (
                  <li key={item} className="flex items-center gap-3">
                    <div className="w-6 h-6 rounded-full bg-cg-sage/10 flex items-center justify-center">
                      <Check className="w-4 h-4 text-cg-sage" />
                    </div>
                    <span className="text-foreground font-medium">{item}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-6 text-sm text-gray-500">
                Deleting your account clears your personal details. Messages you already sent stay in
                the shared record, so the other parent&apos;s history stays complete.
              </p>
            </div>

            <div className="bg-gradient-to-br from-cg-sage to-cg-slate rounded-3xl p-8 text-white">
              <div className="flex items-center gap-3 mb-6">
                <Lock className="w-8 h-8" />
                <span
                  className="text-2xl font-semibold"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  The specifics
                </span>
              </div>
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4 border-b border-white/20 pb-3">
                  <span className="text-white/70">Encryption in transit</span>
                  <span className="font-semibold text-right">TLS (HTTPS)</span>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-white/20 pb-3">
                  <span className="text-white/70">Encryption at rest</span>
                  <span className="font-semibold text-right">By our hosting providers</span>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-white/20 pb-3">
                  <span className="text-white/70">Export integrity</span>
                  <span className="font-semibold text-right">SHA-256 check</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-white/70">Sign-in</span>
                  <span className="font-semibold text-right">Optional two-step</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Questions near the CTA */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-3xl mx-auto px-6">
          <h2
            className="text-3xl sm:text-4xl font-serif text-foreground mb-10 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Questions parents ask
          </h2>
          <div className="space-y-6">
            {questions.map((item) => (
              <div key={item.q} className="border-b border-gray-100 pb-6 last:border-0">
                <h3 className="text-lg font-semibold text-foreground mb-2">{item.q}</h3>
                <p className="text-gray-600">{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 sm:py-28 bg-gradient-to-br from-cg-sage to-cg-slate text-white">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <h2
            className="text-4xl sm:text-5xl font-serif mb-6"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Keep your family&apos;s record safe from day one
          </h2>
          <p className="text-xl text-white/80 mb-10 max-w-2xl mx-auto">
            Join early access for free. No card needed, and 30% off any paid plan for 3 years.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link
              href="/early-access"
              className="inline-flex items-center justify-center px-10 py-5 bg-cg-amber text-white font-bold text-lg rounded-full hover:bg-[#c26647] transition-all shadow-2xl hover:-translate-y-1 group"
            >
              Get early access
              <ArrowRight className="ml-2 h-6 w-6 group-hover:translate-x-2 transition-transform" />
            </Link>
            <Link
              href="/legal/privacy"
              className="inline-flex items-center justify-center px-10 py-5 bg-white/10 text-white font-bold text-lg rounded-full hover:bg-white/20 transition-all border-2 border-white/30"
            >
              Read the privacy policy
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
