'use client';

import Link from 'next/link';
import Image from 'next/image';
import { BrandIcon, type BrandIconName } from '@/components/brand/brand-icon';
import type { LucideIcon } from 'lucide-react';
import {
  UserPlus,
  Users,
  ArrowRight,
  Check,
  Shield,
} from 'lucide-react';
import { EARLY_ACCESS } from '@/lib/early-access';

/**
 * How It Works Page
 *
 * Problem → steps → objections → close. Copy follows docs/brand/COPY_PLAYBOOK.md.
 */

const steps: {
  number: string;
  brandIcon?: BrandIconName;
  icon?: LucideIcon;
  title: string;
  description: string;
  color: string;
  iconColor: string;
}[] = [
  {
    number: '01',
    icon: UserPlus,
    title: 'Join and add your kids',
    description: 'Sign up with your email. You can set everything up before the other parent joins.',
    color: 'from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5',
    iconColor: 'text-[var(--portal-primary)]',
  },
  {
    number: '02',
    brandIcon: 'agreement',
    title: 'Add your court order or agreement',
    description: 'Upload your order as a PDF or photo, or build an agreement step by step with ARIA’s help.',
    color: 'from-cg-amber/10 to-cg-amber/5',
    iconColor: 'text-cg-amber',
  },
  {
    number: '03',
    icon: Users,
    title: 'Invite the other parent',
    description: 'They get a secure link and see the same schedule you do. Invite them now or later.',
    color: 'from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5',
    iconColor: 'text-[var(--portal-primary)]',
  },
  {
    number: '04',
    brandIcon: 'aria',
    title: 'Message with a second look',
    description: 'ARIA, the message coach, reviews each message before it sends and suggests calmer wording. You decide what goes.',
    color: 'from-cg-amber/10 to-cg-amber/5',
    iconColor: 'text-cg-amber',
  },
  {
    number: '05',
    brandIcon: 'timebridge',
    title: 'The details follow your agreement',
    description: 'Handoffs, holidays and reminders fill in from it. Shared expenses split the way you agreed.',
    color: 'from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5',
    iconColor: 'text-[var(--portal-primary)]',
  },
];

const problems = [
  'You reread a text five times before you answer it.',
  'You’re not sure if Friday’s pickup is at 5 or 6.',
  'You paid for soccer, and you’re still waiting to be paid back.',
];

const benefits = [
  { icon: Check, text: 'Free to join' },
  { icon: Users, text: 'Start without the other parent' },
  { icon: Shield, text: 'Encrypted in transit and at rest' },
];

const objections = [
  {
    question: 'What if the other parent won’t join?',
    answer: 'Start on your own. Your schedule and expenses are ready when they accept the invite.',
  },
  {
    question: 'Is it private?',
    answer: 'Your information is encrypted in transit and at rest, and your data is never sold.',
  },
  {
    question: 'Can I use it in court?',
    answer: 'You can export your records as a PDF with a SHA-256 integrity check. Whether it’s accepted is up to the court.',
  },
];

const RISK_REVERSAL = EARLY_ACCESS.termsLine;

export function HowItWorksContent() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-background via-white to-[#F5F9F9]">
      {/* Hero */}
      <section className="pt-24 pb-16 sm:pt-32 sm:pb-24">
        <div className="max-w-6xl mx-auto px-6">
          <div className="grid items-center gap-10 lg:gap-14 lg:grid-cols-2">
            {/* Text */}
            <div className="text-center lg:text-left">
              <h1
                className="text-5xl sm:text-6xl lg:text-7xl font-serif text-foreground mb-6 leading-[1.05]"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Set it up once.{' '}
                <span className="text-cg-amber">Stop renegotiating.</span>
              </h1>
              <p className="text-xl sm:text-2xl text-gray-600 mb-8 max-w-2xl mx-auto lg:mx-0">
                Add your court order or agreement, and the schedule, reminders and expense splits follow from it.
                <span className="font-medium text-[var(--portal-primary)]"> You can start on your own and invite the other parent later.</span>
              </p>

              <div className="mb-3 flex justify-center lg:justify-start">
                <Link
                  href="/early-access"
                  className="group inline-flex items-center justify-center px-8 py-4 bg-[var(--portal-primary)] text-white font-semibold rounded-full hover:bg-cg-slate transition-all shadow-lg hover:shadow-xl hover:-translate-y-0.5"
                >
                  Get early access
                  <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" />
                </Link>
              </div>
              <p className="text-sm text-gray-500 mb-8">{RISK_REVERSAL}</p>

              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-6 text-sm text-gray-500">
                {benefits.map((benefit) => {
                  const Icon = benefit.icon;
                  return (
                    <span key={benefit.text} className="flex items-center gap-1.5">
                      <Icon className="h-4 w-4 text-[var(--portal-primary)]" />
                      {benefit.text}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Image */}
            <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
              <Image
                src="/images/marketing/cg_howitworks_phone.jpg"
                alt="A parent using the CommonGround app on a phone at home"
                width={1200}
                height={800}
                priority
                className="w-full h-auto rounded-3xl shadow-xl object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Problem */}
      <section className="pb-8 sm:pb-12">
        <div className="max-w-4xl mx-auto px-6">
          <h2
            className="text-3xl sm:text-4xl font-serif text-foreground mb-8 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Sound familiar?
          </h2>
          <ul className="grid gap-4 sm:grid-cols-3">
            {problems.map((problem) => (
              <li
                key={problem}
                className="bg-white rounded-3xl p-6 border-2 border-gray-100 shadow-lg text-lg text-gray-700"
              >
                {problem}
              </li>
            ))}
          </ul>
          <p className="mt-8 text-center text-lg text-gray-600 max-w-2xl mx-auto">
            Most of these fights are about things your agreement already settles. Here&apos;s how CommonGround keeps everyone to it.
          </p>
        </div>
      </section>

      {/* Steps */}
      <section className="py-16 sm:py-24">
        <div className="max-w-4xl mx-auto px-6">
          <h2
            className="text-3xl sm:text-4xl font-serif text-foreground mb-10 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            How it works, step by step
          </h2>
          <div className="space-y-8">
            {steps.map((step, index) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.number}
                  className="relative bg-white rounded-3xl p-8 border-2 border-gray-100 shadow-lg hover:shadow-xl hover:border-[var(--portal-primary)]/20 transition-all duration-300 group"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-6">
                    {/* Number & Icon */}
                    <div className="flex items-center gap-4">
                      <span
                        className="text-6xl font-serif text-[var(--portal-primary)]/75 group-hover:text-[var(--portal-primary)] transition-colors"
                        style={{ fontFamily: 'var(--font-serif)' }}
                        aria-hidden="true"
                      >
                        {step.number}
                      </span>
                      <div className={`h-16 w-16 rounded-2xl bg-gradient-to-br ${step.color} flex items-center justify-center shadow-md group-hover:scale-110 transition-transform`}>
                        {step.brandIcon ? (
                          <BrandIcon name={step.brandIcon} size={32} />
                        ) : Icon ? (
                          <Icon className={`h-8 w-8 ${step.iconColor}`} />
                        ) : null}
                      </div>
                    </div>

                    {/* Content */}
                    <div className="flex-1">
                      <h3
                        className="text-2xl font-semibold text-foreground mb-2"
                        style={{ fontFamily: 'var(--font-serif)' }}
                      >
                        {step.title}
                      </h3>
                      <p className="text-gray-600 text-lg">
                        {step.description}
                      </p>
                    </div>
                  </div>

                  {/* Connector */}
                  {index < steps.length - 1 && (
                    <div className="hidden sm:block absolute -bottom-8 left-[4.5rem] w-0.5 h-8 bg-gradient-to-b from-gray-200 to-transparent" />
                  )}
                </div>
              );
            })}
          </div>

          {/* Mid-page CTA */}
          <div className="mt-12 text-center">
            <Link
              href="/early-access"
              className="group inline-flex items-center justify-center px-8 py-4 bg-[var(--portal-primary)] text-white font-semibold rounded-full hover:bg-cg-slate transition-all shadow-lg hover:shadow-xl hover:-translate-y-0.5"
            >
              Get early access
              <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" />
            </Link>
            <p className="mt-3 text-sm text-gray-500">{RISK_REVERSAL}</p>
            <p className="mt-3 text-sm text-gray-600">
              Want to see it first?{' '}
              <Link href="/aria" className="text-[var(--portal-primary)] font-medium hover:underline">
                Try the ARIA demo
              </Link>
            </p>
          </div>
        </div>
      </section>

      {/* Objections */}
      <section className="pb-16 sm:pb-24">
        <div className="max-w-5xl mx-auto px-6">
          <h2
            className="text-3xl sm:text-4xl font-serif text-foreground mb-10 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Before you ask
          </h2>
          <div className="grid gap-6 md:grid-cols-3">
            {objections.map((item) => (
              <div key={item.question} className="bg-white rounded-3xl p-6 border-2 border-gray-100 shadow-lg">
                <h3
                  className="text-xl font-semibold text-foreground mb-2"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  {item.question}
                </h3>
                <p className="text-gray-600">{item.answer}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 sm:py-28 bg-gradient-to-br from-[var(--portal-primary)] to-cg-slate text-white">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <h2
            className="text-4xl sm:text-5xl font-serif mb-6 text-balance"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Get the schedule out of your text thread
          </h2>
          <p className="text-xl text-white/80 mb-10 max-w-2xl mx-auto">
            Join early access for free. Set things up on your own, and invite the other parent when you&apos;re ready.
          </p>
          <Link
            href="/early-access"
            className="inline-flex items-center justify-center px-10 py-5 bg-cg-amber text-white font-bold text-lg rounded-full hover:bg-[#E0951A] transition-all shadow-2xl hover:-translate-y-1 group"
          >
            Get early access
            <ArrowRight className="ml-2 h-6 w-6 group-hover:translate-x-2 transition-transform" />
          </Link>
          <p className="text-sm text-white/80 mt-6">
            {RISK_REVERSAL}
          </p>
        </div>
      </section>
    </div>
  );
}
