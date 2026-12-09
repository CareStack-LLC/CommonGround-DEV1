import { Metadata } from 'next';
import Link from 'next/link';
import { BrandIcon, type BrandIconName } from '@/components/brand/brand-icon';
import type { LucideIcon } from 'lucide-react';
import {
  Shield,
  Clock,
  Lock,
  Heart,
  Phone,
  ArrowRight,
  Check,
  Users,
  AlertTriangle,
  Eye,
} from 'lucide-react';
import { EARLY_ACCESS } from '@/lib/early-access';

export const metadata: Metadata = {
  title: 'Dreading handoffs? Check in without talking | CommonGround',
  description:
    'Hand off the kids with one-tap GPS check-in at an agreed spot. No conversation needed, and every handoff is timestamped for an organized record you can export.',
  keywords: 'custody handoff app, safe custody exchange, GPS check-in handoff, no contact co-parenting, custody documentation',
  alternates: { canonical: '/safe-handoff' },
};

/**
 * Safe Handoff Landing Page
 *
 * Reader: a parent who dreads handoffs or needs distance from the other
 * parent. Lead with that, then one-tap GPS check-in, in-app messaging and
 * organized records you can export, plus the nonprofit grant-code path.
 */

const RISK_REVERSAL = EARLY_ACCESS.termsLine;

const problems = [
  'You rehearse what to say in the car before every handoff.',
  'A two-minute exchange turns into an argument in front of the kids.',
  'Later, nobody agrees on who was late, or whether they showed up at all.',
];

const safetyFeatures: {
  brandIcon?: BrandIconName;
  icon?: LucideIcon;
  title: string;
  description: string;
}[] = [
  {
    brandIcon: 'exchange',
    title: 'One-tap GPS check-in',
    description: 'Tap once at the handoff spot. The time and place are recorded, with no need to see or speak to anyone.',
  },
  {
    brandIcon: 'aria',
    title: 'Messages reviewed before they send',
    description: 'Plan handoffs in writing. ARIA suggests calmer wording and blocks threats.',
  },
  {
    icon: Eye,
    title: 'Honest about what’s verified',
    description: 'A check-in without location is marked unverified, so the record says exactly what happened.',
  },
  {
    brandIcon: 'export',
    title: 'Record exports',
    description: 'Export handoffs and messages by date, with a SHA-256 integrity check.',
  },
  {
    icon: Clock,
    title: 'Late and missed handoffs, recorded',
    description: 'Every check-in time is kept, so a late or missed handoff shows up as a fact, not an argument.',
  },
  {
    icon: Lock,
    title: 'Meet somewhere public',
    description: 'Set the handoff spot to a neutral public place, like a library or a police station parking lot.',
  },
];

const howItWorks = [
  {
    step: 1,
    title: 'Set the time and place',
    description: 'Import your court order or build an agreement. Handoffs and reminders (24 hours and 2 hours before) follow from it.',
  },
  {
    step: 2,
    title: 'Check in with one tap',
    description: 'At the handoff spot, each parent taps to check in. GPS check-in records when and where. QR check-in works too.',
  },
  {
    step: 3,
    title: 'The record keeps itself',
    description: 'Each handoff is saved with its time, place and check-in status. Export it when you need it.',
  },
];

const crisisResources = [
  {
    name: 'National Domestic Violence Hotline',
    number: '1-800-799-7233',
    description: 'Available 24/7, confidential support',
  },
  {
    name: 'Crisis Text Line',
    number: 'Text HOME to 741741',
    description: 'Free 24/7 crisis counseling via text',
  },
  {
    name: 'Love Is Respect (Youth)',
    number: '1-866-331-9474',
    description: 'For young adults experiencing abuse',
  },
];

const partnerBenefits = [
  'Grant codes that unlock a paid plan for free',
  'For DV shelters, advocacy groups and legal aid',
  'A simple way to hand codes to the families you serve',
];

export default function SafeHandoffPage() {
  return (
    <div className="bg-background">
      {/* Hero Section */}
      <section className="relative py-20 lg:py-28 overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 right-[10%] w-64 h-64 rounded-full bg-cg-sage/5 blur-3xl" />
          <div className="absolute bottom-20 left-[5%] w-48 h-48 rounded-full bg-cg-amber/5 blur-3xl" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <div className="inline-flex items-center gap-2 px-4 py-2 bg-cg-sage-subtle rounded-full mb-6">
                <Shield className="w-4 h-4 text-cg-sage" />
                <span className="text-sm font-medium text-cg-sage">
                  Safety-first design
                </span>
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-semibold text-foreground mb-6">
                Dreading every handoff?{' '}
                <span className="text-cg-sage">Hand off the kids without a conversation.</span>
              </h1>
              <p className="text-xl text-muted-foreground mb-6">
                Each parent taps once at the agreed spot. Silent handoff with one-tap
                GPS check-in records the time and place, so there&apos;s a clear record
                without a word exchanged.
              </p>
              <div className="flex flex-col sm:flex-row gap-4">
                <Link
                  href="/early-access"
                  className="inline-flex items-center justify-center gap-2 bg-cg-sage text-white font-medium px-8 py-4 rounded-full text-lg transition-all duration-300 hover:bg-cg-sage-light hover:shadow-xl hover:-translate-y-1"
                >
                  Get early access
                  <ArrowRight className="w-5 h-5" />
                </Link>
                <Link
                  href="#grant-code"
                  className="inline-flex items-center justify-center gap-2 text-cg-sage font-medium px-4 py-4 text-lg underline-offset-4 hover:underline"
                >
                  Have a grant code?
                </Link>
              </div>
              <p className="mt-4 text-sm text-muted-foreground">{RISK_REVERSAL}</p>
            </div>

            {/* Crisis Resources Sidebar */}
            <div className="bg-card rounded-2xl border border-border p-6 lg:p-8">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-10 h-10 bg-cg-sage-subtle rounded-lg flex items-center justify-center">
                  <Phone className="w-5 h-5 text-cg-sage" />
                </div>
                <div>
                  <h3 className="font-semibold text-foreground">Need help now?</h3>
                  <p className="text-sm text-muted-foreground">These resources are free and confidential</p>
                </div>
              </div>
              <div className="space-y-4">
                {crisisResources.map((resource) => (
                  <div key={resource.name} className="p-4 bg-background rounded-lg border border-border/50">
                    <div className="font-medium text-foreground">{resource.name}</div>
                    <div className="text-lg font-semibold text-cg-sage">
                      {resource.number}
                    </div>
                    <div className="text-sm text-muted-foreground">{resource.description}</div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-4">
                If you are in immediate danger, call 911.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Problem */}
      <section className="py-16 bg-card">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-semibold text-foreground mb-8 text-center">
            The handoff shouldn&apos;t be the hardest part of the week
          </h2>
          <ul className="space-y-4">
            {problems.map((p) => (
              <li key={p} className="bg-background rounded-xl p-5 border border-border/50 text-lg text-foreground">
                {p}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Safety Features */}
      <section className="py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-semibold text-foreground mb-4">
              What makes a handoff calmer
            </h2>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              Fewer words, fewer surprises, and a record you can trust.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {safetyFeatures.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="bg-background rounded-xl p-6 border border-border/50 hover:border-cg-sage/30 transition-colors"
                >
                  <div className="w-12 h-12 bg-cg-sage-subtle rounded-xl flex items-center justify-center mb-4">
                    {feature.brandIcon ? (
                      <BrandIcon name={feature.brandIcon} size={24} />
                    ) : Icon ? (
                      <Icon className="w-6 h-6 text-cg-sage" />
                    ) : null}
                  </div>
                  <h3 className="font-semibold text-foreground mb-2">{feature.title}</h3>
                  <p className="text-sm text-muted-foreground">{feature.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="py-20 bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-semibold text-foreground mb-4">
              How silent handoff works
            </h2>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              One-tap GPS check-in, no conversation, every handoff recorded.
            </p>
          </div>

          <div className="max-w-4xl mx-auto">
            <div className="grid gap-8">
              {howItWorks.map((step) => (
                <div key={step.step} className="flex gap-6 items-start">
                  <div className="w-12 h-12 bg-cg-sage rounded-full flex items-center justify-center text-white font-bold flex-shrink-0">
                    {step.step}
                  </div>
                  <div>
                    <h3 className="text-xl font-semibold text-foreground mb-2">{step.title}</h3>
                    <p className="text-muted-foreground">{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Mid-page CTA */}
      <section className="py-16">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-2xl sm:text-3xl font-semibold text-foreground mb-6">
            Make your next handoff a quiet one
          </h2>
          <Link
            href="/early-access"
            className="inline-flex items-center justify-center gap-2 bg-cg-sage text-white font-medium px-8 py-4 rounded-full text-lg transition-all duration-300 hover:bg-cg-sage-light hover:shadow-xl hover:-translate-y-1"
          >
            Get early access
            <ArrowRight className="w-5 h-5" />
          </Link>
          <p className="mt-4 text-sm text-muted-foreground">{RISK_REVERSAL}</p>
        </div>
      </section>

      {/* Grant Code Section */}
      <section id="grant-code" className="py-20 bg-gradient-to-br from-cg-sage-subtle to-cg-slate-subtle">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <div className="inline-flex items-center gap-2 px-4 py-2 bg-cg-sage/20 rounded-full mb-6">
                <Heart className="w-4 h-4 text-cg-sage" />
                <span className="text-sm font-medium text-cg-sage">
                  Nonprofit partner program
                </span>
              </div>
              <h2 className="text-3xl sm:text-4xl font-semibold text-foreground mb-6">
                Got a grant code? Use CommonGround free
              </h2>
              <p className="text-lg text-muted-foreground mb-6">
                If a domestic violence organization, shelter or advocacy group gave you a
                grant code, it unlocks a paid plan at no cost to you.
              </p>
              <div className="bg-card rounded-xl p-6 border border-border">
                <h3 className="font-semibold text-foreground mb-4">How to redeem your code</h3>
                <ol className="space-y-3 text-muted-foreground">
                  <li className="flex items-center gap-3">
                    <span className="w-6 h-6 bg-cg-sage-subtle rounded-full flex items-center justify-center text-sm text-cg-sage font-medium">1</span>
                    Create a free CommonGround account
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="w-6 h-6 bg-cg-sage-subtle rounded-full flex items-center justify-center text-sm text-cg-sage font-medium">2</span>
                    Go to Settings &gt; Billing
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="w-6 h-6 bg-cg-sage-subtle rounded-full flex items-center justify-center text-sm text-cg-sage font-medium">3</span>
                    Enter your grant code in the redemption form
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="w-6 h-6 bg-cg-sage-subtle rounded-full flex items-center justify-center text-sm text-cg-sage font-medium">4</span>
                    Your plan&apos;s features turn on right away
                  </li>
                </ol>
              </div>
            </div>
            <div className="bg-card rounded-2xl p-8 border border-border">
              <h3 className="text-xl font-semibold text-foreground mb-6 flex items-center gap-3">
                <Users className="w-6 h-6 text-cg-sage" />
                For nonprofit organizations
              </h3>
              <p className="text-muted-foreground mb-6">
                Give the parents you serve safer handoffs and a clear record, at no cost to them.
              </p>
              <ul className="space-y-3 mb-8">
                {partnerBenefits.map((benefit) => (
                  <li key={benefit} className="flex items-center gap-3">
                    <Check className="w-5 h-5 text-cg-sage flex-shrink-0" />
                    <span className="text-foreground">{benefit}</span>
                  </li>
                ))}
              </ul>
              <Link
                href="/grant-partnership"
                className="inline-flex items-center justify-center gap-2 w-full border-2 border-cg-sage text-cg-sage font-medium px-6 py-3 rounded-lg transition-all hover:bg-cg-sage hover:text-white"
              >
                See the partner program
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Warning Section */}
      <section className="py-12 bg-amber-50 dark:bg-amber-950/20 border-y border-amber-200 dark:border-amber-800/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-start gap-4">
            <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-amber-500 flex-shrink-0 mt-1" />
            <div>
              <h3 className="font-semibold text-amber-800 dark:text-amber-400 mb-2">
                A note on safety
              </h3>
              <p className="text-amber-700 dark:text-amber-300 text-sm">
                CommonGround reduces contact and keeps a record, but it can&apos;t guarantee your
                physical safety. If you are in immediate danger, call 911 or the National Domestic
                Violence Hotline at 1-800-799-7233. A CommonGround record can support, but doesn&apos;t
                replace, a protective order or other legal protection.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <Shield className="w-12 h-12 text-cg-sage mx-auto mb-6" />
          <h2 className="text-3xl sm:text-4xl font-semibold text-foreground mb-6">
            You deserve a handoff that doesn&apos;t shake you
          </h2>
          <p className="text-lg text-muted-foreground mb-10 max-w-xl mx-auto">
            Join early access and be first to set up one-tap GPS check-in for your family.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link
              href="/early-access"
              className="inline-flex items-center justify-center gap-2 bg-cg-sage text-white font-medium px-8 py-4 rounded-full text-lg transition-all duration-300 hover:bg-cg-sage-light hover:shadow-xl hover:-translate-y-1"
            >
              Get early access
              <ArrowRight className="w-5 h-5" />
            </Link>
            <Link
              href="/pricing"
              className="inline-flex items-center justify-center gap-2 text-foreground font-medium px-4 py-4 text-lg underline-offset-4 hover:underline"
            >
              See plans &amp; pricing
            </Link>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">{RISK_REVERSAL}</p>
        </div>
      </section>
    </div>
  );
}
