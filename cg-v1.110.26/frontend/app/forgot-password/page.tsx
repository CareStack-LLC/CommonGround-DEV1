'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Loader2, Mail, ArrowLeft, CheckCircle } from 'lucide-react';
import { authAPI } from '@/lib/api';
import { BrandMark } from '@/components/brand/brand-mark';

/* =============================================================================
   FORGOT PASSWORD PAGE
   Design: Organic Minimalist ("The Sanctuary of Truth")
   ============================================================================= */

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      await authAPI.requestPasswordReset(email);
      setIsSuccess(true);
    } catch {
      // Even if the email doesn't exist, show success for security
      // This prevents email enumeration attacks
      setIsSuccess(true);
    } finally {
      setIsLoading(false);
    }
  };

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
            {isSuccess ? (
              /* Success State */
              <div className="text-center">
                <div className="mx-auto w-16 h-16 rounded-full bg-cg-success-subtle flex items-center justify-center mb-6">
                  <CheckCircle className="h-8 w-8 text-cg-sage" aria-hidden="true" />
                </div>
                <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground mb-3">
                  Check your email
                </h1>
                <p className="text-muted-foreground mb-6">
                  If an account exists for <span className="font-medium text-foreground">{email}</span>,
                  we've sent password reset instructions to your inbox.
                </p>
                <p className="text-sm text-muted-foreground mb-8">
                  No email after a few minutes? Check your spam folder, or try again with a different email address.
                </p>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 py-3 px-6 rounded-xl bg-cg-sage hover:bg-cg-sage-dark text-white font-medium transition-colors"
                >
                  <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                  Back to sign in
                </Link>
              </div>
            ) : (
              /* Form State */
              <>
                {/* Header */}
                <div className="text-center mb-8">
                  <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground mb-2">
                    Reset your password
                  </h1>
                  <p className="text-muted-foreground">
                    Enter your email address and we'll send you instructions to reset your password.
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
                  {/* Email Field */}
                  <div className="space-y-2">
                    <label htmlFor="email" className="block text-sm font-medium text-foreground">
                      Email address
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
                        disabled={isLoading}
                        className="w-full pl-12 pr-4 py-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-all disabled:opacity-50"
                      />
                    </div>
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={isLoading || !email}
                    className="w-full py-3.5 px-6 rounded-xl bg-cg-sage hover:bg-cg-sage-dark text-white font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                        <span>Sending reset link…</span>
                      </>
                    ) : (
                      <span>Send reset link</span>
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
