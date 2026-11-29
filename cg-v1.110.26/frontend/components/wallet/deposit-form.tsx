'use client';

import { useState } from 'react';
import { loadStripe, type StripeCardElementChangeEvent } from '@stripe/stripe-js';
import {
  Elements,
  CardElement,
  useStripe,
  useElements,
} from '@stripe/react-stripe-js';
import { walletAPI } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  CreditCard,
  Building2,
  DollarSign,
  Loader2,
  AlertCircle,
  CheckCircle,
  Info,
  Lock
} from 'lucide-react';

// Load Stripe
const stripePromise = loadStripe(
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || ''
);

interface DepositFormProps {
  walletId: string;
  onSuccess?: (amount: number) => void;
  onCancel?: () => void;
}

const PRESET_AMOUNTS = [25, 50, 100, 250, 500];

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

function DepositFormInner({
  walletId,
  onSuccess,
  onCancel
}: DepositFormProps) {
  const stripe = useStripe();
  const elements = useElements();

  const [amount, setAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'ach'>('card');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [cardComplete, setCardComplete] = useState(false);

  const handleAmountChange = (value: string) => {
    const cleaned = value.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length > 2) return;
    if (parts[1] && parts[1].length > 2) return;
    setAmount(cleaned);
    setError(null);
  };

  const handlePresetClick = (presetAmount: number) => {
    setAmount(presetAmount.toString());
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

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setError('Enter an amount above $0.');
      return;
    }

    if (numAmount < 5) {
      setError('The smallest deposit is $5.00. Enter $5.00 or more.');
      return;
    }

    if (numAmount > 10000) {
      setError('The largest deposit is $10,000.00. Enter a smaller amount.');
      return;
    }

    if (!stripe || !elements) {
      setError('Card payments are still loading. Wait a moment and try again.');
      return;
    }

    const cardElement = elements.getElement(CardElement);
    if (!cardElement) {
      setError("We couldn't find the card field. Reload the page and try again.");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      // Create PaymentMethod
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

      // Call backend to create deposit
      const result = await walletAPI.deposit(walletId, {
        amount: numAmount,
        payment_method_id: pm.id,
        payment_method: 'card'
      });

      // Check if additional action required (3D Secure)
      if (result.requires_action && result.client_secret) {
        const { error: confirmError } = await stripe.confirmCardPayment(
          result.client_secret
        );

        if (confirmError) {
          setError(confirmError.message || "Your bank didn't confirm this deposit. Try again or use a different card.");
          setIsLoading(false);
          return;
        }

        // After 3D Secure, confirm the deposit with backend
        await walletAPI.confirmDeposit(walletId, result.transaction_id);
      }

      // If status is not completed, confirm with backend (handles immediate success too)
      if (result.status !== 'completed') {
        await walletAPI.confirmDeposit(walletId, result.transaction_id);
      }

      setSuccess(true);
      if (onSuccess) {
        setTimeout(() => onSuccess(numAmount), 1500);
      }
    } catch (err: unknown) {
      setError(err instanceof Error && err.message ? err.message : "We couldn't add this money. Try again in a moment.");
    } finally {
      setIsLoading(false);
    }
  };

  if (success) {
    return (
      <div className="text-center py-8" role="status">
        <div aria-hidden="true" className="w-16 h-16 rounded-full bg-cg-sage-subtle flex items-center justify-center mx-auto mb-4">
          <CheckCircle className="h-8 w-8 text-cg-sage" />
        </div>
        <h3 className="text-xl font-semibold text-foreground mb-2">Money added</h3>
        <p className="text-muted-foreground">
          ${parseFloat(amount).toFixed(2)} has been added to your wallet.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Amount Input */}
      <div>
        <label htmlFor="deposit-amount" className="block text-sm font-medium text-foreground mb-2">
          Amount to add in dollars
        </label>
        <div className="relative">
          <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <input
            id="deposit-amount"
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => handleAmountChange(e.target.value)}
            placeholder="0.00"
            className="w-full pl-10 pr-4 py-3 text-2xl font-mono bg-card border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-cg-sage transition-colors"
          />
        </div>

        {/* Preset Amounts */}
        <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label="Quick amounts">
          {PRESET_AMOUNTS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={amount === preset.toString()}
              onClick={() => handlePresetClick(preset)}
              className={`min-h-11 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                amount === preset.toString()
                  ? 'bg-cg-sage text-white'
                  : 'bg-muted text-foreground hover:bg-muted/80'
              }`}
            >
              ${preset}
            </button>
          ))}
        </div>
      </div>

      {/* Payment Method Toggle */}
      <div role="group" aria-labelledby="deposit-method-label">
        <p id="deposit-method-label" className="block text-sm font-medium text-foreground mb-2">
          Payment method
        </p>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            aria-pressed={paymentMethod === 'card'}
            onClick={() => setPaymentMethod('card')}
            className={`p-4 rounded-xl border-2 transition-colors flex items-center gap-3 ${
              paymentMethod === 'card'
                ? 'border-cg-sage bg-cg-sage-subtle'
                : 'border-border hover:border-border/80'
            }`}
          >
            <CreditCard aria-hidden="true" className={`h-5 w-5 ${paymentMethod === 'card' ? 'text-cg-sage' : 'text-muted-foreground'}`} />
            <span className="text-left">
              <span className="block font-medium text-foreground">Card</span>
              <span className="block text-sm text-muted-foreground">Instant</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setPaymentMethod('ach')}
            disabled
            className="p-4 rounded-xl border-2 border-border opacity-60 cursor-not-allowed flex items-center gap-3"
          >
            <Building2 className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            <span className="text-left">
              <span className="block font-medium text-foreground">Bank</span>
              <span className="block text-sm text-muted-foreground">Coming soon</span>
            </span>
          </button>
        </div>
      </div>

      {/* Card Input */}
      {paymentMethod === 'card' && (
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

      {/* Fee Info */}
      <div className="flex items-start gap-3 p-4 bg-muted/50 rounded-xl">
        <Info className="h-5 w-5 text-muted-foreground flex-shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-sm text-muted-foreground">
          <p>
            Card deposits have a 2.9% + $0.30 processing fee.
          </p>
          {amount && parseFloat(amount) >= 5 && (
            <p className="mt-1 text-foreground font-medium">
              Fee: ${(parseFloat(amount) * 0.029 + 0.30).toFixed(2)} ·
              You receive: ${(parseFloat(amount) - (parseFloat(amount) * 0.029 + 0.30)).toFixed(2)}
            </p>
          )}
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
      <div className="flex gap-3">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            className="flex-1"
            disabled={isLoading}
          >
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          className="flex-1"
          disabled={isLoading || !amount || !stripe || !cardComplete}
        >
          {isLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Adding money…
            </>
          ) : (
            <>
              Add ${amount || '0.00'}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}

// Wrapper with Stripe Elements
export default function DepositForm(props: DepositFormProps) {
  if (!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) {
    return (
      <div className="text-center py-8">
        <div aria-hidden="true" className="w-16 h-16 rounded-full bg-cg-amber-subtle flex items-center justify-center mx-auto mb-4">
          <AlertCircle className="h-8 w-8 text-cg-amber" />
        </div>
        <h3 className="text-lg font-semibold text-foreground mb-2">Deposits aren&apos;t available yet</h3>
        <p className="text-sm text-muted-foreground">
          Card deposits aren&apos;t set up on this site. Contact support so we can turn them on.
        </p>
      </div>
    );
  }

  return (
    <Elements stripe={stripePromise}>
      <DepositFormInner {...props} />
    </Elements>
  );
}
