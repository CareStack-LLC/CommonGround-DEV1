'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Mail, CheckCircle2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

export default function CircleForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'working' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setStatus('working');
    setMessage(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/my-circle/circle-users/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      // Backend returns success for unknown emails too (enumeration protection)
      if (res.ok || res.status === 202) {
        setStatus('sent');
      } else {
        const body = await res.json().catch(() => ({}));
        setMessage(body?.detail || "We couldn't send the email. Try again in a few minutes.");
        setStatus('error');
      }
    } catch {
      setMessage("We couldn't reach CommonGround. Check your connection and try again.");
      setStatus('error');
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-background">
      <div className="w-full max-w-md">
        <Link
          href="/my-circle/contact"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground mb-4 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Back to sign in
        </Link>

        <div className="bg-card rounded-2xl border border-border overflow-hidden">
          <div className="bg-cg-sage-subtle border-b border-border p-6">
            <div className="flex items-center gap-3 mb-2">
              <Mail className="w-6 h-6 text-cg-sage" aria-hidden="true" />
              <h1 className="text-2xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                Forgot your password?
              </h1>
            </div>
            <p className="text-muted-foreground text-sm leading-relaxed">
              Enter the email you used to join your child&apos;s Circle and we&apos;ll send a reset link.
            </p>
          </div>

          <div className="p-6">
            {status === 'sent' ? (
              <div role="status" className="text-center space-y-3 py-4">
                <div className="inline-flex w-14 h-14 items-center justify-center rounded-full bg-cg-sage-subtle">
                  <CheckCircle2 className="w-8 h-8 text-cg-sage" aria-hidden="true" />
                </div>
                <p className="font-bold text-lg text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                  Check your inbox
                </p>
                <p className="text-sm text-muted-foreground">
                  If <span className="font-mono text-foreground">{email}</span> is on file,
                  you&apos;ll have a reset link within a few minutes. The link expires in 30 minutes.
                </p>
                <Button asChild variant="outline" className="mt-4">
                  <Link href="/my-circle/contact">Back to sign in</Link>
                </Button>
              </div>
            ) : (
              <form onSubmit={onSubmit} className="space-y-4">
                <div>
                  <label htmlFor="circle-forgot-email" className="text-sm font-semibold text-foreground mb-1.5 block">
                    Email address
                  </label>
                  <input
                    id="circle-forgot-email"
                    autoComplete="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={status === 'working'}
                    placeholder="you@example.com"
                    aria-invalid={status === 'error' ? true : undefined}
                    aria-describedby={status === 'error' && message ? 'circle-forgot-error' : undefined}
                    className="w-full min-h-11 border border-border bg-card rounded-xl px-3 py-2.5 text-base text-foreground focus:border-cg-sage focus:ring-2 focus:ring-cg-sage/30 outline-none transition"
                  />
                </div>

                {status === 'error' && message && (
                  <p id="circle-forgot-error" role="alert" className="flex items-start gap-2 text-sm text-cg-error font-medium">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    {message}
                  </p>
                )}

                <Button
                  type="submit"
                  size="lg"
                  disabled={status === 'working' || !email.trim()}
                  className="w-full"
                >
                  {status === 'working' ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                      Sending reset link…
                    </>
                  ) : (
                    'Send reset link'
                  )}
                </Button>
              </form>
            )}
          </div>
        </div>

        <p className="text-center text-sm text-muted-foreground mt-6">
          Need help? Email{' '}
          <a href="mailto:support@commonground.family" className="inline-flex min-h-11 items-center font-semibold text-cg-sage underline hover:text-cg-sage-dark">
            support@commonground.family
          </a>
        </p>
      </div>
    </main>
  );
}
