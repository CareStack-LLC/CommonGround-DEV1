'use client';

import { useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { Shield, X, CheckCircle2, Loader2 } from 'lucide-react';
import { useSosLift } from '@/lib/kid-sos-clearance';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

function subscribeToStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

function readHasChildToken(): boolean {
  return !!localStorage.getItem('child_token');
}

/**
 * Persistent "I need help" button visible on every KidSpace screen.
 * One tap tells both parents: in their in-app inbox, by email and by push
 * where they have it on. The child only sees "Your parents know" when the
 * server confirms at least one parent was told.
 * Kids should always have this escape hatch — never hide it behind a menu.
 */
export function ChildSosButton() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [note, setNote] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const pathname = usePathname() || '';
  const lift = useSosLift();

  // Read on every render, not once: the layout stays mounted across KidSpace
  // pages, and after a PIN sign-in the child lands on Home without a reload.
  const hasToken = useSyncExternalStore(subscribeToStorage, readHasChildToken, () => false);

  // Where the child was, for the parents' alert.
  const path = pathname;
  const context = path.includes('/chat') || path.includes('/messages')
    ? (path.includes('/messages') ? 'messages' : 'chat')
    : path.includes('/call') ? 'call'
    : path.includes('/movies') || path.includes('/theater') ? 'theater'
    : path.includes('/library') || path.includes('/stories') ? 'library'
    : path.includes('/arcade') ? 'arcade'
    : path.includes('/chores') ? 'chores'
    : path.includes('/rewards') ? 'rewards'
    : path.includes('/my-circle-page') || path.includes('/circle-contacts') ? 'people'
    : path.includes('/calendar') ? 'calendar'
    : path.includes('/wallet') ? 'wallet'
    : path.includes('/dashboard') ? 'home'
    : '';

  async function send() {
    setStatus('sending');
    setErrorText(null);
    const token = localStorage.getItem('child_token');
    if (!token) {
      setStatus('error');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/v1/circle-messages/child/sos`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ context, note }),
      });
      if (res.ok) {
        setStatus('sent');
        setTimeout(() => {
          setOpen(false);
          setStatus('idle');
          setNote('');
        }, 2200);
      } else {
        const data = await res.json().catch(() => null);
        setErrorText(typeof data?.detail === 'string' ? data.detail : null);
        setStatus('error');
      }
    } catch {
      setStatus('error');
    }
  }

  if (!hasToken) return null;

  return (
    <>
      {/* Floating button — always reachable */}
      <button
        onClick={() => setOpen(true)}
        aria-label="I need help"
        className="kid-target fixed right-5 z-[60] flex items-center gap-2 rounded-full border-4 border-kid-card bg-kid-help px-5 py-3 text-lg font-bold text-white shadow-md transition-colors hover:bg-[#8F1C13]"
        // Floats above the tab bar or message box so it never covers "Send".
        style={{ fontFamily: 'var(--portal-font-heading)', bottom: Math.max(20, lift + 12) }}
      >
        <Shield className="h-6 w-6" strokeWidth={2.5} aria-hidden="true" />
        <span>I need help</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="kid-sos-title"
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          style={{ background: 'var(--portal-overlay)' }}
          onClick={() => status === 'idle' && setOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-kid border border-kid-line bg-kid-card shadow-md"
          >
            <div className="relative bg-kid-help-wash p-6">
              <button
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="absolute right-3 top-3 flex items-center justify-center rounded-full bg-kid-card p-2 text-kid-ink transition-colors hover:bg-kid-wash"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="mb-2 flex items-center gap-3 pr-12">
                <Shield className="h-8 w-8 text-kid-help" strokeWidth={2.5} aria-hidden="true" />
                <h2
                  id="kid-sos-title"
                  className="text-2xl font-bold text-kid-ink"
                  style={{ fontFamily: 'var(--portal-font-heading)' }}
                >
                  Need help?
                </h2>
              </div>
              <p className="text-base leading-relaxed text-kid-ink">
                Tap the big button and we&apos;ll tell both your parents right away.
                Asking for help is always okay.
              </p>
            </div>

            <div className="space-y-4 p-6">
              {status === 'sent' ? (
                <div className="flex flex-col items-center gap-3 py-6">
                  <CheckCircle2 className="h-14 w-14 text-kid-go" strokeWidth={2} aria-hidden="true" />
                  <p className="text-center text-xl font-bold text-kid-ink" role="status">
                    Your parents know
                  </p>
                  <p className="text-center text-base text-kid-muted">
                    They&apos;ll check on you soon. You did the right thing.
                  </p>
                </div>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-1.5 block text-base font-semibold text-kid-ink">
                      Want to say more? You don&apos;t have to.
                    </span>
                    <textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Just the button is enough."
                      maxLength={500}
                      rows={3}
                      disabled={status === 'sending'}
                      className="w-full resize-none rounded-2xl border-2 border-kid-line bg-kid-card p-3 text-base text-kid-ink outline-none placeholder:text-kid-muted focus:border-kid-help"
                    />
                  </label>

                  <button
                    onClick={send}
                    disabled={status === 'sending'}
                    className="kid-target flex w-full items-center justify-center gap-2 rounded-kid bg-kid-help py-4 text-lg font-bold text-white transition-colors hover:bg-[#8F1C13] disabled:opacity-70"
                    style={{ fontFamily: 'var(--portal-font-heading)' }}
                  >
                    {status === 'sending' ? (
                      <>
                        <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                        Telling them…
                      </>
                    ) : (
                      <>
                        <Shield className="h-6 w-6" strokeWidth={2.5} aria-hidden="true" />
                        Tell my parents now
                      </>
                    )}
                  </button>

                  {status === 'error' && (
                    <p className="text-center text-base font-medium text-kid-help" role="alert">
                      {errorText ||
                        'That didn\u2019t send. Try once more, or go and find a grown-up you trust.'}
                    </p>
                  )}

                  <div className="border-t border-kid-line pt-3 text-center text-base text-kid-muted">
                    If you&apos;re in danger right now, call <strong className="text-kid-ink">911</strong>.
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
