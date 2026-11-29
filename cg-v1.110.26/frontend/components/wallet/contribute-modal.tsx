'use client';

import { useEffect, useState } from 'react';
import { walletAPI, myCircleAPI, ChildWallet, CirclePermission } from '@/lib/api';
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
} from 'lucide-react';

interface ContributeModalProps {
  childWallet: ChildWallet;
  isGuest?: boolean; // True for circle members without accounts
  onSuccess?: () => void;
  onClose: () => void;
}

interface CircleSession {
  contactId: string;
  contactName?: string;
}

/**
 * Detect if the current browser session belongs to a circle contact.
 * Circle contacts authenticate via a separate flow and store `circle_token`
 * plus a `circle_user` blob (see /my-circle/contact login page).
 */
function getCircleSession(): CircleSession | null {
  if (typeof window === 'undefined') return null;
  const token = localStorage.getItem('circle_token');
  if (!token) return null;
  try {
    const raw = localStorage.getItem('circle_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.contactId) return null;
    return { contactId: parsed.contactId, contactName: parsed.contactName };
  } catch {
    return null;
  }
}

const PRESET_AMOUNTS = [10, 25, 50, 100];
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

const fieldClass =
  'w-full min-h-11 px-4 py-2.5 bg-card border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-cg-slate/20 focus:border-cg-slate';

export default function ContributeModal({
  childWallet,
  isGuest = false,
  onSuccess,
  onClose
}: ContributeModalProps) {
  const [amount, setAmount] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [contributorName, setContributorName] = useState<string>('');
  const [contributorEmail, setContributorEmail] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  // Circle contact ("grandparent" style) session, if any. When present we show
  // a child picker above the amount field and forward contributor_circle_contact_id.
  // The modal only mounts in the browser after a click, so reading localStorage in the initializer is safe.
  const [circleSession] = useState<CircleSession | null>(getCircleSession);
  const [allowedChildren, setAllowedChildren] = useState<CirclePermission[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>(childWallet.child_id);
  const [childrenLoading, setChildrenLoading] = useState(() => circleSession !== null);

  useEffect(() => {
    if (!circleSession) return;

    let cancelled = false;
    myCircleAPI
      .getMyPermissions()
      .then((res) => {
        if (cancelled) return;
        // De-dupe by child_id (a contact may have multiple permission rows per child).
        const seen = new Set<string>();
        const unique = res.items.filter((p) => {
          if (seen.has(p.child_id)) return false;
          seen.add(p.child_id);
          return true;
        });
        setAllowedChildren(unique);
      })
      .catch(() => {
        // Non-fatal: we simply fall back to the wallet that was opened.
      })
      .finally(() => {
        if (!cancelled) setChildrenLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [circleSession, childWallet.child_id]);

  const handleAmountChange = (value: string) => {
    const cleaned = value.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length > 2) return;
    if (parts[1] && parts[1].length > 2) return;
    setAmount(cleaned);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setError('Enter an amount above $0.');
      return;
    }

    if (numAmount < 1) {
      setError('The smallest gift is $1.00. Enter $1.00 or more.');
      return;
    }

    if (isGuest) {
      if (!contributorName.trim()) {
        setError('Enter your name so the family knows who the gift is from.');
        return;
      }
      if (!contributorEmail.trim() || !contributorEmail.includes('@')) {
        setError('Enter an email address like name@example.com for your receipt.');
        return;
      }
    }

    setIsLoading(true);
    setError(null);

    const targetChildId = circleSession ? selectedChildId : childWallet.child_id;

    try {
      await walletAPI.contributeToChild(targetChildId, {
        amount: numAmount,
        payment_method_id: 'pm_xxx', // Would come from Stripe Elements
        contributor_name: contributorName || circleSession?.contactName || 'Anonymous',
        contributor_email: contributorEmail,
        purpose: purpose || undefined,
        message: message || undefined,
        contributor_circle_contact_id: circleSession
          ? circleSession.contactId
          : undefined,
      });

      setSuccess(true);
      if (onSuccess) {
        setTimeout(onSuccess, 2000);
      }
    } catch {
      setError("We couldn't send this gift. You weren't charged. Try again in a moment.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenChange = (open: boolean) => {
    if (!open) onClose();
  };

  if (success) {
    return (
      <Dialog open onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-md text-center">
          <div aria-hidden="true" className="w-16 h-16 rounded-full bg-cg-slate-subtle flex items-center justify-center mx-auto">
            <Heart className="h-8 w-8 text-cg-slate" />
          </div>
          <DialogHeader className="sm:text-center">
            <DialogTitle className="text-xl">Gift sent</DialogTitle>
            <DialogDescription>
              Your gift of {formatCurrency(parseFloat(amount))} to {childWallet.child_name} is on its way. A receipt will be sent to your email.
            </DialogDescription>
          </DialogHeader>
          <Button onClick={onClose} className="mx-auto">
            Done
          </Button>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Send money</DialogTitle>
          <DialogDescription>
            To {childWallet.child_name}&apos;s savings
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Circle-contact child picker */}
          {circleSession && (
            <div>
              {childrenLoading ? (
                <>
                  <p className="block text-sm font-medium text-foreground mb-2">Which child?</p>
                  <div role="status" className="flex items-center gap-2 px-4 py-2.5 bg-muted/40 border border-border rounded-xl text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Loading children…
                  </div>
                </>
              ) : allowedChildren.length > 0 ? (
                <>
                  <label htmlFor="contribute-child" className="block text-sm font-medium text-foreground mb-2">
                    Which child?
                  </label>
                  <select
                    id="contribute-child"
                    value={selectedChildId}
                    onChange={(e) => setSelectedChildId(e.target.value)}
                    aria-describedby="contribute-child-help"
                    className={`${fieldClass} appearance-none focus:ring-cg-sage/20 focus:border-cg-sage`}
                  >
                    {/* Ensure the wallet's child is always selectable, even if the
                        permissions endpoint returned nothing for them yet. */}
                    {!allowedChildren.some((p) => p.child_id === childWallet.child_id) && (
                      <option value={childWallet.child_id}>
                        {childWallet.child_name}
                      </option>
                    )}
                    {allowedChildren.map((p) => (
                      <option key={p.child_id} value={p.child_id}>
                        {p.child_name || 'Child'}
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <>
                  <p className="block text-sm font-medium text-foreground mb-2">Which child?</p>
                  <div className="px-4 py-2.5 bg-muted/40 border border-border rounded-xl text-sm text-foreground">
                    {childWallet.child_name}
                  </div>
                </>
              )}
              <p id="contribute-child-help" className="text-sm text-muted-foreground mt-1.5">
                Your gift will land in this child&apos;s savings.
              </p>
            </div>
          )}

          {/* Guest Info */}
          {isGuest && (
            <div className="space-y-4">
              <div>
                <label htmlFor="contribute-name" className="block text-sm font-medium text-foreground mb-2">
                  Your name
                </label>
                <input
                  id="contribute-name"
                  type="text"
                  autoComplete="name"
                  value={contributorName}
                  onChange={(e) => setContributorName(e.target.value)}
                  className={fieldClass}
                />
              </div>
              <div>
                <label htmlFor="contribute-email" className="block text-sm font-medium text-foreground mb-2">
                  Your email
                </label>
                <input
                  id="contribute-email"
                  autoComplete="email"
                  type="email"
                  value={contributorEmail}
                  onChange={(e) => setContributorEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={fieldClass}
                />
              </div>
            </div>
          )}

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
                className={`${fieldClass} pl-10 py-3 text-xl font-mono`}
              />
            </div>
            <div className="flex gap-2 mt-3" role="group" aria-label="Quick amounts">
              {PRESET_AMOUNTS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={amount === preset.toString()}
                  onClick={() => setAmount(preset.toString())}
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
              className={`${fieldClass} resize-none`}
            />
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
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="secondary"
              className="flex-1"
              disabled={isLoading || !amount}
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Sending gift…
                </>
              ) : (
                <>
                  <Gift className="h-4 w-4" aria-hidden="true" />
                  Send {amount ? formatCurrency(parseFloat(amount)) : 'gift'}
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
