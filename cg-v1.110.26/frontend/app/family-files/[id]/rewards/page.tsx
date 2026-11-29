'use client';

/**
 * Wave 3 C3 — Parent-facing Rewards catalog + redemption queue.
 *
 * Two sections, side-by-side on desktop:
 *   1. Catalog — every reward (active + inactive) the parent has created.
 *      Cards support inline edit, active toggle, and soft-delete.
 *   2. Redemptions — pending queue where a parent marks redemptions fulfilled
 *      or cancels them (which refunds the child's wallet).
 *
 * Uses the main app's light-theme layout (Navigation + PageContainer). Same
 * access pattern as sibling parent pages under /family-files/[id]/*.
 *
 * Reward emoji are the reward's picture (content the child sees in KidSpace),
 * not UI icons, so they stay emoji.
 */

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  Gift,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Store,
  Trash2,
  X,
  XCircle,
  Edit2,
  Power,
} from 'lucide-react';
import {
  rewardsAPI,
  familyFilesAPI,
  Reward,
  RewardRedemption,
  FamilyFileChild,
} from '@/lib/api';
import { safeCurrency } from '@/lib/format-utils';
import { errorMessage } from '@/components/schedule-v2/format';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const EMOJI_CHOICES: { emoji: string; label: string }[] = [
  { emoji: '🎁', label: 'Gift' },
  { emoji: '🍦', label: 'Ice cream' },
  { emoji: '🍕', label: 'Pizza' },
  { emoji: '🎮', label: 'Video game' },
  { emoji: '🎬', label: 'Movie' },
  { emoji: '📚', label: 'Books' },
  { emoji: '🧸', label: 'Teddy bear' },
  { emoji: '⚽️', label: 'Soccer ball' },
  { emoji: '🎨', label: 'Art' },
  { emoji: '🚲', label: 'Bike' },
  { emoji: '💵', label: 'Money' },
  { emoji: '⭐️', label: 'Star' },
];

const fieldClass =
  'w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-cg-sage';

function redemptionStatusLabel(status: RewardRedemption['status']) {
  switch (status) {
    case 'requested':
      return 'Pending';
    case 'fulfilled':
      return 'Delivered';
    case 'cancelled':
      return 'Cancelled';
  }
}

function redemptionStatusBadgeClass(status: RewardRedemption['status']) {
  switch (status) {
    case 'requested':
      return 'bg-cg-amber-subtle text-cg-amber-dark border border-cg-amber-subtle';
    case 'fulfilled':
      return 'bg-cg-sage-subtle text-cg-sage-dark border border-cg-sage-subtle';
    case 'cancelled':
      return 'bg-muted text-muted-foreground border border-border';
  }
}

const fetchRewardsData = (familyFileId: string) =>
  Promise.all([
    familyFilesAPI.get(familyFileId),
    rewardsAPI.listRewards(familyFileId, true),
    rewardsAPI.listRedemptions(familyFileId),
  ]);

const LOAD_ERROR = "We couldn't load rewards. Check your connection and try again.";

export default function ParentRewardsPage() {
  const params = useParams();
  const familyFileId = params.id as string;

  const [rewards, setRewards] = useState<Reward[]>([]);
  const [redemptions, setRedemptions] = useState<RewardRedemption[]>([]);
  const [children, setChildren] = useState<FamilyFileChild[]>([]);
  const [familyTitle, setFamilyTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const applyData = ([family, rwList, reds]: Awaited<ReturnType<typeof fetchRewardsData>>) => {
    setFamilyTitle(family.title);
    setChildren(family.children || []);
    setRewards(rwList);
    setRedemptions(reds);
  };

  useEffect(() => {
    let alive = true;
    fetchRewardsData(familyFileId)
      .then((data) => alive && applyData(data))
      .catch((err) => alive && setError(errorMessage(err, LOAD_ERROR)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [familyFileId]);

  const reload = async () => {
    setError(null);
    try {
      applyData(await fetchRewardsData(familyFileId));
    } catch (err) {
      setError(errorMessage(err, LOAD_ERROR));
    } finally {
      setLoading(false);
    }
  };

  const childById = useMemo(
    () => new Map(children.map((c) => [c.id, c])),
    [children]
  );
  const rewardById = useMemo(
    () => new Map(rewards.map((r) => [r.id, r])),
    [rewards]
  );

  const pendingRedemptions = redemptions.filter((r) => r.status === 'requested');
  const redemptionHistory = redemptions.filter((r) => r.status !== 'requested');

  const toggleActive = async (reward: Reward) => {
    setActingId(reward.id);
    try {
      const updated = await rewardsAPI.updateReward(reward.id, {
        is_active: !reward.is_active,
      });
      setRewards((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setError(errorMessage(err, "We couldn't update this reward. Try again in a moment."));
    } finally {
      setActingId(null);
    }
  };

  const deleteReward = async (reward: Reward) => {
    if (
      !window.confirm(
        `Remove "${reward.title}" from the catalog? Children won't see it anymore.`
      )
    )
      return;
    setActingId(reward.id);
    try {
      await rewardsAPI.deleteReward(reward.id);
      setRewards((prev) => prev.filter((r) => r.id !== reward.id));
    } catch (err) {
      setError(errorMessage(err, "We couldn't remove this reward. Try again in a moment."));
    } finally {
      setActingId(null);
    }
  };

  const fulfill = async (red: RewardRedemption) => {
    setActingId(red.id);
    try {
      const updated = await rewardsAPI.fulfillRedemption(red.id);
      setRedemptions((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setError(errorMessage(err, "We couldn't mark this reward as delivered. Try again in a moment."));
    } finally {
      setActingId(null);
    }
  };

  const cancelRedemption = async (red: RewardRedemption) => {
    if (
      !window.confirm(
        "Cancel this redemption and refund the child? This can't be undone."
      )
    )
      return;
    setActingId(red.id);
    try {
      const updated = await rewardsAPI.cancelRedemption(red.id);
      setRedemptions((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setError(errorMessage(err, "We couldn't cancel this redemption. Try again in a moment."));
    } finally {
      setActingId(null);
    }
  };

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <PageContainer background="transparent">
          {/* Header */}
          <div className="flex flex-wrap items-start gap-4 mb-8">
            <Button asChild variant="ghost" size="icon" className="mt-1">
              <Link href={`/family-files/${familyFileId}`} aria-label="Back to Family File">
                <ArrowLeft className="h-5 w-5 text-muted-foreground" />
              </Link>
            </Button>
            <div className="flex-1 min-w-0">
              <h1
                className="text-3xl font-bold text-foreground flex items-center gap-3"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                <Gift className="h-6 w-6 text-cg-sage" />
                Rewards store
              </h1>
              <p className="text-muted-foreground font-medium mt-1">
                Create rewards and approve redemptions for{' '}
                {familyTitle || 'your family'}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={reload}
              aria-label="Refresh rewards"
            >
              <RefreshCw className="h-5 w-5 text-muted-foreground" />
            </Button>
            <Button type="button" onClick={() => setShowCreate(true)}>
              <Plus className="h-4 w-4" />
              Add reward
            </Button>
          </div>

          {error && (
            <div role="alert" className="mb-6 bg-cg-error-subtle border-2 border-cg-error-subtle rounded-2xl p-4">
              <div className="flex items-center gap-3">
                <XCircle className="h-5 w-5 text-cg-error flex-shrink-0" />
                <p className="text-cg-error-dark font-medium">{error}</p>
              </div>
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center gap-3 py-20 text-muted-foreground" role="status">
              <Loader2 className="h-10 w-10 animate-spin text-cg-sage" />
              <p className="font-medium">Loading rewards…</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Catalog */}
              <section className="bg-card border-2 border-border rounded-2xl p-6">
                <h2
                  className="text-lg font-bold text-foreground mb-4 flex items-center gap-2"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  <Store className="h-5 w-5 text-cg-sage" />
                  Catalog
                  <span className="ml-auto text-sm font-medium text-muted-foreground">
                    {rewards.filter((r) => r.is_active).length} active
                  </span>
                </h2>

                {rewards.length === 0 ? (
                  <div className="text-center py-10">
                    <Gift className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
                    <p className="text-foreground font-bold mb-1">
                      No rewards yet
                    </p>
                    <p className="text-sm text-muted-foreground mb-4">
                      Rewards you add show up here and in your children&apos;s KidSpace, so they have something to save up for.
                    </p>
                    <Button type="button" onClick={() => setShowCreate(true)}>
                      <Plus className="h-4 w-4" />
                      Add your first reward
                    </Button>
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {rewards.map((reward) => (
                      <RewardCard
                        key={reward.id}
                        reward={reward}
                        isEditing={editingId === reward.id}
                        onStartEdit={() => setEditingId(reward.id)}
                        onCancelEdit={() => setEditingId(null)}
                        onSaved={(u) => {
                          setRewards((prev) =>
                            prev.map((r) => (r.id === u.id ? u : r))
                          );
                          setEditingId(null);
                        }}
                        onToggle={() => toggleActive(reward)}
                        onDelete={() => deleteReward(reward)}
                        busy={actingId === reward.id}
                      />
                    ))}
                  </ul>
                )}
              </section>

              {/* Redemption queue */}
              <section className="bg-card border-2 border-border rounded-2xl p-6">
                <h2
                  className="text-lg font-bold text-foreground mb-4 flex items-center gap-2"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  <Package className="h-5 w-5 text-cg-amber-dark" />
                  To fulfill
                  {pendingRedemptions.length > 0 && (
                    <span className="ml-2 text-sm px-2 py-0.5 rounded-full bg-cg-amber-subtle text-cg-amber-dark border border-cg-amber-subtle">
                      {pendingRedemptions.length}
                    </span>
                  )}
                </h2>

                {pendingRedemptions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nothing to deliver. When a child redeems a reward, it shows up here.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {pendingRedemptions.map((red) => {
                      const reward = rewardById.get(red.reward_id);
                      const child = childById.get(red.child_id);
                      const busy = actingId === red.id;
                      return (
                        <li
                          key={red.id}
                          className="rounded-xl border-2 border-cg-amber-subtle bg-cg-amber-subtle/50 p-4"
                        >
                          <div className="flex items-start gap-3 mb-3">
                            <div className="w-10 h-10 rounded-xl bg-card border border-cg-amber-subtle flex items-center justify-center text-xl flex-shrink-0" aria-hidden="true">
                              {reward?.image_emoji || '🎁'}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="font-bold text-foreground">
                                {reward?.title || 'Reward'}
                              </p>
                              <p className="text-sm text-muted-foreground">
                                For{' '}
                                {child?.preferred_name ||
                                  child?.first_name ||
                                  'child'}{' '}
                                • {new Date(red.created_at).toLocaleDateString()}
                              </p>
                            </div>
                            <span className="text-sm font-bold text-cg-sage flex-shrink-0">
                              {safeCurrency(red.cost_at_redemption)}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              className="flex-1"
                              onClick={() => fulfill(red)}
                              disabled={busy}
                            >
                              {busy ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4" />
                              )}
                              Mark delivered
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              className="border-cg-amber text-cg-amber-dark hover:bg-cg-amber-subtle"
                              onClick={() => cancelRedemption(red)}
                              disabled={busy}
                            >
                              <X className="h-4 w-4" />
                              Cancel and refund
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* History */}
              <section className="bg-card border-2 border-border rounded-2xl p-6 lg:col-span-2">
                <h2
                  className="text-lg font-bold text-foreground mb-4"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  Redemption history
                </h2>
                {redemptionHistory.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Delivered and cancelled redemptions will appear here.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {redemptionHistory.map((red) => {
                      const reward = rewardById.get(red.reward_id);
                      const child = childById.get(red.child_id);
                      const when =
                        red.fulfilled_at || red.updated_at || red.created_at;
                      return (
                        <li
                          key={red.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-muted"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xl flex-shrink-0" aria-hidden="true">
                              {reward?.image_emoji || '🎁'}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-foreground truncate">
                                {reward?.title || 'Reward'}
                              </p>
                              <p className="text-sm text-muted-foreground">
                                {child?.preferred_name ||
                                  child?.first_name ||
                                  'Child'}{' '}
                                • {new Date(when).toLocaleDateString()}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <span className="text-sm font-bold text-cg-sage">
                              {safeCurrency(red.cost_at_redemption)}
                            </span>
                            <span
                              className={`text-xs font-semibold px-2 py-0.5 rounded-full ${redemptionStatusBadgeClass(red.status)}`}
                            >
                              {redemptionStatusLabel(red.status)}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          )}
        </PageContainer>

        <Dialog open={showCreate} onOpenChange={(o) => !o && setShowCreate(false)}>
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle style={{ fontFamily: 'var(--font-serif)' }}>New reward</DialogTitle>
              <DialogDescription>
                Children see active rewards in KidSpace and can save up for them.
              </DialogDescription>
            </DialogHeader>
            {/* Mounted only while open, so the form starts fresh every time. */}
            {showCreate && (
              <CreateRewardForm
                familyFileId={familyFileId}
                onClose={() => setShowCreate(false)}
                onSaved={(r) => {
                  setRewards((prev) => [r, ...prev]);
                  setShowCreate(false);
                }}
              />
            )}
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}

/* ───────── Emoji picker ───────── */

function EmojiPicker({
  value,
  onChange,
  labelledBy,
}: {
  value: string;
  onChange: (e: string) => void;
  labelledBy: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={labelledBy}>
      {EMOJI_CHOICES.map(({ emoji, label }) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onChange(emoji)}
          aria-label={label}
          aria-pressed={value === emoji}
          className={`w-11 h-11 rounded-lg text-2xl transition-colors ${value === emoji ? 'bg-cg-sage/20 ring-2 ring-cg-sage' : 'bg-card border border-border hover:border-cg-sage/50'}`}
        >
          <span aria-hidden="true">{emoji}</span>
        </button>
      ))}
    </div>
  );
}

/* ───────── Reward card with inline edit ───────── */

function RewardCard({
  reward,
  isEditing,
  onStartEdit,
  onCancelEdit,
  onSaved,
  onToggle,
  onDelete,
  busy,
}: {
  reward: Reward;
  isEditing: boolean;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaved: (r: Reward) => void;
  onToggle: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  if (isEditing) {
    return (
      <li>
        <RewardFormInline
          reward={reward}
          onCancel={onCancelEdit}
          onSaved={onSaved}
        />
      </li>
    );
  }

  return (
    <li
      className={`rounded-xl border-2 p-4 ${reward.is_active ? 'border-border bg-muted/30' : 'border-dashed border-border bg-muted/10'}`}
    >
      <div className="flex items-start gap-3">
        <div className="w-12 h-12 rounded-xl bg-cg-amber-subtle border border-cg-amber-subtle flex items-center justify-center text-2xl flex-shrink-0" aria-hidden="true">
          {reward.image_emoji || '🎁'}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-bold text-foreground">{reward.title}</p>
            {!reward.is_active && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                Hidden
              </span>
            )}
          </div>
          <p className="text-sm font-bold text-cg-sage">
            {safeCurrency(reward.cost_amount)}
          </p>
          {reward.description && (
            <p className="text-sm text-foreground mt-1">
              {reward.description}
            </p>
          )}
          {reward.stock_limit !== null && reward.stock_limit !== undefined && (
            <p className="text-sm text-muted-foreground mt-1">
              Stock: {reward.stock_limit}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1 flex-shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onStartEdit}
            disabled={busy}
            className="text-muted-foreground"
            aria-label={`Edit ${reward.title}`}
          >
            <Edit2 className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggle}
            disabled={busy}
            className={reward.is_active ? 'text-cg-sage' : 'text-muted-foreground'}
            aria-label={reward.is_active ? `Hide ${reward.title} from children` : `Show ${reward.title} to children`}
            title={reward.is_active ? 'Hide from children' : 'Show to children'}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Power className="h-4 w-4" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onDelete}
            disabled={busy}
            className="hover:bg-cg-error-subtle text-cg-error"
            aria-label={`Remove ${reward.title}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </li>
  );
}

/* ───────── Inline edit form ───────── */

function RewardFormInline({
  reward,
  onCancel,
  onSaved,
}: {
  reward: Reward;
  onCancel: () => void;
  onSaved: (r: Reward) => void;
}) {
  const [title, setTitle] = useState(reward.title);
  const [description, setDescription] = useState(reward.description || '');
  const [cost, setCost] = useState(String(reward.cost_amount));
  const [emoji, setEmoji] = useState(reward.image_emoji || '🎁');
  const [stock, setStock] = useState(
    reward.stock_limit !== null && reward.stock_limit !== undefined
      ? String(reward.stock_limit)
      : ''
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (!title.trim()) {
      setErr('Give the reward a title.');
      return;
    }
    const costNum = Number(cost);
    if (!Number.isFinite(costNum) || costNum < 0) {
      setErr('Enter a cost in dollars, like 5.00.');
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const patch: Parameters<typeof rewardsAPI.updateReward>[1] = {
        title: title.trim(),
        description: description.trim() || undefined,
        image_emoji: emoji || undefined,
        cost_amount: costNum,
      };
      if (stock !== '') {
        const s = Number(stock);
        if (Number.isFinite(s) && s >= 0) patch.stock_limit = s;
      }
      const updated = await rewardsAPI.updateReward(reward.id, patch);
      onSaved(updated);
    } catch (e) {
      setErr(errorMessage(e, "We couldn't save your changes. Try again in a moment."));
    } finally {
      setSaving(false);
    }
  };

  const idBase = `edit-reward-${reward.id}`;

  return (
    <div className="rounded-xl border-2 border-cg-sage/30 bg-cg-sage/5 p-4 space-y-3">
      <div>
        <p id={`${idBase}-icon`} className="text-sm font-semibold text-foreground mb-1">Picture</p>
        <EmojiPicker value={emoji} onChange={setEmoji} labelledBy={`${idBase}-icon`} />
      </div>
      <div>
        <label htmlFor={`${idBase}-title`} className="text-sm font-semibold text-foreground block mb-1">Title</label>
        <input
          id={`${idBase}-title`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={`${fieldClass} font-semibold`}
        />
      </div>
      <div>
        <label htmlFor={`${idBase}-desc`} className="text-sm font-semibold text-foreground block mb-1">Description (optional)</label>
        <textarea
          id={`${idBase}-desc`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          className={fieldClass}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={`${idBase}-cost`} className="text-sm font-semibold text-foreground block mb-1">Cost in dollars</label>
          <input
            id={`${idBase}-cost`}
            type="number"
            step="0.01"
            min="0"
            inputMode="decimal"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor={`${idBase}-stock`} className="text-sm font-semibold text-foreground block mb-1">Stock (optional)</label>
          <input
            id={`${idBase}-stock`}
            type="number"
            step="1"
            min="0"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
            placeholder="Unlimited"
            className={fieldClass}
          />
        </div>
      </div>
      {err && <p role="alert" className="text-sm text-cg-error">{err}</p>}
      <div className="flex gap-2">
        <Button type="button" className="flex-1" onClick={save} disabled={saving}>
          {saving ? 'Saving changes…' : 'Save changes'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/* ───────── Create form (inside the dialog) ───────── */

function CreateRewardForm({
  familyFileId,
  onClose,
  onSaved,
}: {
  familyFileId: string;
  onClose: () => void;
  onSaved: (r: Reward) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [cost, setCost] = useState('');
  const [emoji, setEmoji] = useState('🎁');
  const [stock, setStock] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    if (!title.trim()) {
      setErr('Give the reward a title.');
      return;
    }
    const costNum = Number(cost);
    if (!Number.isFinite(costNum) || costNum <= 0) {
      setErr('Enter a cost above $0.');
      return;
    }
    setSubmitting(true);
    setErr(null);
    try {
      const payload: Parameters<typeof rewardsAPI.createReward>[0] = {
        family_file_id: familyFileId,
        title: title.trim(),
        cost_amount: costNum,
      };
      if (description.trim()) payload.description = description.trim();
      if (emoji) payload.image_emoji = emoji;
      if (stock !== '') {
        const s = Number(stock);
        if (Number.isFinite(s) && s >= 0) payload.stock_limit = s;
      }
      const created = await rewardsAPI.createReward(payload);
      onSaved(created);
    } catch (e) {
      setErr(errorMessage(e, "We couldn't create this reward. Try again in a moment."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <p id="new-reward-icon" className="text-sm font-semibold text-foreground mb-2">
          Picture
        </p>
        <EmojiPicker value={emoji} onChange={setEmoji} labelledBy="new-reward-icon" />
      </div>

      <div>
        <label htmlFor="new-reward-title" className="text-sm font-semibold text-foreground block mb-1">
          Title
        </label>
        <input
          id="new-reward-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Extra screen time"
          className={fieldClass}
        />
      </div>

      <div>
        <label htmlFor="new-reward-desc" className="text-sm font-semibold text-foreground block mb-1">
          Description (optional)
        </label>
        <textarea
          id="new-reward-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          placeholder="e.g. 30 extra minutes after homework"
          className={fieldClass}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="new-reward-cost" className="text-sm font-semibold text-foreground block mb-1">
            Cost in dollars
          </label>
          <input
            id="new-reward-cost"
            type="number"
            step="0.01"
            min="0"
            inputMode="decimal"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            placeholder="5.00"
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="new-reward-stock" className="text-sm font-semibold text-foreground block mb-1">
            Stock (optional)
          </label>
          <input
            id="new-reward-stock"
            type="number"
            step="1"
            min="0"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
            placeholder="Unlimited"
            className={fieldClass}
          />
        </div>
      </div>

      {err && (
        <div role="alert" className="bg-cg-error-subtle border border-cg-error-subtle text-cg-error-dark rounded-lg px-3 py-2 text-sm">
          {err}
        </div>
      )}

      <div className="flex gap-2 pt-2">
        <Button
          type="button"
          className="flex-1"
          onClick={submit}
          disabled={submitting || !title.trim() || !cost}
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          Create reward
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
