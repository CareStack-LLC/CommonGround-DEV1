'use client';

/**
 * Wave 3 C3 — Child-facing Rewards Store.
 *
 * Two tabs:
 *   Shop             — catalog of rewards the parent has created.
 *                      Child taps "Redeem" to spend wallet balance.
 *   My redemptions   — history of what they've redeemed,
 *                      with status pills (waiting / delivered / cancelled).
 *
 * Auth: requires a child JWT in localStorage (same gate as wallet / chores
 * pages). On redemption success we refresh the wallet balance header so
 * the child sees the new total immediately.
 */

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Gift,
  Loader2,
  PartyPopper,
  RefreshCw,
  Sparkles,
  Store,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import {
  rewardsAPI,
  walletAPI,
  Reward,
  RewardRedemption,
  ChildWallet,
} from '@/lib/api';
import { safeCurrency } from '@/lib/format-utils';

type Tab = 'shop' | 'mine';

function redemptionStatusLabel(status: RewardRedemption['status']) {
  switch (status) {
    case 'requested':
      return 'Waiting for parent';
    case 'fulfilled':
      return 'You got it';
    case 'cancelled':
      return 'Cancelled';
  }
}

function redemptionStatusClass(status: RewardRedemption['status']) {
  switch (status) {
    case 'requested':
      return 'bg-kid-info-wash text-kid-info';
    case 'fulfilled':
      return 'bg-kid-go-wash text-kid-go';
    case 'cancelled':
      return 'bg-kid-wash text-kid-muted';
  }
}

export default function ChildRewardsPage() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('shop');
  const [catalog, setCatalog] = useState<Reward[]>([]);
  const [redemptions, setRedemptions] = useState<RewardRedemption[]>([]);
  const [wallet, setWallet] = useState<ChildWallet | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [redeemingId, setRedeemingId] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [cat, mine, w] = await Promise.all([
        rewardsAPI.listCatalogAsChild(),
        rewardsAPI.listMyRedemptionsAsChild(),
        walletAPI.getMyChildWalletAsChild().catch(() => null),
      ]);
      setCatalog(cat);
      setRedemptions(mine);
      setWallet(w);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load rewards');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('child_token') : null;
    if (!token) {
      router.replace('/my-circle/child');
      return;
    }
    load();
  }, [router, load]);

  const handleRedeem = async (reward: Reward) => {
    setRedeemingId(reward.id);
    setNotice(null);
    setError(null);
    try {
      const created = await rewardsAPI.redeemRewardAsChild(reward.id);
      setRedemptions((prev) => [created, ...prev]);
      // Refresh wallet + catalog (stock may have changed)
      try {
        const [w, cat] = await Promise.all([
          walletAPI.getMyChildWalletAsChild(),
          rewardsAPI.listCatalogAsChild(),
        ]);
        setWallet(w);
        setCatalog(cat);
      } catch {
        /* non-fatal */
      }
      setCelebrate(reward.title);
      // Auto-hide celebratory banner
      window.setTimeout(() => setCelebrate(null), 4000);
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : "That didn't work. Try again in a little while."

      );
    } finally {
      setRedeemingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-kid-cream text-kid-ink">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-kid-cream border-b border-kid-line">
        <div className="max-w-3xl mx-auto flex items-center justify-between px-4 py-2">
          <button
            onClick={() => router.push('/my-circle/child/dashboard')}
            className="kid-target rounded-kid !px-3 flex items-center gap-2 text-kid-ink hover:bg-kid-wash text-lg font-semibold"
          >
            <ArrowLeft className="h-6 w-6" aria-hidden="true" />
            Back
          </button>
          <h1
            className="!text-2xl text-kid-ink font-bold"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            Rewards Store
          </h1>
          <button
            onClick={load}
            className="kid-target rounded-full !p-0 flex items-center justify-center text-kid-info hover:bg-kid-info-wash"
            aria-label="Refresh"
          >
            <RefreshCw className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>

        <div className="max-w-3xl mx-auto px-4 pb-3 flex gap-2" role="tablist">
          {(['shop', 'mine'] as Tab[]).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`!py-2 rounded-full text-lg font-semibold transition-colors flex items-center gap-2 ${
                tab === t
                  ? 'bg-kid-go text-white'
                  : 'bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash'
              }`}
            >
              {t === 'shop' ? (
                <>
                  <Store className="h-5 w-5" aria-hidden="true" />
                  Shop
                </>
              ) : (
                <>
                  <Gift className="h-5 w-5" aria-hidden="true" />
                  My rewards
                </>
              )}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-5 space-y-4">
        {/* Celebration banner */}
        {celebrate && (
          <div
            className="rounded-kid bg-kid-go px-4 py-4 flex items-center gap-3"
            aria-live="polite"
          >
            <PartyPopper className="h-7 w-7 text-white flex-shrink-0" aria-hidden="true" />
            <p
              className="text-white font-semibold text-lg"
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              Nice one! You picked <span className="font-bold">{celebrate}</span>.
              A parent will get it to you soon.
            </p>
          </div>
        )}

        {/* Wallet summary */}
        {wallet && (
          <section className="rounded-kid border border-kid-line bg-kid-card px-4 py-3 flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-kid-go flex items-center justify-center">
              <WalletIcon className="h-6 w-6 text-white" aria-hidden="true" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-kid-muted text-base">Your money</p>
              <p
                className="text-kid-ink font-bold text-2xl"
                style={{ fontFamily: 'var(--font-kid-heading)' }}
              >
                {safeCurrency(wallet.balance)}
              </p>
            </div>
          </section>
        )}

        {error && (
          <div role="alert" className="rounded-kid bg-kid-help-wash border border-kid-line text-kid-ink px-4 py-3 text-base">
            We couldn&apos;t open the store just now. Try again in a little while.
          </div>
        )}

        {notice && (
          <div role="status" className="rounded-kid bg-kid-wash border border-kid-line text-kid-ink px-4 py-3 text-base flex items-start gap-2">
            <Sparkles className="h-5 w-5 mt-0.5 flex-shrink-0 text-kid-warm" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-10 w-10 animate-spin text-kid-go" aria-label="Loading" />
          </div>
        ) : tab === 'shop' ? (
          <ShopTab
            catalog={catalog}
            onRedeem={handleRedeem}
            redeemingId={redeemingId}
            walletBalance={wallet?.balance}
          />
        ) : (
          <MyRedemptionsTab
            redemptions={redemptions}
            catalog={catalog}
          />
        )}
      </main>
    </div>
  );
}

/** A parent picks an emoji for each reward. That is content, so it stays. */
function RewardBadge({ emoji, size }: { emoji?: string | null; size: 'md' | 'lg' }) {
  const box = size === 'lg' ? 'w-14 h-14 text-3xl' : 'w-12 h-12 text-2xl';
  return (
    <div className={`${box} rounded-2xl bg-kid-wash border border-kid-line flex items-center justify-center flex-shrink-0`}>
      {emoji ? (
        <span aria-hidden="true">{emoji}</span>
      ) : (
        <Gift className="h-7 w-7 text-kid-warm" aria-hidden="true" />
      )}
    </div>
  );
}

/* ---------- Shop tab ---------- */

function ShopTab({
  catalog,
  onRedeem,
  redeemingId,
  walletBalance,
}: {
  catalog: Reward[];
  onRedeem: (r: Reward) => void;
  redeemingId: string | null;
  walletBalance?: string | number;
}) {
  if (catalog.length === 0) {
    return (
      <div className="rounded-kid border border-kid-line bg-kid-wash px-4 py-10 text-center">
        <Store className="h-10 w-10 text-kid-warm mx-auto mb-2" aria-hidden="true" />
        <p className="text-kid-ink text-lg">No rewards yet.</p>
        <p className="text-kid-muted text-base mt-1">Ask a parent to add some.</p>
      </div>
    );
  }

  const balanceNum = Number(walletBalance ?? 0);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {catalog.map((reward) => {
        const cost = Number(reward.cost_amount);
        const canAfford = balanceNum >= cost;
        const outOfStock =
          reward.stock_limit !== null && reward.stock_limit !== undefined && reward.stock_limit <= 0;
        const isRedeeming = redeemingId === reward.id;
        const disabled = isRedeeming || !canAfford || outOfStock;

        return (
          <div
            key={reward.id}
            className="rounded-kid border border-kid-line bg-kid-card px-4 py-4 flex flex-col"
          >
            <div className="flex items-start gap-3 mb-3">
              <RewardBadge emoji={reward.image_emoji} size="lg" />
              <div className="flex-1 min-w-0">
                <h3
                  className="!text-xl text-kid-ink font-bold truncate"
                  style={{ fontFamily: 'var(--font-kid-heading)' }}
                >
                  {reward.title}
                </h3>
                <p className="text-kid-go font-bold text-lg">
                  {safeCurrency(reward.cost_amount)}
                </p>
                {reward.stock_limit !== null && reward.stock_limit !== undefined && (
                  <p className="text-kid-muted text-base mt-0.5">
                    {reward.stock_limit > 0
                      ? `${reward.stock_limit} left`
                      : 'All gone for now'}
                  </p>
                )}
              </div>
            </div>
            {reward.description && (
              <p className="text-kid-ink text-base mb-3 flex-1">
                {reward.description}
              </p>
            )}
            <button
              onClick={() => onRedeem(reward)}
              disabled={disabled}
              className={`kid-target rounded-kid mt-auto w-full flex items-center justify-center gap-2 text-lg font-bold transition-colors disabled:cursor-not-allowed ${
                disabled && !isRedeeming
                  ? 'bg-kid-wash border border-kid-line text-kid-muted'
                  : 'bg-kid-go hover:bg-kid-go-hover text-white'
              }`}
            >
              {isRedeeming ? (
                <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
              ) : (
                <Gift className="h-6 w-6" aria-hidden="true" />
              )}
              {outOfStock
                ? 'All gone'
                : !canAfford
                  ? 'Save up a bit more'
                  : 'Get this'}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- My redemptions tab ---------- */

function MyRedemptionsTab({
  redemptions,
  catalog,
}: {
  redemptions: RewardRedemption[];
  catalog: Reward[];
}) {
  if (redemptions.length === 0) {
    return (
      <div className="rounded-kid border border-kid-line bg-kid-wash px-4 py-10 text-center">
        <Gift className="h-10 w-10 text-kid-warm mx-auto mb-2" aria-hidden="true" />
        <p className="text-kid-ink text-lg">Nothing here yet.</p>
        <p className="text-kid-muted text-base mt-1">Pick something from the shop.</p>
      </div>
    );
  }

  // Build a title lookup so we don't render a bare id
  const rewardById = new Map(catalog.map((r) => [r.id, r]));

  return (
    <ul className="space-y-3">
      {redemptions.map((r) => {
        const reward = rewardById.get(r.reward_id);
        return (
          <li
            key={r.id}
            className="rounded-kid border border-kid-line bg-kid-card px-4 py-4 flex items-start gap-3"
          >
            <RewardBadge emoji={reward?.image_emoji} size="md" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p
                  className="text-kid-ink text-lg font-semibold"
                  style={{ fontFamily: 'var(--font-kid-heading)' }}
                >
                  {reward?.title || 'Reward'}
                </p>
                <span
                  className={`text-base font-semibold px-3 py-0.5 rounded-full ${redemptionStatusClass(r.status)}`}
                >
                  {redemptionStatusLabel(r.status)}
                </span>
              </div>
              <p className="text-kid-go text-base font-bold mt-0.5">
                {safeCurrency(r.cost_at_redemption)}
              </p>
              <p className="text-kid-muted text-base mt-0.5 flex items-center gap-1">
                <Clock className="h-4 w-4" aria-hidden="true" />
                {new Date(r.created_at).toLocaleDateString()}
              </p>
              {r.status === 'cancelled' && (
                <p className="mt-1 text-kid-muted text-base flex items-center gap-1">
                  <X className="h-4 w-4" aria-hidden="true" />
                  The money went back to your wallet.
                </p>
              )}
              {r.status === 'fulfilled' && (
                <p className="mt-1 text-kid-go text-base flex items-center gap-1">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Enjoy it.
                </p>
              )}
              {r.notes && (
                <p className="mt-1 text-kid-ink text-base italic">
                  &ldquo;{r.notes}&rdquo;
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
