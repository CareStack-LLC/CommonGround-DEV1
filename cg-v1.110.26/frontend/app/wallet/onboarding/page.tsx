'use client';

/**
 * Wave 4-Alt — Connect onboarding has been retired.
 *
 * Parents no longer onboard to Stripe Connect. Shared expenses are funded
 * via Stripe Checkout (normal debit/credit card) and a virtual card is
 * issued when an obligation reaches full funding. This page is kept in
 * the route table so any bookmarked onboarding-callback URLs still land
 * somewhere friendly instead of a 404.
 */

import Link from 'next/link';
import { ArrowRight, CreditCard, CheckCircle } from 'lucide-react';
import { ProtectedRoute } from '@/components/protected-route';
import { buttonVariants } from '@/components/ui/button';

function OnboardingInner() {
  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
      <div className="max-w-md text-center space-y-6">
        <div aria-hidden="true" className="inline-flex w-14 h-14 rounded-2xl bg-cg-sage-subtle items-center justify-center mx-auto">
          <CheckCircle className="h-7 w-7 text-cg-sage-dark" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">No wallet setup needed</h1>
          <p className="text-base text-muted-foreground">
            You don&apos;t need to connect a bank account, upload an ID, or
            finish any setup to split expenses. When it&apos;s time to pay a
            shared expense, pay with your usual debit or credit card. We
            handle the rest with a virtual card so the other parent can spend
            the pooled amount safely.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-muted/30 p-4 text-left text-sm text-muted-foreground flex items-start gap-3">
          <CreditCard className="h-5 w-5 text-cg-sage-dark flex-shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="font-medium text-foreground">How paying for shared expenses works</h2>
            <p className="mt-1">
              Parent A requests $100 for school clothes → both parents fund
              their share with a card → CommonGround issues a virtual card
              scoped to school-supply merchants → Parent A spends → receipts
              are captured automatically.
            </p>
          </div>
        </div>
        <Link href="/dashboard" className={buttonVariants()}>
          Back to dashboard
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

export default function OnboardingCallbackPage() {
  return (
    <ProtectedRoute>
      <OnboardingInner />
    </ProtectedRoute>
  );
}
