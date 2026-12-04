'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2, Eye, EyeOff, Shield, AlertCircle } from 'lucide-react';
import { myCircleAPI, APIError } from '@/lib/api';
import { Button } from '@/components/ui/button';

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
      <defs>
        <linearGradient id="cg-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--cg-slate-subtle)" />
          <stop offset="100%" stopColor="var(--border)" />
        </linearGradient>
        <linearGradient id="cg-parent-a" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--cg-sage-light)" />
          <stop offset="100%" stopColor="var(--cg-sage)" />
        </linearGradient>
        <linearGradient id="cg-parent-b" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--cg-slate-light)" />
          <stop offset="100%" stopColor="var(--cg-slate)" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="120" fill="url(#cg-bg)" />
      {/* Left parent */}
      <circle cx="168" cy="148" r="48" fill="url(#cg-parent-a)" />
      <path d="M118 218 Q168 258 218 218" stroke="url(#cg-parent-a)" strokeWidth="16" strokeLinecap="round" fill="none" />
      {/* Right parent */}
      <circle cx="344" cy="148" r="48" fill="url(#cg-parent-b)" />
      <path d="M294 218 Q344 258 394 218" stroke="url(#cg-parent-b)" strokeWidth="16" strokeLinecap="round" fill="none" />
      {/* Golden arch */}
      <path d="M218 168 Q256 104 294 168" stroke="var(--cg-amber)" strokeWidth="10" strokeLinecap="round" fill="none" opacity="0.95" />
      {/* Child */}
      <circle cx="256" cy="330" r="38" fill="var(--cg-amber)" />
      <path d="M218 382 Q256 414 294 382" stroke="var(--cg-amber)" strokeWidth="12" strokeLinecap="round" fill="none" />
    </svg>
  );
}

function loginErrorMessage(err: unknown): string {
  if (err instanceof APIError) {
    if (err.status === 400 || err.status === 401 || err.status === 403 || err.status === 404) {
      return "That email and password don't match. Check them and try again, or reset your password.";
    }
    if (err.status === 429) {
      return 'Too many sign-in attempts. Wait a few minutes, then try again.';
    }
    if (err.status === 0) {
      return "We couldn't reach CommonGround. Check your connection and try again.";
    }
  }
  return "We couldn't sign you in right now. Try again in a few minutes.";
}

const inputClass =
  'w-full min-h-11 px-4 py-3 bg-card border border-border rounded-xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage outline-none transition-colors text-foreground placeholder:text-muted-foreground';

function CircleContactLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Pre-fill email from URL parameter if provided
  const [email, setEmail] = useState(() => searchParams.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!email || !password) {
      setError('Enter your email and password to sign in.');
      return;
    }

    try {
      setIsLoading(true);
      const response = await myCircleAPI.circleUserLogin(email, password);

      // Store the token and user info
      localStorage.setItem('circle_token', response.access_token);
      localStorage.setItem('circle_user', JSON.stringify({
        userId: response.user_id,
        contactId: response.circle_contact_id,
        contactName: response.contact_name,
        familyFileId: response.family_file_id,
        childIds: response.child_ids,
      }));
      localStorage.setItem('circle_login_data', JSON.stringify({
        terms_accepted: response.terms_accepted,
        terms_accepted_at: response.terms_accepted_at,
      }));

      // Route based on terms acceptance
      if (!response.terms_accepted) {
        router.push('/my-circle/contact/terms');
      } else {
        router.push('/my-circle/contact/dashboard');
      }
    } catch (err: unknown) {
      console.error('Login error:', err);
      setError(loginErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="bg-card rounded-2xl border border-border p-8 max-w-md w-full">
        {/* Header */}
        <div className="text-center mb-8">
          {/* CommonGround Logo */}
          <div className="flex justify-center mb-5">
            <CommonGroundLogo size={72} />
          </div>

          {/* Brand Name */}
          <h1 className="text-2xl font-bold text-foreground mb-1" style={{ fontFamily: 'var(--font-serif)' }}>
            Common<span className="text-cg-sage">Ground</span>
            <span className="block text-lg font-semibold text-cg-slate">Circle</span>
          </h1>
          <p className="text-muted-foreground mt-2 text-sm">
            Sign in to connect with your family
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Email */}
          <div>
            <label htmlFor="circle-email" className="block text-sm font-medium text-foreground mb-1">
              Email
            </label>
            <input
              id="circle-email"
              autoComplete="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="your@email.com"
              aria-describedby={error ? 'circle-login-error' : undefined}
              className={inputClass}
              required
            />
          </div>

          {/* Password */}
          <div>
            <label htmlFor="circle-password" className="block text-sm font-medium text-foreground mb-1">
              Password
            </label>
            <div className="relative">
              <input
                id="circle-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                aria-describedby={error ? 'circle-login-error' : undefined}
                className={`${inputClass} pr-12`}
                required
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

          {/* Error */}
          {error && (
            <div id="circle-login-error" role="alert" className="flex items-start gap-2 p-3 bg-cg-error-subtle border border-cg-error/30 rounded-xl text-cg-error text-sm">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Submit */}
          <Button type="submit" size="lg" disabled={isLoading} className="w-full">
            {isLoading ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                Signing in…
              </>
            ) : (
              'Sign in'
            )}
          </Button>
        </form>

        {/* Forgot Password */}
        <div className="mt-4 text-center">
          <Link
            href="/my-circle/contact/forgot-password"
            className="inline-flex min-h-11 items-center text-sm text-cg-sage hover:text-cg-sage-dark font-medium underline transition-colors"
          >
            Forgot your password?
          </Link>
        </div>

        {/* Trust Badge */}
        <div className="mt-6 flex items-center justify-center gap-2 text-muted-foreground text-sm">
          <Shield className="h-4 w-4 text-cg-sage" aria-hidden="true" />
          <span>Messages are checked before a child sees them. Calls with children are monitored.</span>
        </div>

        {/* Help Text */}
        <div className="mt-6 text-center text-sm text-muted-foreground">
          <p>
            Don&apos;t have an account? You need an invitation from a parent.
          </p>
          <p className="mt-2">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center text-cg-sage hover:text-cg-sage-dark font-medium underline transition-colors"
            >
              Go to the home page
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}

export default function CircleContactLoginPage() {
  return (
    <Suspense fallback={
      <div role="status" className="min-h-screen bg-background flex flex-col items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
        <span>Loading sign-in…</span>
      </div>
    }>
      <CircleContactLoginContent />
    </Suspense>
  );
}
