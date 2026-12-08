'use client';

/**
 * Wave 3 C1 / 3.5 D3 — Child-facing wallet page.
 *
 * Read-only view of the child's own balance + recent gifts. Authenticated
 * via child-user JWT (PIN login). Children can NOT initiate transfers here
 * — spending requires parent approval flows that haven't shipped yet.
 */

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Wallet,
  Gift,
  Sparkles,
  Loader2,
  RefreshCw,
  Heart,
} from 'lucide-react';
import { APIError, walletAPI, ChildWallet } from '@/lib/api';
import { safeCurrency } from '@/lib/format-utils';

export default function ChildWalletPage() {
  const router = useRouter();
  const [wallet, setWallet] = useState<ChildWallet | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // No wallet yet is not an error: a parent hasn't set one up.
  const [noWallet, setNoWallet] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await walletAPI.getMyChildWalletAsChild();
      setWallet(data);
      setNoWallet(false);
    } catch (err) {
      if (err instanceof APIError && err.status === 404) {
        setNoWallet(true);
        setWallet(null);
      } else {
        const message = err instanceof Error ? err.message : 'Could not load your wallet';
        setError(message);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // If the child hasn't logged in yet, bounce them to PIN login.
    const token = typeof window !== 'undefined' ? localStorage.getItem('child_token') : null;
    if (!token) {
      router.replace('/my-circle/child');
      return;
    }
    load();
  }, [router, load]);

  const handleRefresh = () => {
    setRefreshing(true);
    load();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-kid-go" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-kid-cream text-kid-ink">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-kid-cream border-b border-kid-line">
        <div className="max-w-3xl mx-auto flex items-center justify-between px-4 py-2">
          <button
            onClick={() => router.push('/my-circle/child/dashboard')}
            className="kid-target rounded-kid !px-3 flex items-center gap-2 text-kid-ink hover:bg-kid-wash text-lg font-semibold"
            style={{ fontFamily: 'var(--font-kid-body)' }}
          >
            <ArrowLeft className="h-6 w-6" aria-hidden="true" />
            Back
          </button>
          <h1
            className="!text-2xl text-kid-ink font-bold"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            My Wallet
          </h1>
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="kid-target rounded-full !p-0 flex items-center justify-center text-kid-info hover:bg-kid-info-wash disabled:opacity-50"
            aria-label="Check for new gifts"
          >
            <RefreshCw className={`h-6 w-6 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        {error && (
          <div role="alert" className="rounded-kid bg-kid-help-wash border border-kid-line text-kid-ink px-4 py-3 text-base">
            We couldn&apos;t open your wallet just now. Try again in a little while.
          </div>
        )}

        {noWallet && !error && (
          <section className="rounded-kid p-6 bg-kid-card border border-kid-line text-center">
            <Gift className="h-10 w-10 mx-auto text-kid-go" aria-hidden="true" />
            <h2
              className="mt-3 !text-2xl font-bold text-kid-ink"
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              No wallet yet
            </h2>
            <p className="mt-2 text-lg text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
              Your wallet isn&apos;t set up yet. Ask a parent to set it up for you.
            </p>
          </section>
        )}

        {wallet && (
          <>
            {/* Balance card */}
            <section
              className="rounded-kid p-6 bg-kid-go"
              aria-live="polite"
            >
              <div className="flex items-start justify-between">
                <div>
                  <p
                    className="text-white text-lg"
                    style={{ fontFamily: 'var(--font-kid-body)' }}
                  >
                    Hi {wallet.child_name || 'there'}, here&apos;s your money
                  </p>
                  <p
                    className="mt-2 text-5xl font-bold tracking-tight text-white"
                    style={{ fontFamily: 'var(--font-kid-heading)' }}
                  >
                    {safeCurrency(wallet.balance)}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-4 text-white text-base">
                    <span className="inline-flex items-center gap-1.5">
                      <Gift className="h-5 w-5" aria-hidden="true" />
                      {wallet.contribution_count ?? 0}{' '}
                      {wallet.contribution_count === 1 ? 'gift' : 'gifts'}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="h-5 w-5" aria-hidden="true" />
                      {safeCurrency(wallet.total_received)} in all
                    </span>
                  </div>
                </div>
                <div className="hidden sm:flex w-16 h-16 rounded-kid bg-kid-go-hover items-center justify-center">
                  <Wallet className="h-8 w-8 text-white" aria-hidden="true" />
                </div>
              </div>

              <p
                className="mt-5 text-white text-base"
                style={{ fontFamily: 'var(--font-kid-body)' }}
              >
                Ask a parent before you spend any of it.
              </p>
            </section>

            {/* Recent gifts */}
            <section>
              <h2
                className="text-kid-ink font-bold !text-xl mb-3"
                style={{ fontFamily: 'var(--font-kid-heading)' }}
              >
                Recent gifts
              </h2>

              {wallet.recent_contributions && wallet.recent_contributions.length > 0 ? (
                <ul className="space-y-3">
                  {wallet.recent_contributions.map((gift) => (
                    <li
                      key={gift.id}
                      className="rounded-kid border border-kid-line bg-kid-card px-4 py-4 flex items-start gap-3"
                    >
                      <div className="w-12 h-12 rounded-2xl bg-kid-warm flex items-center justify-center flex-shrink-0">
                        <Heart className="h-6 w-6 text-white" aria-hidden="true" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p
                            className="text-kid-ink text-lg font-semibold truncate"
                            style={{ fontFamily: 'var(--font-kid-body)' }}
                          >
                            {gift.contributor_name || 'A friend'}
                          </p>
                          <p
                            className="text-kid-go text-lg font-bold"
                            style={{ fontFamily: 'var(--font-kid-heading)' }}
                          >
                            +{safeCurrency(gift.net_amount ?? gift.amount)}
                          </p>
                        </div>
                        {gift.message && (
                          <p
                            className="text-kid-ink text-base mt-1 break-words"
                            style={{ fontFamily: 'var(--font-kid-body)' }}
                          >
                            &ldquo;{gift.message}&rdquo;
                          </p>
                        )}
                        {gift.purpose && (
                          <p className="text-kid-muted text-base mt-1">
                            For: {gift.purpose}
                          </p>
                        )}
                        {gift.status !== 'completed' && (
                          <p className="text-kid-warm text-base mt-1">
                            On its way. It will be here soon.
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="rounded-kid border border-kid-line bg-kid-wash px-4 py-8 text-center">
                  <Gift className="h-10 w-10 text-kid-warm mx-auto mb-2" aria-hidden="true" />
                  <p className="text-kid-ink text-lg">No gifts yet.</p>
                  <p className="text-kid-muted text-base mt-1">
                    When someone sends you one, it will show up here.
                  </p>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
