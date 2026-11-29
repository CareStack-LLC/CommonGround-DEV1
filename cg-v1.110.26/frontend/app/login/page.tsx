'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { APIError } from '@/lib/api';
import { signInWithGoogle } from '@/lib/supabase';
import { Loader2, Mail, Lock, ArrowRight, AlertCircle } from 'lucide-react';
import { trackLogin } from '@/lib/analytics';

/** Turn a failed sign-in into "what happened → what to do" copy. */
function loginErrorMessage(err: unknown): string {
  if (err instanceof APIError) {
    if (err.status === 400 || err.status === 401) {
      return "That email and password don't match. Check them and try again, or reset your password.";
    }
    if (err.status === 403) {
      return "This account can't sign in right now. Contact support and we'll help you get back in.";
    }
    if (err.status === 429) {
      return 'Too many sign-in attempts. Wait a few minutes, then try again.';
    }
    if (err.status === 409 || err.status === 503) {
      return "We couldn't sign you in just now. Wait a moment and try again.";
    }
  }
  return "We couldn't sign you in. Check your connection and try again.";
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<boolean>(false);

  const handleGoogleSignIn = async () => {
    setError('');
    setOauthLoading(true);
    try {
      trackLogin('google');
      await signInWithGoogle();
    } catch (err) {
      console.error('Google sign-in failed:', err);
      setError("We couldn't start Google sign-in. Try again, or sign in with your email and password.");
      setOauthLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const { user: loggedInUser, profile } = await login(email, password);
      trackLogin('email');
      const explicitRedirect = searchParams.get('redirect');
      // If no explicit redirect, route by user type: admin → superadmin, professional → pro portal, else → dashboard
      const redirectTo = explicitRedirect || (
        loggedInUser?.is_admin ? '/superadmin' :
        profile?.is_professional ? '/professional/dashboard' :
        '/dashboard'
      );
      router.push(redirectTo);
    } catch (err) {
      setError(loginErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* On-brand botanical background, kept faint so text stays readable */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
        <div
          className="absolute inset-0 bg-cover bg-center opacity-[0.08] sm:opacity-[0.12]"
          style={{ backgroundImage: "url('/images/auth-bg.png')" }}
        />
      </div>

      {/* Header — centered logo */}
      <header className="relative z-10 pt-10 pb-2 flex justify-center">
        <Link
          href="/"
          className="inline-flex flex-col items-center gap-3 text-foreground hover:text-[var(--portal-primary)] transition-colors group"
        >
          <svg className="w-[72px] h-[72px] sm:w-[80px] sm:h-[80px]" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <defs>
              <linearGradient id="login-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--cg-slate-subtle)" />
                <stop offset="100%" stopColor="var(--border)" />
              </linearGradient>
              <linearGradient id="login-lf" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--cg-sage-light)" />
                <stop offset="100%" stopColor="var(--cg-sage)" />
              </linearGradient>
              <linearGradient id="login-rf" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--cg-slate-light)" />
                <stop offset="100%" stopColor="var(--cg-slate)" />
              </linearGradient>
            </defs>
            <rect width="512" height="512" rx="120" fill="url(#login-bg)" />
            <circle cx="168" cy="148" r="48" fill="url(#login-lf)" />
            <path d="M118 218 Q168 258 218 218" stroke="url(#login-lf)" strokeWidth="16" strokeLinecap="round" fill="none" />
            <circle cx="344" cy="148" r="48" fill="url(#login-rf)" />
            <path d="M294 218 Q344 258 394 218" stroke="url(#login-rf)" strokeWidth="16" strokeLinecap="round" fill="none" />
            <path d="M218 168 Q256 104 294 168" stroke="var(--cg-amber)" strokeWidth="10" strokeLinecap="round" fill="none" opacity="0.95" />
            <circle cx="256" cy="330" r="38" fill="var(--cg-amber)" />
            <path d="M218 382 Q256 414 294 382" stroke="var(--cg-amber)" strokeWidth="12" strokeLinecap="round" fill="none" />
          </svg>
          <span
            className="text-2xl sm:text-3xl tracking-tight"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            <span className="font-bold text-foreground">Common</span><span className="font-normal text-cg-sage">Ground</span>
          </span>
        </Link>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          {/* Welcome Card */}
          <div className="bg-card rounded-2xl border border-border p-8 sm:p-10">
            {/* Header */}
            <div className="text-center mb-8">
              <h1
                className="text-3xl sm:text-4xl font-bold text-foreground mb-3"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Welcome back
              </h1>
              <p className="text-muted-foreground text-base">
                Sign in to see your schedule, messages and expenses.
              </p>
            </div>

            {/* Error Message */}
            {error && (
              <div id="login-error" role="alert" className="mb-6 p-4 bg-cg-error-subtle border border-cg-error/30 rounded-xl flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-sm text-cg-error-dark font-medium">{error}</p>
              </div>
            )}

            {/* Login Form */}
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Email Field */}
              <div className="space-y-2">
                <label htmlFor="email" className="block text-sm font-semibold text-foreground">
                  Email
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                    <Mail className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <input autoComplete="email"
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? 'login-error' : undefined}
                    disabled={isLoading}
                    className="w-full min-h-[44px] pl-12 pr-4 py-3.5 rounded-xl border border-input bg-card text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-[var(--portal-primary)] focus:ring-2 focus:ring-[var(--portal-primary)]/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Password Field */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="password" className="block text-sm font-semibold text-foreground">
                    Password
                  </label>
                  <Link
                    href="/forgot-password"
                    className="inline-flex items-center min-h-[44px] text-sm text-[var(--portal-primary)] hover:text-cg-slate font-medium transition-colors"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                    <Lock className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <input autoComplete="current-password"
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? 'login-error' : undefined}
                    disabled={isLoading}
                    className="w-full min-h-[44px] pl-12 pr-4 py-3.5 rounded-xl border border-input bg-card text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-[var(--portal-primary)] focus:ring-2 focus:ring-[var(--portal-primary)]/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isLoading || oauthLoading}
                className="w-full min-h-[44px] py-4 px-6 rounded-xl bg-cg-sage hover:bg-cg-sage-dark text-white font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                    <span>Signing in…</span>
                  </>
                ) : (
                  <>
                    <span>Sign in</span>
                    <ArrowRight className="h-5 w-5" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            {/* Divider */}
            <div className="relative my-7">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center">
                <span className="bg-card px-4 text-sm text-muted-foreground font-medium">
                  or continue with
                </span>
              </div>
            </div>

            {/* OAuth Buttons */}
            <div className="flex flex-col gap-3">
              {/* Google Sign In */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isLoading || oauthLoading}
                className="flex items-center justify-center gap-2 min-h-[44px] py-3.5 px-4 rounded-xl border border-input bg-card hover:bg-muted transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {oauthLoading ? (
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
                ) : (
                  // Google's logo colours are required by its brand rules, so they stay as hex.
                  <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                )}
                <span className="text-sm font-semibold text-foreground">Continue with Google</span>
              </button>
            </div>

            {/* Register Divider */}
            <div className="relative my-8">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center">
                <span className="bg-card px-4 text-sm text-muted-foreground font-medium">
                  New to CommonGround?
                </span>
              </div>
            </div>

            {/* Register Link */}
            <Link
              href="/early-access"
              className="block w-full min-h-[44px] py-4 px-6 rounded-xl border border-cg-sage text-cg-sage hover:bg-cg-sage-subtle font-semibold transition-colors text-center"
            >
              Create an account
            </Link>
          </div>

          {/* Trust Indicators */}
          <div className="mt-8 text-center">
            <div className="flex flex-wrap items-center justify-center gap-6 text-muted-foreground">
              <div className="flex items-center gap-2">
                <svg className="h-5 w-5 text-cg-sage" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                  <path fillRule="evenodd" d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                </svg>
                <span className="text-sm font-medium">Secure</span>
              </div>
              <div className="flex items-center gap-2">
                <svg className="h-5 w-5 text-cg-amber" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                </svg>
                <span className="text-sm font-medium">Court-ready</span>
              </div>
              <div className="flex items-center gap-2">
                <svg className="h-5 w-5 text-cg-sage" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                  <path fillRule="evenodd" d="M3.172 5.172a4 4 0 015.656 0L10 6.343l1.172-1.171a4 4 0 115.656 5.656L10 17.657l-6.828-6.829a4 4 0 010-5.656z" clipRule="evenodd" />
                </svg>
                <span className="text-sm font-medium">Child-focused</span>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 py-6 text-center">
        <div className="flex items-center justify-center gap-6 text-sm text-muted-foreground">
          <Link href="/legal/privacy" className="hover:text-[var(--portal-primary)] transition-colors font-medium">Privacy</Link>
          <Link href="/legal/terms" className="hover:text-[var(--portal-primary)] transition-colors font-medium">Terms</Link>
          <Link href="/help" className="hover:text-[var(--portal-primary)] transition-colors font-medium">Help</Link>
        </div>
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="flex items-center justify-center min-h-screen" role="status" aria-label="Loading sign-in"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage-dark" aria-hidden="true" /></div>}>
      <LoginContent />
    </Suspense>
  );
}
