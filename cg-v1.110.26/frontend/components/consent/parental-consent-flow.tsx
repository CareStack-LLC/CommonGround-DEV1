'use client';

import { useEffect, useState } from 'react';
import { Elements, CardElement, useElements, useStripe } from '@stripe/react-stripe-js';
import type { StripeCardElementChangeEvent } from '@stripe/stripe-js';
import { CheckCircle, Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getStripe } from '@/lib/stripe';
import { ConsentNoticeView } from './consent-notice';
import { parentalConsentAPI, type ConsentNotice } from './consent-api';

// The card field is a Stripe iframe and can't read CSS variables: literal
// DESIGN.md values, same as the wallet deposit form.
const cardElementOptions = {
  style: {
    base: {
      fontSize: '16px',
      color: '#1E3A4A',
      fontFamily: 'system-ui, sans-serif',
      '::placeholder': { color: '#4E6775' },
    },
    invalid: { color: '#C53030', iconColor: '#C53030' },
  },
};

interface FlowProps {
  childId: string;
  childName: string;
  /** Parent has an active paid plan; the server still checks it with Stripe. */
  subscriptionMayQualify?: boolean;
  onComplete: () => void;
  onCancel?: () => void;
}

type Step = 'notice' | 'verify' | 'done';

/**
 * Verifiable parental consent for KidSpace: direct notice, a required
 * checkbox, then a $0.50 card check that is refunded straight away (or the
 * parent's paid subscription), then confirmation.
 */
export function ParentalConsentFlow({ childId, childName, subscriptionMayQualify, onComplete, onCancel }: FlowProps) {
  const [notice, setNotice] = useState<ConsentNotice | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [step, setStep] = useState<Step>('notice');

  useEffect(() => {
    parentalConsentAPI.getNotice()
      .then(setNotice)
      .catch(() => setLoadError("We couldn't load the notice. Check your connection and try again."));
  }, []);

  if (loadError) return <p role="alert" className="text-sm text-cg-error-dark">{loadError}</p>;
  if (!notice) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
      </p>
    );
  }

  if (step === 'done') {
    return (
      <div className="space-y-4 text-center">
        <CheckCircle className="h-10 w-10 text-cg-sage mx-auto" aria-hidden="true" />
        <div>
          <h3 className="font-semibold text-foreground">Permission recorded</h3>
          <p className="text-sm text-muted-foreground mt-1">
            {childName} can now use KidSpace. We&apos;ve let the other parent know, and either of you
            can withdraw this permission at any time in Consent &amp; privacy.
          </p>
        </div>
        <Button className="w-full" onClick={onComplete}>Continue</Button>
      </div>
    );
  }

  if (step === 'verify') {
    return (
      <VerifyStep
        childId={childId}
        notice={notice}
        subscriptionMayQualify={!!subscriptionMayQualify}
        onBack={() => setStep('notice')}
        onVerified={() => setStep('done')}
      />
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground">
        Before {childName} can use KidSpace, please read what it collects and give your permission.
      </p>
      <div className="max-h-[45vh] overflow-y-auto rounded-xl border border-border bg-muted/30 p-4">
        <ConsentNoticeView notice={notice} />
      </div>
      <label className="flex items-start gap-3 text-sm text-foreground cursor-pointer">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-cg-sage"
          required
        />
        <span>
          I&apos;m {childName}&apos;s parent. I&apos;ve read this notice and I give permission for
          KidSpace to collect this information from {childName}.
        </span>
      </label>
      <div className="flex gap-3">
        {onCancel && (
          <Button variant="outline" className="flex-1" onClick={onCancel}>Not now</Button>
        )}
        <Button className="flex-1" disabled={!agreed} onClick={() => setStep('verify')}>
          Continue
        </Button>
      </div>
    </div>
  );
}

interface VerifyProps {
  childId: string;
  notice: ConsentNotice;
  subscriptionMayQualify: boolean;
  onBack: () => void;
  onVerified: () => void;
}

function VerifyStep({ childId, notice, subscriptionMayQualify, onBack, onVerified }: VerifyProps) {
  const [useCard, setUseCard] = useState(!subscriptionMayQualify);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stripePromise = getStripe();

  async function confirmWithSubscription() {
    setBusy(true);
    setError(null);
    try {
      await parentalConsentAPI.grantViaSubscription(childId, notice.version);
      onVerified();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "We couldn't confirm your subscription.");
      setUseCard(true);
    } finally {
      setBusy(false);
    }
  }

  if (!useCard) {
    return (
      <div className="space-y-4">
        <h3 className="font-semibold text-foreground">Covered by your paid subscription</h3>
        <p className="text-sm text-muted-foreground">
          Your CommonGround subscription payment shows you&apos;re an adult with a payment method,
          so there&apos;s no charge. We&apos;ll confirm it with our payment processor.
        </p>
        {error && <p role="alert" className="text-sm text-cg-error-dark">{error}</p>}
        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={onBack} disabled={busy}>Back</Button>
          <Button className="flex-1" onClick={confirmWithSubscription} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Give permission'}
          </Button>
        </div>
        <button type="button" className="text-sm text-cg-sage-dark underline" onClick={() => setUseCard(true)}>
          Use a card check instead
        </button>
      </div>
    );
  }

  if (!stripePromise) {
    return (
      <p role="alert" className="text-sm text-cg-error-dark">
        Card checks aren&apos;t available right now. Please try again later.
      </p>
    );
  }

  return (
    <Elements stripe={stripePromise}>
      {error && <p role="alert" className="text-sm text-cg-error-dark mb-3">{error}</p>}
      <CardCheck childId={childId} notice={notice} onBack={onBack} onVerified={onVerified} />
    </Elements>
  );
}

function CardCheck({ childId, notice, onBack, onVerified }: Omit<VerifyProps, 'subscriptionMayQualify'>) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = (notice.verification_amount_cents / 100).toFixed(2);

  function onCardChange(event: StripeCardElementChangeEvent) {
    setComplete(event.complete);
    setError(event.error ? event.error.message : null);
  }

  async function submit() {
    if (!stripe || !elements) return;
    const card = elements.getElement(CardElement);
    if (!card) {
      setError("We couldn't find the card field. Reload the page and try again.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const started = await parentalConsentAPI.startCard(childId, notice.version);
      if (started.status !== 'already_active') {
        if (!started.client_secret) throw new Error('Please try again.');
        if (started.payment_intent_status !== 'succeeded') {
          // confirmCardPayment runs 3-D Secure in place when the bank asks for it.
          const { error: confirmError } = await stripe.confirmCardPayment(started.client_secret, {
            payment_method: { card },
          });
          if (confirmError) {
            setError(confirmError.message || "Your bank didn't confirm the check. Try again or use a different card.");
            return;
          }
        }
        await parentalConsentAPI.completeCard(childId, started.consent_id);
      }
      onVerified();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "The card check didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <h3 className="font-semibold text-foreground">Confirm you&apos;re a parent</h3>
      <p className="text-sm text-muted-foreground">
        We&apos;ll charge ${amount} to your card and refund it straight away. Depending on your bank,
        the refund can take a few days to show.
      </p>
      <div className="rounded-xl border border-border bg-background px-3 py-3">
        <CardElement options={cardElementOptions} onChange={onCardChange} />
      </div>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Your card details go straight to Stripe, our payment processor.
      </p>
      {error && <p role="alert" className="text-sm text-cg-error-dark">{error}</p>}
      <div className="flex gap-3">
        <Button variant="outline" className="flex-1" onClick={onBack} disabled={busy}>Back</Button>
        <Button className="flex-1" onClick={submit} disabled={busy || !complete || !stripe}>
          {busy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking…
            </>
          ) : (
            `Check card ($${amount}, refunded)`
          )}
        </Button>
      </div>
    </div>
  );
}
