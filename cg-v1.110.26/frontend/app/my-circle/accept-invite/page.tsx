'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Loader2,
  CheckCircle,
  XCircle,
  Eye,
  EyeOff,
  Shield,
  UserRound,
  AlertCircle,
} from 'lucide-react';
import { myCircleAPI, APIError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { markSignedIn } from '@/lib/participant-session';

/* =============================================================================
   CommonGround SVG Logo Component
   Two parents (teal + blue) above a child (gold) connected by a golden arch
   ============================================================================= */
function CommonGroundLogo({ size = 64 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      className="flex-shrink-0"
      aria-hidden="true"
    >
      <rect width="512" height="512" rx="64" fill="url(#cg-inv-bg)" />
      <defs>
        <linearGradient id="cg-inv-bg" x1="0" y1="0" x2="512" y2="512">
          <stop stopColor="var(--cg-slate-subtle)" />
          <stop offset="1" stopColor="var(--border)" />
        </linearGradient>
        <linearGradient id="cg-inv-pa" x1="140" y1="110" x2="196" y2="186">
          <stop stopColor="var(--cg-sage-light)" />
          <stop offset="1" stopColor="var(--cg-sage)" />
        </linearGradient>
        <linearGradient id="cg-inv-pb" x1="316" y1="110" x2="372" y2="186">
          <stop stopColor="var(--cg-slate-light)" />
          <stop offset="1" stopColor="var(--cg-slate)" />
        </linearGradient>
      </defs>
      <circle cx="168" cy="148" r="48" fill="url(#cg-inv-pa)" />
      <path d="M120 260c0-26.5 21.5-48 48-48s48 21.5 48 48" stroke="url(#cg-inv-pa)" strokeWidth="16" fill="none" strokeLinecap="round" />
      <circle cx="344" cy="148" r="48" fill="url(#cg-inv-pb)" />
      <path d="M296 260c0-26.5 21.5-48 48-48s48 21.5 48 48" stroke="url(#cg-inv-pb)" strokeWidth="16" fill="none" strokeLinecap="round" />
      <path d="M168 200 Q256 140 344 200" stroke="var(--cg-amber)" strokeWidth="10" fill="none" strokeLinecap="round" />
      <circle cx="256" cy="330" r="38" fill="var(--cg-amber)" />
      <path d="M218 410c0-21 17-38 38-38s38 17 38 38" stroke="var(--cg-amber)" strokeWidth="14" fill="none" strokeLinecap="round" />
    </svg>
  );
}

interface InviteInfo {
  email: string;
  contact_name?: string;
  relationship_type?: string;
  invite_expires_at: string;
}

const MISSING_TOKEN_ERROR =
  "This invitation link is incomplete. Open the link straight from your invitation email, or ask the parent to send a new one.";

function inviteLoadError(err: unknown): string {
  if (err instanceof APIError && err.status === 0) {
    return "We couldn't reach CommonGround. Check your connection and refresh the page.";
  }
  return 'This invitation has expired or was already used. Ask the parent who invited you to send a new one.';
}

function acceptError(err: unknown): string {
  if (err instanceof APIError) {
    if (err.status === 0) {
      return "We couldn't reach CommonGround. Check your connection and try again.";
    }
    if (err.status === 400 || err.status === 422) {
      // Backend detail for validation problems is short and user-facing
      // (e.g. password rules); show it when present.
      return err.message && !err.message.startsWith('HTTP ')
        ? err.message
        : "We couldn't create your account. Check your password and try again.";
    }
    if (err.status === 404 || err.status === 410) {
      return 'This invitation has expired or was already used. Ask the parent who invited you to send a new one.';
    }
  }
  return "We couldn't create your account. Try again in a few minutes.";
}

const inputClass =
  'w-full min-h-11 px-4 py-3 bg-card border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage outline-none transition-colors text-foreground placeholder:text-muted-foreground';

function CenteredCard({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="bg-card rounded-2xl border border-border p-8 max-w-md w-full text-center">
        {children}
      </div>
    </main>
  );
}

function AcceptInviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [isLoading, setIsLoading] = useState(Boolean(token));
  const [inviteInfo, setInviteInfo] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(token ? null : MISSING_TOKEN_ERROR);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isAdult, setIsAdult] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const info = await myCircleAPI.getInviteInfo(token);
        if (!cancelled) setInviteInfo(info);
      } catch (err: unknown) {
        console.error('Error loading invite:', err);
        if (!cancelled) setLoadError(inviteLoadError(err));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('Your password is too short. Use at least 8 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setError("The passwords don't match. Type the same password in both boxes.");
      return;
    }

    if (!isAdult) {
      setError('Circle contacts must be 18 or older. Tick the box to confirm you are.');
      return;
    }

    try {
      setIsSubmitting(true);
      const response = await myCircleAPI.acceptCircleInvite(
        token!,
        password,
        confirmPassword,
        isAdult
      );

      // Signed in: the session is an HttpOnly cookie the server just set.
      markSignedIn('circle', response.expires_in);
      localStorage.setItem('circle_user', JSON.stringify({
        userId: response.user_id,
        contactId: response.circle_contact_id,
        contactName: response.contact_name,
        familyFileId: response.family_file_id,
      }));

      setIsSuccess(true);

      // Redirect after a moment
      setTimeout(() => {
        router.push('/my-circle/contact/dashboard');
      }, 2000);
    } catch (err: unknown) {
      console.error('Error accepting invite:', err);
      setError(acceptError(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isLoading) {
    return (
      <CenteredCard>
        <div role="status">
          <Loader2 className="h-12 w-12 animate-spin text-cg-sage mx-auto mb-4" aria-hidden="true" />
          <p className="text-muted-foreground">Loading your invitation…</p>
        </div>
      </CenteredCard>
    );
  }

  if (loadError && !inviteInfo) {
    return (
      <CenteredCard>
        <XCircle className="h-16 w-16 text-cg-error mx-auto mb-4" aria-hidden="true" />
        <h1 className="text-2xl font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
          This invitation can&apos;t be used
        </h1>
        <p role="alert" className="text-muted-foreground mb-6">{loadError}</p>
        <Button asChild variant="outline">
          <Link href="/">Go to the home page</Link>
        </Button>
      </CenteredCard>
    );
  }

  if (isSuccess) {
    return (
      <CenteredCard>
        <div role="status">
          <div className="w-20 h-20 bg-cg-sage-subtle rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle className="h-12 w-12 text-cg-sage" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
            Welcome to Common<span className="text-cg-sage">Ground</span>
          </h1>
          <p className="text-muted-foreground mb-4">
            Your account is ready.
          </p>
          <p className="text-sm text-muted-foreground">Taking you to your dashboard…</p>
        </div>
      </CenteredCard>
    );
  }

  const errorId = error ? 'invite-error' : undefined;

  return (
    <main className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="bg-card rounded-2xl border border-border p-8 max-w-md w-full">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="flex justify-center mb-5">
            <CommonGroundLogo size={72} />
          </div>
          <h1 className="text-2xl font-bold text-foreground mb-1" style={{ fontFamily: 'var(--font-serif)' }}>
            Common<span className="text-cg-sage">Ground</span>
            <span className="block text-lg font-semibold text-cg-slate mb-2">Join the Circle</span>
          </h1>
          <p className="text-muted-foreground text-sm">
            You&apos;ve been invited to connect with a child
          </p>
        </div>

        {/* Invite Details */}
        {inviteInfo && (
          <div className="bg-cg-sage-subtle rounded-xl p-4 mb-6 border border-border">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-12 h-12 bg-card rounded-full flex items-center justify-center">
                <UserRound className="w-6 h-6 text-cg-sage" aria-hidden="true" />
              </div>
              <div>
                <p className="font-semibold text-foreground">
                  {inviteInfo.contact_name || 'Friend'}
                </p>
                {inviteInfo.relationship_type && (
                  <p className="text-sm text-muted-foreground capitalize">
                    {inviteInfo.relationship_type.replace('_', ' ')}
                  </p>
                )}
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              Email: <span className="font-medium text-foreground">{inviteInfo.email}</span>
            </p>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Password */}
          <div>
            <label htmlFor="invite-password" className="block text-sm font-medium text-foreground mb-1">
              Create password
            </label>
            <div className="relative">
              <input
                id="invite-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                aria-describedby={errorId}
                className={`${inputClass} pr-12`}
                required
                minLength={8}
              />
              <button aria-label={showPassword ? 'Hide password' : 'Show password'}
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
              >
                {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
              </button>
            </div>
          </div>

          {/* Confirm Password */}
          <div>
            <label htmlFor="invite-confirm-password" className="block text-sm font-medium text-foreground mb-1">
              Confirm password
            </label>
            <input
              id="invite-confirm-password"
              autoComplete="new-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Enter password again"
              aria-describedby={errorId}
              className={inputClass}
              required
              minLength={8}
            />
          </div>

          {/* Age confirmation: Circle contacts must be adults */}
          <div className="flex items-start gap-3">
            <input
              id="invite-age"
              type="checkbox"
              checked={isAdult}
              onChange={(e) => setIsAdult(e.target.checked)}
              aria-describedby="invite-age-hint"
              className="mt-1 h-5 w-5 shrink-0 rounded border-border accent-cg-sage"
              required
            />
            <div>
              <label htmlFor="invite-age" className="text-sm font-medium text-foreground">
                I am 18 or older
              </label>
              <p id="invite-age-hint" className="text-sm text-muted-foreground">
                Circle contacts must be adults. Brothers, sisters and cousins under 18 can&apos;t be Circle contacts.
              </p>
            </div>
          </div>

          {/* Error */}
          {error && (
            <div id="invite-error" role="alert" className="flex items-start gap-2 p-3 bg-cg-error-subtle border border-cg-error/30 rounded-xl text-cg-error text-sm">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Submit */}
          <Button type="submit" size="lg" disabled={isSubmitting} className="w-full">
            {isSubmitting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                Creating account…
              </>
            ) : (
              'Create account'
            )}
          </Button>
        </form>

        {/* Trust Badge */}
        <div className="mt-6 flex items-center justify-center gap-2 text-muted-foreground text-sm">
          <Shield className="h-4 w-4 text-cg-sage" aria-hidden="true" />
          <span>Messages are checked before a child sees them. Calls with children are monitored.</span>
        </div>

        {/* Login Link */}
        <div className="mt-6 text-center text-sm text-muted-foreground">
          Already have an account?{' '}
          <Link
            href="/my-circle/contact"
            className="inline-flex min-h-11 items-center text-cg-sage hover:text-cg-sage-dark font-medium underline transition-colors"
          >
            Sign in
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense
      fallback={
        <div role="status" className="min-h-screen bg-background flex flex-col items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-12 w-12 animate-spin text-cg-sage" aria-hidden="true" />
          <span>Loading your invitation…</span>
        </div>
      }
    >
      <AcceptInviteContent />
    </Suspense>
  );
}
