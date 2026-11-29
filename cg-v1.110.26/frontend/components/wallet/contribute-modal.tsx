'use client';

import { useRef, useState } from 'react';
import type { StripeCardElementChangeEvent, StripeError } from '@stripe/stripe-js';
import {
  Elements,
  CardElement,
  useStripe,
  useElements,
} from '@stripe/react-stripe-js';
import { walletAPI, ChildWallet } from '@/lib/api';
import { getStripe } from '@/lib/stripe';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Gift,
  DollarSign,
  Loader2,
  AlertCircle,
  Heart,
  Clock,
  Lock,
} from 'lucide-react';

/**
 * A parent sends money to their own child's wallet by card.
 *
 * Flow: the server creates a PaymentIntent and returns its client_secret; the
 * card is confirmed here with Stripe Elements. The wallet is credited by the
 * `payment_intent.succeeded` webhook on the server, never by this screen.
 */
interface ContributeModalProps {
  childWallet: ChildWallet;
  onSuccess?: () => void;
  onClose: () => void;
}

type Phase = 'form' | 'processing' | 'succeeded' | 'pending';

const PRESET_AMOUNTS = [10, 25, 50, 100];
const MIN_AMOUNT = 1;
const MAX_AMOUNT = 1000;
const PURPOSES = [
  { value: 'birthday', label: 'Birthday gift' },
  { value: 'holiday', label: 'Holiday gift' },
  { value: 'savings', label: 'Savings' },
  { value: 'education', label: 'Education' },
  { value: 'other', label: 'Other' },
];

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2
  }).format(amount);
}

/** What happened → what to do, for a card Stripe would not charge. */
function cardErrorText(error: StripeError): string {
  const what = error.message || "Your card wasn't charged.";
  switch (error.code) {
    case 'card_declined':
    case 'insufficient_funds':
    case 'expired_card':
    case 'incorrect_cvc':
    case 'incorrect_number':
    case 'processing_error':
      return `${what} You weren't charged. Check the card details or use a different card.`;
    case 'payment_intent_authentication_failure':
      return "Your bank didn't confirm this payment. You weren't charged. Try again or use a different card.";
    default:
      return `${what} You weren't charged. Try again or use a different card.`;
  }
}

// Card element styling. The card field is a Stripe iframe, which can't read our CSS variables,
// so these are the literal DESIGN.md values: ink-navy text, muted-text placeholder, error red.
const cardElementOptions = {
  style: {
    base: {
      fontSize: '16px',
      color: '#1E3A4A',
      fontFamily: 'system-ui, sans-serif',
      '::placeholder': {
        color: '#4E6775',
      },
    },
    invalid: {
      color: '#C53030',
      iconColor: '#C53030',
    },
  },
  hidePostalCode: false,
};

const fieldClass =
  'w-full min-h-11 px-4 py-2.5 bg-card border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-cg-slate/20 focus:border-cg-slate';

/** Shared Radix shell: focus trap, Escape and the close button all call onClose. */
function ContributeDialog({
  onClose,
  children,
  className = '',
  dismissable = true,
}: {
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  dismissable?: boolean;
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open && dismissable) onClose(); }}>
      <DialogContent className={`max-w-md max-h-[90vh] overflow-y-auto ${className}`}>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function ContributeModalInner({
  childWallet,
  onSuccess,
  onClose
}: ContributeModalProps) {
  const stripe = useStripe();
  const elements = useElements();

  const [amount, setAmount] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [phase, setPhase] = useState<Phase>('form');
  const [error, setError] = useState<string | null>(null);
  const [cardComplete, setCardComplete] = useState(false);

  // One key per payment attempt. The server derives the Stripe idempotency key
  // from it, so a double click or a retry reuses the same PaymentIntent instead
  // of charging twice. A new key only when the amount changes or the server
  // call itself failed; after a card decline the same PaymentIntent is retried.
  const attemptKey = useRef<string>(crypto.randomUUID());
  // Blocks a second submit before React re-renders the disabled button.
  const inFlight = useRef(false);

  const numAmount = parseFloat(amount);
  const isProcessing = phase === 'processing';

  const handleAmountChange = (value: string) => {
    const cleaned = value.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length > 2) return;
    if (parts[1] && parts[1].length > 2) return;
    if (cleaned !== amount) attemptKey.current = crypto.randomUUID();
    setAmount(cleaned);
    setError(null);
  };

  const handleCardChange = (event: StripeCardElementChangeEvent) => {
    setCardComplete(event.complete);
    setError(event.error ? event.error.message : null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlight.current) return;

    if (isNaN(numAmount) || numAmount <= 0) {
      setError('Enter an amount above $0.');
      return;
    }
    if (numAmount < MIN_AMOUNT) {
      setError('The smallest gift is $1.00. Enter $1.00 or more.');
      return;
    }
    if (numAmount > MAX_AMOUNT) {
      setError('The largest gift is $1,000.00. Enter a smaller amount.');
      return;
    }
    if (!stripe || !elements) {
      setError('Card payments are still loading. Wait a moment and try again.');
      return;
    }
    const card = elements.getElement(CardElement);
    if (!card) {
      setError("We couldn't find the card field. Close this window and try again.");
      return;
    }

    inFlight.current = true;
    setPhase('processing');
    setError(null);

    // 1. Server creates (or, for this attempt key, replays) the PaymentIntent.
    let clientSecret: string | null = null;
    try {
      const started = await walletAPI.contributeToChild(childWallet.child_id, {
        amount: numAmount,
        purpose: purpose || undefined,
        message: message || undefined,
        idempotency_key: attemptKey.current,
      });
      clientSecret = started.client_secret;
    } catch {
      attemptKey.current = crypto.randomUUID(); // a retry is a new attempt
    }
    if (!clientSecret) {
      setError("We couldn't start this gift. You weren't charged. Try again in a moment.");
      setPhase('form');
      inFlight.current = false;
      return;
    }

    // 2. Browser confirms the card with Stripe (handles 3D Secure itself).
    const { error: confirmError, paymentIntent } = await stripe.confirmCardPayment(
      clientSecret,
      { payment_method: { card } },
    );
    inFlight.current = false;

    const status = paymentIntent?.status ?? confirmError?.payment_intent?.status;
    if (status === 'succeeded') {
      setPhase('succeeded');
      if (onSuccess) setTimeout(onSuccess, 2500);
      return;
    }
    if (status === 'processing') {
      setPhase('pending');
      return;
    }
    setError(
      confirmError
        ? cardErrorText(confirmError)
        : "The payment didn't go through. You weren't charged. Try again or use a different card.",
    );
    setPhase('form');
  };

  if (phase === 'succeeded') {
    return (
      <ContributeDialog onClose={onClose} className="text-center">
        <div aria-hidden="true" className="w-16 h-16 rounded-full bg-cg-slate-subtle flex items-center justify-center mx-auto">
          <Heart className="h-8 w-8 text-cg-slate" />
        </div>
        <DialogHeader className="sm:text-center" role="status">
          <DialogTitle className="text-xl">Payment received</DialogTitle>
          <DialogDescription>
            Your gift of {formatCurrency(numAmount)} to {childWallet.child_name} went through.
            It will show in their savings within a minute. A receipt is on its way to your email.
          </DialogDescription>
        </DialogHeader>
        <Button onClick={onClose} className="mx-auto">
          Done
        </Button>
      </ContributeDialog>
    );
  }

  if (phase === 'pending') {
    return (
      <ContributeDialog onClose={onClose} className="text-center">
        <div aria-hidden="true" className="w-16 h-16 rounded-full bg-cg-amber-subtle flex items-center justify-center mx-auto">
          <Clock className="h-8 w-8 text-cg-amber" />
        </div>
        <DialogHeader className="sm:text-center" role="status">
          <DialogTitle className="text-xl">Payment processing</DialogTitle>
          <DialogDescription>
            Your bank is still confirming this {formatCurrency(numAmount)} gift. We&apos;ll add it to{' '}
            {childWallet.child_name}&apos;s savings as soon as it clears. You don&apos;t need to send it again.
          </DialogDescription>
        </DialogHeader>
        <Button onClick={onClose} className="mx-auto">
          Done
        </Button>
      </ContributeDialog>
    );
  }

  return (
    <ContributeDialog onClose={onClose} dismissable={!isProcessing}>
      <DialogHeader>
        <DialogTitle>Send money</DialogTitle>
        <DialogDescription>
          To {childWallet.child_name}&apos;s savings
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-5" aria-busy={isProcessing}>
        {/* Amount */}
        <div>
          <label htmlFor="contribute-amount" className="block text-sm font-medium text-foreground mb-2">
            Gift amount in dollars
          </label>
          <div className="relative">
            <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
            <input
              id="contribute-amount"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => handleAmountChange(e.target.value)}
              placeholder="0.00"
              disabled={isProcessing}
              className={`${fieldClass} pl-10 py-3 text-xl font-mono`}
            />
          </div>
          <div className="flex gap-2 mt-3" role="group" aria-label="Quick amounts">
            {PRESET_AMOUNTS.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={amount === preset.toString()}
                onClick={() => handleAmountChange(preset.toString())}
                disabled={isProcessing}
                className={`flex-1 min-h-11 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  amount === preset.toString()
                    ? 'bg-cg-slate text-white'
                    : 'bg-muted text-foreground hover:bg-muted/80'
                }`}
              >
                ${preset}
              </button>
            ))}
          </div>
        </div>

        {/* Purpose */}
        <div>
          <label htmlFor="contribute-purpose" className="block text-sm font-medium text-foreground mb-2">
            Purpose <span className="text-muted-foreground">(optional)</span>
          </label>
          <select
            id="contribute-purpose"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            disabled={isProcessing}
            className={`${fieldClass} appearance-none`}
          >
            <option value="">Choose a purpose</option>
            {PURPOSES.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </div>

        {/* Message */}
        <div>
          <label htmlFor="contribute-message" className="block text-sm font-medium text-foreground mb-2">
            Personal message <span className="text-muted-foreground">(optional)</span>
          </label>
          <textarea
            id="contribute-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write a message for the child"
            rows={3}
            maxLength={1000}
            disabled={isProcessing}
            className={`${fieldClass} resize-none`}
          />
        </div>

        {/* Card */}
        <div>
          <p className="block text-sm font-medium text-foreground mb-2">
            Card details
          </p>
          <div className="p-4 bg-card border border-border rounded-xl">
            <CardElement options={cardElementOptions} onChange={handleCardChange} />
          </div>
          <div className="flex items-center gap-2 mt-2 text-sm text-muted-foreground">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Secured by Stripe</span>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div role="alert" className="flex items-center gap-3 p-4 bg-cg-error-subtle border border-cg-error/20 rounded-xl">
            <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-cg-error-dark">{error}</p>
          </div>
        )}

        {/* Actions */}
        <div className="flex gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="flex-1"
            disabled={isProcessing}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="secondary"
            className="flex-1"
            disabled={isProcessing || !amount || !stripe || !cardComplete}
          >
            {isProcessing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Processing payment…
              </>
            ) : (
              <>
                <Gift className="h-4 w-4" aria-hidden="true" />
                Send {amount && !isNaN(numAmount) ? formatCurrency(numAmount) : 'gift'}
              </>
            )}
          </Button>
        </div>
      </form>
    </ContributeDialog>
  );
}

export default function ContributeModal(props: ContributeModalProps) {
  const stripePromise = getStripe();

  if (!stripePromise) {
    return (
      <ContributeDialog onClose={props.onClose} className="text-center">
        <div aria-hidden="true" className="w-16 h-16 rounded-full bg-cg-amber-subtle flex items-center justify-center mx-auto">
          <AlertCircle className="h-8 w-8 text-cg-amber" />
        </div>
        <DialogHeader className="sm:text-center">
          <DialogTitle>Gifts aren&apos;t available yet</DialogTitle>
          <DialogDescription>
            Card payments aren&apos;t set up on this site. Contact support so we can turn them on.
          </DialogDescription>
        </DialogHeader>
        <Button variant="outline" onClick={props.onClose} className="mx-auto">
          Close
        </Button>
      </ContributeDialog>
    );
  }

  return (
    <Elements stripe={stripePromise}>
      <ContributeModalInner {...props} />
    </Elements>
  );
}
