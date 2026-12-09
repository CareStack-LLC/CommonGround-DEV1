import { Metadata } from 'next';
import Link from 'next/link';
import {
  Check,
  ArrowRight,
  Users,
  Building2,
  Scale,
  FileText,
  Shield,
  Clock,
  Zap,
  HeadphonesIcon,
} from 'lucide-react';
import { FaqJsonLd } from '@/components/marketing';

export const metadata: Metadata = {
  title: 'Pricing for Family Law Professionals | CommonGround',
  description: 'Stop rebuilding cases from screenshots. Review invited co-parenting cases free; practice plans add AI intake, court-order OCR and reports.',
};

/**
 * Professional Pricing Page
 *
 * Free-to-practice model: reviewing a client case is always free.
 * Paid tiers sell practice tools (AI intake, OCR, included reports) and
 * growth (featured directory placement, firm management).
 */

const professionalPlans = [
  {
    name: 'Starter',
    price: 'Free',
    period: 'forever',
    tagline: 'Up to 3 active cases',
    description: 'For when a parent invites you onto their case and you need to see the record.',
    features: [
      'Read access to invited cases',
      'Case timeline & communications view',
      'Compliance & exchange metrics',
      'Secure client messaging',
      'Directory listing',
      'Detailed case reports, pay per report',
    ],
    cta: 'Create free account',
    ctaLink: '/register?redirect=/professional/onboarding',
  },
  {
    name: 'Solo',
    price: '$49',
    period: '/month',
    tagline: 'Up to 15 active cases',
    description: 'For independent attorneys, mediators and GALs who want intake and reports in one place.',
    features: [
      'Everything in Starter',
      'ARIA-assisted client intake',
      'Court-order OCR & field locking',
      'Compliance reports included',
      'Call logging',
      'Enhanced directory profile',
    ],
    cta: 'Start 14-Day Trial',
    ctaLink: '/register?redirect=/professional/onboarding',
  },
  {
    name: 'Firm',
    price: '$249',
    period: '/month',
    tagline: '50 cases · 5 team members',
    description: 'For teams sharing a caseload who want parents to find them where they search.',
    highlighted: true,
    badge: 'Best for teams',
    features: [
      'Everything in Solo',
      'Firm management & case queue',
      'Firm templates & analytics',
      'Featured directory placement',
      'Bulk actions & exports',
      'Priority support',
    ],
    cta: 'Start 14-Day Trial',
    ctaLink: '/register?redirect=/professional/onboarding',
  },
  {
    name: 'Enterprise',
    price: 'Custom',
    period: '',
    tagline: 'Unlimited cases & seats',
    description: 'For large firms, court programs and organizations with high case volume.',
    features: [
      'Everything in Firm',
      'Unlimited cases & team members',
      'API access',
      'Custom integrations',
      'White-label options',
      'Dedicated account manager',
    ],
    cta: 'Contact sales',
    ctaLink: '/help/contact?type=enterprise',
  },
];

const reportProducts = [
  { name: 'Court Investigation Package', price: '$149', description: 'Messages, schedule and handoffs, reviewed together in one package.' },
  { name: 'Custody Compliance Report', price: '$99', description: 'Agreement adherence, schedule compliance and handoff history.' },
  { name: 'Communication Analysis Report', price: '$79', description: 'Message patterns, tone trends, and ARIA intervention history.' },
  { name: 'Financial Compliance Report', price: '$79', description: 'Expense reimbursements and obligation payments, with the full record behind them.' },
];

const roles = [
  {
    icon: Scale,
    title: 'Attorneys',
    description: 'See messages, handoffs and payments in one timestamped record, not a box of screenshots.',
  },
  {
    icon: Users,
    title: 'Guardians ad Litem',
    description: 'Read-only access to messages, schedules and compliance, so you can focus on the children.',
  },
  {
    icon: Building2,
    title: 'Mediators',
    description: 'Walk into a session with the agreement drafts and message history already in front of you.',
  },
  {
    icon: FileText,
    title: 'Custody Evaluators',
    description: 'Review the message record and compliance data behind your recommendation.',
  },
];

const benefits = [
  {
    icon: Clock,
    title: 'Less time sorting',
    description: 'Clients arrive with an organized record instead of printed emails and screenshots.',
  },
  {
    icon: Shield,
    title: 'Records anyone can check',
    description: 'Every export carries a SHA-256 integrity check, so anyone can confirm the file hasn\'t changed.',
  },
  {
    icon: Zap,
    title: 'Get found by parents',
    description: 'Parents looking for help find you in the directory and can request your firm in one click.',
  },
  {
    icon: HeadphonesIcon,
    title: 'Priority support',
    description: 'On Firm and above, complex questions and integration needs go to the front of the line.',
  },
];

const faqs = [
  {
    question: 'Is professional access really free?',
    answer: 'Yes. Reviewing cases clients invite you to — timeline, communications, schedules, and compliance metrics — is free forever, for up to 3 active cases. Paid plans add practice tools like AI-assisted intake, court-order OCR, included reports, higher case limits, and featured directory placement.',
  },
  {
    question: 'What access do I get to client cases?',
    answer: 'Read-only access to cases where parents granted it, scoped to what they allow and fully audit-logged. That covers messages, agreement drafts, schedules, finances and compliance. You can view, message and export, but never change the record.',
  },
  {
    question: 'How do detailed case reports work?',
    answer: 'Every report is timestamped, SHA-256 hashed and signed, with a public verification number anyone, including opposing counsel or the court, can check. On Starter you buy reports one at a time ($79–$149). Solo and above include compliance reports.',
  },
  {
    question: 'How does the directory bring me clients?',
    answer: 'Parents on CommonGround browse the professional directory when they need an attorney, mediator, or evaluator, and can request to connect with your firm in one click. Every plan includes a listing; Firm plans and above get featured placement.',
  },
  {
    question: 'Do my clients have to pay for me to access their case?',
    answer: 'No. Clients on any plan — including the free plan — can grant you access to their case. Your clients choose their own plans based on the features they want.',
  },
  {
    question: 'How does billing work?',
    answer: 'Paid plans are billed monthly or annually (annual gets 2 months free) and include a 14-day free trial. Cancel anytime — your free Starter access and directory listing remain.',
  },
  {
    question: 'Do you offer bar association or nonprofit discounts?',
    answer: 'Ask us. Contact our team and we\'ll tell you what\'s available for your bar association or organization.',
  },
  {
    question: 'Can I white-label CommonGround for my firm?',
    answer: 'White-label options are part of the Enterprise plan. Contact sales to talk through what your firm needs.',
  },
];

export default function ProfessionalPricingPage() {
  return (
    <div className="bg-background">
      {/* FAQPage structured data — paired with the visible FAQ below */}
      <FaqJsonLd items={faqs} />
      {/* Hero Section */}
      <section className="relative py-20 lg:py-28 overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 right-[10%] w-64 h-64 rounded-full bg-cg-sage/5 blur-3xl" />
          <div className="absolute bottom-20 left-[5%] w-48 h-48 rounded-full bg-cg-amber/5 blur-3xl" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl mx-auto text-center">
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-cg-sage-subtle rounded-full mb-6">
              <Users className="w-4 h-4 text-cg-sage" />
              <span className="text-sm font-medium text-cg-sage">For family law professionals</span>
            </div>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-semibold text-foreground mb-6">
              Stop rebuilding your client&apos;s case <span className="text-cg-sage">from screenshots.</span>
            </h1>
            <p className="text-xl text-muted-foreground mb-8">
              When a parent invites you, you see their messages, handoffs and payments in one timestamped record, free. Upgrade when you want intake, reports and directory placement.
            </p>
            <Link
              href="/register?redirect=/professional/onboarding"
              className="inline-flex items-center justify-center gap-2 bg-cg-sage text-white font-medium px-8 py-4 rounded-full text-lg transition-all duration-300 hover:bg-cg-sage-light hover:shadow-xl hover:-translate-y-1"
            >
              Create free account
              <ArrowRight className="w-5 h-5" />
            </Link>
            <p className="mt-3 text-sm text-muted-foreground">
              Free for up to 3 active cases &middot; No card &middot; Cancel paid plans anytime
            </p>
            <p className="mt-6 text-sm text-muted-foreground">
              Looking for parent pricing?{' '}
              <Link href="/pricing" className="text-cg-sage underline hover:text-cg-sage-dark">
                See plans for parents
              </Link>
            </p>
          </div>
        </div>
      </section>

      {/* Role Cards */}
      <section className="py-12 -mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {roles.map((role) => {
              const Icon = role.icon;
              return (
                <div
                  key={role.title}
                  className="bg-card rounded-xl p-6 border border-border/50"
                >
                  <Icon className="w-8 h-8 text-cg-sage mb-3" />
                  <h3 className="font-semibold text-foreground mb-2">{role.title}</h3>
                  <p className="text-sm text-muted-foreground">{role.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pricing Cards */}
      <section className="py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-semibold text-foreground mb-4">
              Plans for your practice
            </h2>
            <p className="text-muted-foreground">
              Start free. Upgrade when your caseload, or your client pipeline, needs more.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-8 max-w-7xl mx-auto">
            {professionalPlans.map((plan) => (
              <div
                key={plan.name}
                className={`relative bg-card rounded-2xl border ${
                  plan.highlighted
                    ? 'border-cg-sage shadow-xl lg:scale-105'
                    : 'border-border/50'
                } p-8 flex flex-col`}
              >
                {plan.badge && (
                  <div className="absolute -top-4 left-1/2 -translate-x-1/2">
                    <span className="bg-cg-sage text-white text-sm font-medium px-4 py-1 rounded-full">
                      {plan.badge}
                    </span>
                  </div>
                )}

                <div className="text-center mb-6">
                  <h2 className="text-2xl font-semibold text-foreground mb-2">
                    {plan.name}
                  </h2>
                  <div className="flex items-baseline justify-center gap-1">
                    <span className="text-4xl font-bold text-foreground">{plan.price}</span>
                    <span className="text-muted-foreground">{plan.period}</span>
                  </div>
                  <div className="text-cg-sage font-medium mt-1">
                    {plan.tagline}
                  </div>
                  <p className="text-sm text-muted-foreground mt-3">
                    {plan.description}
                  </p>
                </div>

                <ul className="space-y-3 mb-8 flex-1">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-3">
                      <Check className="w-5 h-5 text-cg-sage flex-shrink-0 mt-0.5" />
                      <span className="text-foreground">{feature}</span>
                    </li>
                  ))}
                </ul>

                <Link
                  href={plan.ctaLink}
                  className={`w-full py-3 px-6 rounded-full font-medium text-center transition-all duration-200 ${
                    plan.highlighted
                      ? 'bg-cg-sage text-white hover:bg-cg-sage-light hover:shadow-lg'
                      : 'border-2 border-cg-sage text-cg-sage hover:bg-cg-sage hover:text-white'
                  }`}
                >
                  {plan.cta}
                </Link>
              </div>
            ))}
          </div>

          <p className="text-center text-sm text-muted-foreground mt-8">
            Paid plans include a 14-day free trial. Annual billing gets 2 months free. Cancel anytime.
            <br />
            Growing past 5 seats? Mid-Size ($599/mo) covers 150 cases and 15 team members —{' '}
            <Link href="/help/contact?type=professional" className="text-cg-sage underline hover:text-cg-sage-dark">
              talk to us
            </Link>
            .
          </p>
        </div>
      </section>

      {/* Detailed Case Reports, à la carte */}
      <section className="py-20 bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-semibold text-foreground mb-4">
              Detailed case reports, on demand
            </h2>
            <p className="text-muted-foreground max-w-2xl mx-auto">
              Every report is timestamped, SHA-256 hashed and signed, with a public verification number
              the court can check. Buy them one at a time on Starter, or get compliance reports with Solo and above.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6 max-w-6xl mx-auto">
            {reportProducts.map((report) => (
              <div key={report.name} className="bg-background rounded-xl p-6 border border-border/50 flex flex-col">
                <FileText className="w-8 h-8 text-cg-sage mb-3" />
                <h3 className="font-semibold text-foreground mb-1">{report.name}</h3>
                <div className="text-2xl font-bold text-foreground mb-2">{report.price}</div>
                <p className="text-sm text-muted-foreground flex-1">{report.description}</p>
              </div>
            ))}
          </div>

          <p className="text-center text-sm text-muted-foreground mt-8">
            Need it fast? Rush delivery (48h) +$50 · Urgent delivery (24h) +$100.
          </p>
        </div>
      </section>

      {/* Benefits */}
      <section className="py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-semibold text-foreground mb-4">
              What changes for your practice
            </h2>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
            {benefits.map((benefit) => {
              const Icon = benefit.icon;
              return (
                <div key={benefit.title} className="text-center">
                  <div className="w-14 h-14 bg-cg-sage-subtle rounded-xl flex items-center justify-center mx-auto mb-4">
                    <Icon className="w-7 h-7 text-cg-sage" />
                  </div>
                  <h3 className="font-semibold text-foreground mb-2">{benefit.title}</h3>
                  <p className="text-sm text-muted-foreground">{benefit.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="py-20 bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-3xl font-semibold text-foreground mb-4">
                How it works
              </h2>
            </div>

            <div className="space-y-8">
              <div className="flex gap-6">
                <div className="w-10 h-10 bg-cg-sage rounded-full flex items-center justify-center text-white font-semibold flex-shrink-0">
                  1
                </div>
                <div>
                  <h3 className="font-semibold text-foreground mb-1">Create your free account</h3>
                  <p className="text-muted-foreground">
                    Sign up in minutes and get listed in the professional directory. No credit card, no install.
                  </p>
                </div>
              </div>

              <div className="flex gap-6">
                <div className="w-10 h-10 bg-cg-sage rounded-full flex items-center justify-center text-white font-semibold flex-shrink-0">
                  2
                </div>
                <div>
                  <h3 className="font-semibold text-foreground mb-1">Get connected to cases</h3>
                  <p className="text-muted-foreground">
                    A client invites you by email, or a parent finds your firm in the directory and requests you in one click.
                  </p>
                </div>
              </div>

              <div className="flex gap-6">
                <div className="w-10 h-10 bg-cg-sage rounded-full flex items-center justify-center text-white font-semibold flex-shrink-0">
                  3
                </div>
                <div>
                  <h3 className="font-semibold text-foreground mb-1">Review with consent</h3>
                  <p className="text-muted-foreground">
                    Parents approve your access with scoped permissions. Every view is logged in an audit trail.
                  </p>
                </div>
              </div>

              <div className="flex gap-6">
                <div className="w-10 h-10 bg-cg-sage rounded-full flex items-center justify-center text-white font-semibold flex-shrink-0">
                  4
                </div>
                <div>
                  <h3 className="font-semibold text-foreground mb-1">Export organized records</h3>
                  <p className="text-muted-foreground">
                    Generate reports with a SHA-256 integrity check, per report on Starter or included with Solo and above.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section className="py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-semibold text-foreground mb-4">
              Questions professionals ask
            </h2>
          </div>

          <div className="max-w-3xl mx-auto space-y-4">
            {faqs.map((faq, index) => (
              <details
                key={index}
                className="group bg-card rounded-xl border border-border/50 overflow-hidden"
              >
                <summary className="flex items-center justify-between p-6 cursor-pointer list-none">
                  <span className="font-medium text-foreground">{faq.question}</span>
                  <span aria-hidden="true" className="text-muted-foreground group-open:rotate-180 transition-transform">
                    ▼
                  </span>
                </summary>
                <div className="px-6 pb-6 text-muted-foreground">
                  {faq.answer}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-20 bg-gradient-to-br from-cg-sage-subtle to-cg-slate-subtle">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-3xl sm:text-4xl font-semibold text-foreground mb-6">
            Open your next case to a clean record
          </h2>
          <p className="text-lg text-muted-foreground mb-10 max-w-xl mx-auto">
            Create your free professional account. Free for up to 3 active cases, no card needed.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link
              href="/register?redirect=/professional/onboarding"
              className="inline-flex items-center justify-center gap-2 bg-cg-sage text-white font-medium px-8 py-4 rounded-full text-lg transition-all duration-300 hover:bg-cg-sage-light hover:shadow-xl hover:-translate-y-1"
            >
              Create free account
              <ArrowRight className="w-5 h-5" />
            </Link>
            <Link
              href="/help/contact?type=professional"
              className="inline-flex items-center justify-center gap-2 border-2 border-cg-sage text-cg-sage font-medium px-8 py-4 rounded-full text-lg transition-all duration-300 hover:bg-cg-sage hover:text-white"
            >
              Talk to our team
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
