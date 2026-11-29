'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, KeyRound, CheckCircle2, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

const inputClass =
  'w-full min-h-11 border border-border bg-card rounded-xl px-3 py-2.5 text-base text-foreground focus:border-cg-sage focus:ring-2 focus:ring-cg-sage/30 outline-none transition';

function CircleResetPasswordInner() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);

  const missingToken = !token;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (password.length < 8) {
      setMessage('Your password is too short. Use at least 8 characters.');
      setStatus('error');
      return;
    }
    if (password !== confirm) {
      setMessage("The passwords don't match. Type the same password in both boxes.");
      setStatus('error');
      return;
    }
    setStatus('working');
    try {
      const res = await fetch(`${API_BASE}/api/v1/my-circle/circle-users/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, new_password: password }),
      });
      if (res.ok) {
        setStatus('done');
        setTimeout(() => router.push('/my-circle/contact'), 2500);
      } else {
        const body = await res.json().catch(() => ({}));
        setMessage(body?.detail || 'That link has expired or doesn’t work. Request a new reset link and try again.');
        setStatus('error');
      }
    } catch {
      setMessage("We couldn't reach CommonGround. Check your connection and try again.");
      setStatus('error');
    }
  }

  const errorId = status === 'error' && message ? 'circle-reset-error' : undefined;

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
              <KeyRound className="w-6 h-6 text-cg-sage" aria-hidden="true" />
              <h1 className="text-2xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                Set a new password
              </h1>
            </div>
            <p className="text-muted-foreground text-sm leading-relaxed">
              Choose something you&apos;ll remember. The reset link expires 30 minutes after it was sent.
            </p>
          </div>

          <div className="p-6">
            {missingToken ? (
              <div className="text-center space-y-3 py-4">
                <p className="font-bold text-foreground">This link is incomplete.</p>
                <p className="text-sm text-muted-foreground">
                  Open the link directly from your reset email, or request a new one.
                </p>
                {/* Fixed: previously pointed at /my-circle/forgot-password, which doesn't exist. */}
                <Button asChild className="mt-2">
                  <Link href="/my-circle/contact/forgot-password">Request a new link</Link>
                </Button>
              </div>
            ) : status === 'done' ? (
              <div role="status" className="text-center space-y-3 py-4">
                <div className="inline-flex w-14 h-14 items-center justify-center rounded-full bg-cg-sage-subtle">
                  <CheckCircle2 className="w-8 h-8 text-cg-sage" aria-hidden="true" />
                </div>
                <p className="font-bold text-lg text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                  Password updated
                </p>
                <p className="text-sm text-muted-foreground">Taking you back to sign in…</p>
              </div>
            ) : (
              <form onSubmit={onSubmit} className="space-y-4">
                <div>
                  <label htmlFor="circle-new-password" className="text-sm font-semibold text-foreground mb-1.5 block">
                    New password
                  </label>
                  <div className="relative">
                    <input
                      id="circle-new-password"
                      type={show ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={status === 'working'}
                      aria-describedby={['circle-new-password-hint', errorId].filter(Boolean).join(' ')}
                      className={`${inputClass} pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShow((v) => !v)}
                      aria-label={show ? 'Hide password' : 'Show password'}
                      className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-muted-foreground hover:text-foreground rounded-lg transition-colors"
                    >
                      {show ? <EyeOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}
                    </button>
                  </div>
                  <p id="circle-new-password-hint" className="text-sm text-muted-foreground mt-1">At least 8 characters.</p>
                </div>

                <div>
                  <label htmlFor="circle-confirm-password" className="text-sm font-semibold text-foreground mb-1.5 block">
                    Confirm new password
                  </label>
                  <input
                    id="circle-confirm-password"
                    type={show ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    disabled={status === 'working'}
                    aria-describedby={errorId}
                    className={inputClass}
                  />
                </div>

                {status === 'error' && message && (
                  <p id="circle-reset-error" role="alert" className="flex items-start gap-2 text-sm text-cg-error font-medium">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    {message}
                  </p>
                )}

                <Button type="submit" size="lg" disabled={status === 'working'} className="w-full">
                  {status === 'working' ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                      Saving new password…
                    </>
                  ) : (
                    'Save new password'
                  )}
                </Button>
              </form>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

export default function CircleResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div role="status" className="min-h-screen flex flex-col items-center justify-center gap-2 bg-background text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin text-cg-sage" aria-hidden="true" />
          <span>Loading reset form…</span>
        </div>
      }
    >
      <CircleResetPasswordInner />
    </Suspense>
  );
}
