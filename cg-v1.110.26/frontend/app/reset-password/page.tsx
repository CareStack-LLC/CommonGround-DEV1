'use client';

import { useEffect, useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2, Lock, ArrowLeft, CheckCircle, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { authAPI } from '@/lib/api';
import { BrandMark } from '@/components/brand/brand-mark';

/* =============================================================================
   RESET PASSWORD PAGE
   Design: Organic Minimalist ("The Sanctuary of Truth")
   ============================================================================= */

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  // Token comes straight from the URL; derived so the form doesn't flash the
  // "invalid link" state on first render.
  const queryToken = searchParams.get('token') || searchParams.get('access_token');
  // Supabase recovery links put the token in the URL fragment
  // (#access_token=...&type=recovery), which useSearchParams can't see.
  const [hashToken, setHashToken] = useState<string | null>(null);
  const [hashChecked, setHashChecked] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const hash = window.location.hash.replace(/^#/, '');
    const fromHash = hash ? new URLSearchParams(hash).get('access_token') : null;
    if (fromHash) {
      // Don't leave the token in the address bar or browser history.
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    // The email link's callback (token_hash flow) verifies the link on the
    // server and lands here with no token in the URL: the recovery session is
    // in Supabase's cookies, so take its access token from there.
    const resolve = async () => {
      let t = fromHash;
      if (!t && !queryToken) {
        try {
          const { supabaseBrowser } = await import('@/lib/supabase-browser');
          const { data } = await supabaseBrowser.auth.getSession();
          t = data.session?.access_token ?? null;
        } catch {
          t = null;
        }
      }
      if (cancelled) return;
      if (t) setHashToken(t);
      setHashChecked(true);
    };
    void resolve();
    return () => {
      cancelled = true;
    };
  }, [queryToken]);
  const token = queryToken || hashToken;

  const validatePassword = (pwd: string): string | null => {
    if (pwd.length < 8) {
      return 'Your password is too short. Use at least 8 characters.';
    }
    if (!/[a-zA-Z]/.test(pwd)) {
      return 'Your password needs a letter. Add at least one letter and try again.';
    }
    if (!/\d/.test(pwd)) {
      return 'Your password needs a number. Add at least one number and try again.';
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    // Validate passwords match
    if (password !== confirmPassword) {
      setError("The passwords don't match. Type the same password in both boxes.");
      return;
    }

    // Validate password strength
    const passwordError = validatePassword(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }

    if (!token) {
      setError('This reset link is missing its code. Request a new reset link and try again.');
      return;
    }

    setIsLoading(true);

    try {
      await authAPI.resetPassword(token, password);
      setIsSuccess(true);
      // Redirect to login after 3 seconds
      setTimeout(() => {
        router.push('/login');
      }, 3000);
    } catch {
      setError("We couldn't reset your password. The link may have expired. Request a new reset link and try again.");
    } finally {
      setIsLoading(false);
    }
  };

  // Still reading the link's #fragment: avoid flashing the "invalid link" state.
  if (!token && !isSuccess && !hashChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center" role="status" aria-live="polite">
        <Loader2 className="h-6 w-6 animate-spin text-cg-sage" aria-hidden="true" />
        <span className="sr-only">Checking your reset link…</span>
      </div>
    );
  }

  // No token state
  if (!token && !isSuccess) {
    return (
      <div className="text-center">
        <div className="mx-auto w-16 h-16 rounded-full bg-cg-error-subtle flex items-center justify-center mb-6">
          <AlertCircle className="h-8 w-8 text-cg-error" aria-hidden="true" />
        </div>
        <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground mb-3">
          This reset link doesn't work
        </h1>
        <p className="text-muted-foreground mb-6">
          The link is incomplete or has expired. Request a new one and
          we'll email it to you.
        </p>
        <Link
          href="/forgot-password"
          className="inline-flex items-center gap-2 py-3 px-6 rounded-xl bg-cg-sage hover:bg-cg-sage-dark text-white font-medium transition-colors"
        >
          Request a new reset link
        </Link>
      </div>
    );
  }

  return (
    <>
      {isSuccess ? (
        /* Success State */
        <div className="text-center">
          <div className="mx-auto w-16 h-16 rounded-full bg-cg-success-subtle flex items-center justify-center mb-6">
            <CheckCircle className="h-8 w-8 text-cg-sage" aria-hidden="true" />
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground mb-3">
            Password reset
          </h1>
          <p className="text-muted-foreground mb-6">
            Your password has been changed. Taking you to sign in…
          </p>
          <Link
            href="/login"
            className="inline-flex items-center gap-2 py-3 px-6 rounded-xl bg-cg-sage hover:bg-cg-sage-dark text-white font-medium transition-colors"
          >
            Go to sign in
          </Link>
        </div>
      ) : (
        /* Form State */
        <>
          {/* Header */}
          <div className="text-center mb-8">
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground mb-2">
              Create a new password
            </h1>
            <p className="text-muted-foreground">
              Enter a new password for your account.
            </p>
          </div>

          {/* Error Message */}
          {error && (
            <div role="alert" className="mb-6 p-4 bg-cg-error-subtle border border-cg-error/20 rounded-xl">
              <p className="text-sm text-cg-error font-medium">{error}</p>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* New Password Field */}
            <div className="space-y-2">
              <label htmlFor="password" className="block text-sm font-medium text-foreground">
                New password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                </div>
                <input
                  id="password"
                  autoComplete="new-password"
                  aria-describedby="password-hint"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter new password"
                  required
                  disabled={isLoading}
                  className="w-full pl-12 pr-12 py-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-all disabled:opacity-50"
                />
                <button aria-label={showPassword ? 'Hide password' : 'Show password'}
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
                </button>
              </div>
              <p id="password-hint" className="text-sm text-muted-foreground">
                At least 8 characters, with letters and numbers
              </p>
            </div>

            {/* Confirm Password Field */}
            <div className="space-y-2">
              <label htmlFor="confirmPassword" className="block text-sm font-medium text-foreground">
                Confirm new password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                </div>
                <input
                  id="confirmPassword"
                  autoComplete="new-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  required
                  disabled={isLoading}
                  className="w-full pl-12 pr-12 py-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-all disabled:opacity-50"
                />
                <button aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showConfirmPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading || !password || !confirmPassword}
              className="w-full py-3.5 px-6 rounded-xl bg-cg-sage hover:bg-cg-sage-dark text-white font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  <span>Saving new password…</span>
                </>
              ) : (
                <span>Save new password</span>
              )}
            </button>
          </form>

          {/* Back to Login Link */}
          <div className="mt-6 text-center">
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center gap-2 text-sm text-cg-sage hover:text-cg-sage-dark transition-colors"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to sign in
            </Link>
          </div>
        </>
      )}
    </>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen flex flex-col bg-cg-sand">
      {/* Header */}
      <header className="relative z-10 p-6">
        <Link href="/" aria-label="CommonGround home" className="inline-flex items-center gap-2.5">
          <BrandMark size={40} />
          <span className="text-xl text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            <span className="font-bold">Common</span><span className="font-normal text-cg-sage">Ground</span>
          </span>
        </Link>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          {/* Card */}
          <div className="bg-card rounded-2xl border border-border p-8 sm:p-10">
            <Suspense fallback={
              <div role="status" className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
                <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
                <span>Loading reset form…</span>
              </div>
            }>
              <ResetPasswordForm />
            </Suspense>
          </div>

          {/* Help Text */}
          <div className="mt-8 text-center">
            <p className="text-sm text-muted-foreground">
              Need help? <Link href="/help" className="inline-flex min-h-11 items-center text-cg-sage underline hover:text-cg-sage-dark transition-colors">Contact support</Link>
            </p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 py-6 text-center">
        <div className="flex items-center justify-center gap-6 text-sm text-muted-foreground">
          <Link href="/legal/privacy" className="inline-flex min-h-11 items-center hover:text-cg-sage transition-colors">Privacy</Link>
          <Link href="/legal/terms" className="inline-flex min-h-11 items-center hover:text-cg-sage transition-colors">Terms</Link>
          <Link href="/help" className="inline-flex min-h-11 items-center hover:text-cg-sage transition-colors">Help</Link>
        </div>
      </footer>
    </div>
  );
}
