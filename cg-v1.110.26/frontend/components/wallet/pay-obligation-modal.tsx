'use client';

import { useRef, useState } from 'react';
import { loadStripe, type StripeCardElementChangeEvent } from '@stripe/stripe-js';
import {
  Elements,
  CardElement,
  useStripe,
  useElements,
} from '@stripe/react-stripe-js';
import { walletAPI, Obligation, WalletWithBalance } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Wallet,
  CreditCard,
  DollarSign,
  Loader2,
  AlertCircle,
  CheckCircle,
  ArrowRight,
  Lock,
  Info
} from 'lucide-react';

// Load Stripe
const stripePromise = loadStripe(
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || ''
);

interface PayObligationModalProps {
  obligation: Obligation;
  wallet: WalletWithBalance | null;
  userShare: number; // Amount this user owes
  onSuccess?: () => void;
  onClose: () => void;
}

function formatCurrency(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2
  }).format(num);
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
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

/** Shared Radix shell: focus trap, Escape and the close button all call onClose. */
function PaymentDialog({
  onClose,
  children,
  className = '',
}: {
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className={`max-w-md max-h-[90vh] overflow-y-auto ${className}`}>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function PayObligationModalInner({
  obligation,
  wallet,
  userShare,
  onSuccess,
  onClose
}: PayObligationModalProps) {
  const stripe = useStripe();
  const elements = useElements();

  const [paymentSource, setPaymentSource] = useState<'wallet' | 'card'>(
    wallet?.onboarding_completed ? 'wallet' : 'card'
  );
  const [amount, setAmount] = useState<string>(userShare.toFixed(2));
  const [isLoading, setIsLoading] = useState(false);
  // Stable for this payment attempt; a new key only after a failed attempt.
  const attemptKey = useRef<string>(crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [cardComplete, setCardComplete] = useState(false);

  const walletBalance = wallet ? parseFloat(wallet.available_balance || wallet.balance?.available || '0') : 0;
  const paymentAmount = parseFloat(amount) || 0;
  const canPayFromWallet = wallet?.onboarding_completed && walletBalance >= paymentAmount;

  // Calculate card fee
  const cardFee = paymentAmount > 0 ? paymentAmount * 0.029 + 0.30 : 0;

  const handleAmountChange = (value: string) => {
    const cleaned = value.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length > 2) return;
    if (parts[1] && parts[1].length > 2) return;
    setAmount(cleaned);
    setError(null);
  };

  const handleCardChange = (event: StripeCardElementChangeEvent) => {
    setCardComplete(event.complete);
    if (event.error) {
      setError(event.error.message);
    } else {
      setError(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (paymentAmount <= 0) {
      setError('Enter an amount above $0.');
      return;
    }

    if (paymentAmount > userShare) {
      setError(`That's more than your share. Enter ${formatCurrency(userShare)} or less.`);
      return;
    }

    if (paymentSource === 'wallet' && !canPayFromWallet) {
      setError("Your wallet doesn't have enough for this amount. Pay by card or enter a smaller amount.");
      return;
    }

    if (paymentSource === 'card') {
      if (!stripe || !elements) {
        setError("Card payments are still loading. Wait a moment and try again.");
        return;
      }

      const cardElement = elements.getElement(CardElement);
      if (!cardElement) {
        setError("We couldn't find the card field. Close this window and try again.");
        return;
      }
    }

    setIsLoading(true);
    setError(null);

    try {
      let paymentMethodId: string | undefined;

      // For card payments, create PaymentMethod first
      if (paymentSource === 'card' && stripe && elements) {
        const cardElement = elements.getElement(CardElement);
        if (!cardElement) {
          throw new Error("We couldn't find the card field. Close this window and try again.");
        }

        const { error: stripeError, paymentMethod: pm } = await stripe.createPaymentMethod({
          type: 'card',
          card: cardElement,
        });

        if (stripeError) {
          setError(stripeError.message || "We couldn't verify this card. Check the details and try again.");
          setIsLoading(false);
          return;
        }

        if (!pm) {
          setError("We couldn't process this card. Try again or use a different card.");
          setIsLoading(false);
          return;
        }

        paymentMethodId = pm.id;
      }

      // Call backend to process payment
      const result = await walletAPI.payObligation({
        obligation_id: obligation.id,
        amount: paymentAmount,
        payment_source: paymentSource,
        payment_method_id: paymentMethodId,
        idempotency_key: attemptKey.current,
      });

      // Handle 3D Secure if required
      if (result.requires_action && result.client_secret && stripe) {
        const { error: confirmError } = await stripe.confirmCardPayment(
          result.client_secret
        );

        if (confirmError) {
          setError(confirmError.message || "Your bank didn't confirm this payment. Try again or use a different card.");
          attemptKey.current = crypto.randomUUID(); // a retry is a new attempt
          setIsLoading(false);
          return;
        }
      }

      setSuccess(true);
      if (onSuccess) {
        // Wait for database to propagate, then trigger success callback
        setTimeout(onSuccess, 2000);
      }
    } catch (err: unknown) {
      setError(errorText(err, "The payment didn't go through. You weren't charged. Try again."));
      attemptKey.current = crypto.randomUUID(); // a retry is a new attempt
    } finally {
      setIsLoading(false);
    }
  };

  // Determine if submit should be disabled
  const isSubmitDisabled = isLoading ||
    paymentAmount <= 0 ||
    (paymentSource === 'card' && (!stripe || !cardComplete));

  if (success) {
    return (
      <PaymentDialog onClose={onClose} className="text-center">
        <div aria-hidden="true" className="w-16 h-16 rounded-full bg-cg-sage-subtle flex items-center justify-center mx-auto">
          <CheckCircle className="h-8 w-8 text-cg-sage" />
        </div>
        <DialogHeader className="sm:text-center">
          <DialogTitle className="text-xl">Payment sent</DialogTitle>
          <DialogDescription>
            {formatCurrency(paymentAmount)} was applied to {obligation.title}.
          </DialogDescription>
        </DialogHeader>
        <Button onClick={onClose} className="mx-auto">
          Done
        </Button>
      </PaymentDialog>
    );
  }

  return (
    <PaymentDialog onClose={onClose}>
      <DialogHeader>
        <DialogTitle>Pay your share</DialogTitle>
        <DialogDescription className="truncate">
          {obligation.title}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Amount Summary */}
        <dl className="p-4 bg-muted/50 rounded-xl">
          <div className="flex justify-between items-center">
            <dt className="text-sm text-muted-foreground">Your share</dt>
            <dd className="font-mono font-medium">{formatCurrency(userShare)}</dd>
          </div>
        </dl>

        {/* Amount Input */}
        <div>
          <label htmlFor="pay-amount" className="block text-sm font-medium text-foreground mb-2">
            Amount to pay in dollars
          </label>
          <div className="relative">
            <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
            <input
              id="pay-amount"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => handleAmountChange(e.target.value)}
              placeholder="0.00"
              className="w-full min-h-11 pl-10 pr-4 py-3 text-xl font-mono bg-card border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-cg-sage"
            />
          </div>
          <Button
            type="button"
            variant="link"
            onClick={() => setAmount(userShare.toFixed(2))}
            className="px-0 text-sm"
          >
            Pay my full share
          </Button>
        </div>

        {/* Payment Source */}
        <div role="group" aria-labelledby="pay-source-label">
          <p id="pay-source-label" className="block text-sm font-medium text-foreground mb-2">
            Pay from
          </p>
          <div className="space-y-2">
            {/* Wallet Option */}
            <button
              type="button"
              aria-pressed={paymentSource === 'wallet'}
              onClick={() => setPaymentSource('wallet')}
              disabled={!wallet?.onboarding_completed}
              className={`w-full p-4 rounded-xl border-2 transition-colors flex items-center gap-3 ${
                paymentSource === 'wallet'
                  ? 'border-cg-sage bg-cg-sage-subtle'
                  : 'border-border hover:border-border/80'
              } ${!wallet?.onboarding_completed ? 'opacity-60 cursor-not-allowed' : ''}`}
            >
              <Wallet aria-hidden="true" className={`h-5 w-5 ${paymentSource === 'wallet' ? 'text-cg-sage' : 'text-muted-foreground'}`} />
              <span className="text-left flex-1">
                <span className="block font-medium text-foreground">Wallet balance</span>
                <span className="block text-sm text-muted-foreground">
                  {wallet?.onboarding_completed
                    ? `Available: ${formatCurrency(walletBalance)} · No fees`
                    : 'Set up your wallet to use this'
                  }
                </span>
              </span>
              {wallet?.onboarding_completed && paymentAmount > walletBalance && (
                <span className="text-sm text-cg-error-dark">Not enough</span>
              )}
            </button>

            {/* Card Option */}
            <button
              type="button"
              aria-pressed={paymentSource === 'card'}
              onClick={() => setPaymentSource('card')}
              className={`w-full p-4 rounded-xl border-2 transition-colors flex items-center gap-3 ${
                paymentSource === 'card'
                  ? 'border-cg-sage bg-cg-sage-subtle'
                  : 'border-border hover:border-border/80'
              }`}
            >
              <CreditCard aria-hidden="true" className={`h-5 w-5 ${paymentSource === 'card' ? 'text-cg-sage' : 'text-muted-foreground'}`} />
              <span className="text-left flex-1">
                <span className="block font-medium text-foreground">Credit or debit card</span>
                <span className="block text-sm text-muted-foreground">2.9% + $0.30 processing fee</span>
              </span>
            </button>
          </div>
        </div>

        {/* Card Input - Only show when card is selected */}
        {paymentSource === 'card' && (
          <div>
            <p className="block text-sm font-medium text-foreground mb-2">
              Card details
            </p>
            <div className="p-4 bg-card border border-border rounded-xl">
              <CardElement
                options={cardElementOptions}
                onChange={handleCardChange}
              />
            </div>
            <div className="flex items-center gap-2 mt-2 text-sm text-muted-foreground">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Secured by Stripe</span>
            </div>
          </div>
        )}

        {/* Fee Info - Only show for card payments with amount */}
        {paymentSource === 'card' && paymentAmount > 0 && (
          <div className="flex items-start gap-3 p-4 bg-muted/50 rounded-xl">
            <Info className="h-5 w-5 text-muted-foreground flex-shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-sm text-muted-foreground">
              <p>Card payments have a processing fee.</p>
              <p className="mt-1 text-foreground font-medium">
                Fee: {formatCurrency(cardFee)} · Total: {formatCurrency(paymentAmount + cardFee)}
              </p>
            </div>
          </div>
        )}

        {/* No fee info for wallet */}
        {paymentSource === 'wallet' && paymentAmount > 0 && (
          <div className="flex items-start gap-3 p-4 bg-cg-sage-subtle rounded-xl">
            <CheckCircle className="h-5 w-5 text-cg-sage flex-shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-sm text-cg-sage-dark">
              <p className="font-medium">No processing fees</p>
              <p>Pay directly from your wallet balance.</p>
            </div>
          </div>
        )}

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
            disabled={isLoading}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="flex-1"
            disabled={isSubmitDisabled}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Sending payment…
              </>
            ) : (
              <>
                Pay {formatCurrency(paymentAmount)}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </Button>
        </div>
      </form>
    </PaymentDialog>
  );
}

// Wrapper with Stripe Elements
export default function PayObligationModal(props: PayObligationModalProps) {
  if (!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) {
    return (
      <PaymentDialog onClose={props.onClose} className="text-center">
        <div aria-hidden="true" className="w-16 h-16 rounded-full bg-cg-amber-subtle flex items-center justify-center mx-auto">
          <AlertCircle className="h-8 w-8 text-cg-amber" />
        </div>
        <DialogHeader className="sm:text-center">
          <DialogTitle>Payments aren&apos;t available yet</DialogTitle>
          <DialogDescription>
            Card and wallet payments aren&apos;t set up on this site. Contact support so we can turn them on.
          </DialogDescription>
        </DialogHeader>
        <Button variant="outline" onClick={props.onClose} className="mx-auto">
          Close
        </Button>
      </PaymentDialog>
    );
  }

  return (
    <Elements stripe={stripePromise}>
      <PayObligationModalInner {...props} />
    </Elements>
  );
}
