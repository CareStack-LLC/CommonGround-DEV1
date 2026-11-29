'use client';

/**
 * Wave 3 C2 — Parent-facing Chores & Tasks management.
 *
 * Single page that lets a parent:
 *   • Create a chore for a specific child (title / description / reward / due date)
 *   • See a queue of chores the child marked done, and approve or reject them
 *   • Edit or cancel pending chores
 *   • Watch the full list with status pills for transparency
 *
 * Uses the main app's light-theme layout (Navigation + PageContainer), same as
 * sibling parent pages under /family-files/[id]/*. Children come from
 * familyFilesAPI.get(id).children — no separate child list endpoint needed.
 */

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit2,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import {
  choresAPI,
  familyFilesAPI,
  Chore,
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

function statusLabel(status: Chore['status']) {
  switch (status) {
    case 'pending':
      return 'In progress';
    case 'completed':
      return 'Needs review';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Sent back';
    case 'cancelled':
      return 'Cancelled';
  }
}

function statusBadgeClass(status: Chore['status']) {
  switch (status) {
    case 'pending':
      return 'bg-cg-sage/10 text-cg-sage-dark border border-cg-sage/30';
    case 'completed':
      return 'bg-cg-amber-subtle text-cg-amber-dark border border-cg-amber-subtle';
    case 'approved':
      return 'bg-cg-sage-subtle text-cg-sage-dark border border-cg-sage-subtle';
    case 'rejected':
      return 'bg-cg-amber-subtle text-cg-amber-dark border border-cg-amber-subtle';
    case 'cancelled':
      return 'bg-muted text-muted-foreground border border-border';
  }
}

const fieldClass =
  'w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-cg-sage';

const fetchChoresData = (familyFileId: string) =>
  Promise.all([
    familyFilesAPI.get(familyFileId),
    choresAPI.listChores({ family_file_id: familyFileId }),
  ]);

const LOAD_ERROR = "We couldn't load chores. Check your connection and try again.";

export default function ParentChoresPage() {
  const params = useParams();
  const familyFileId = params.id as string;

  const [children, setChildren] = useState<FamilyFileChild[]>([]);
  const [familyTitle, setFamilyTitle] = useState('');
  const [chores, setChores] = useState<Chore[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  // Full-screen photo preview for the proof-of-completion thumbnail.
  const [photoModal, setPhotoModal] = useState<{ url: string; title: string } | null>(
    null
  );

  const applyData = ([family, rows]: Awaited<ReturnType<typeof fetchChoresData>>) => {
    setFamilyTitle(family.title);
    setChildren(family.children || []);
    setChores(rows);
  };

  useEffect(() => {
    let alive = true;
    fetchChoresData(familyFileId)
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
      applyData(await fetchChoresData(familyFileId));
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

  const reviewQueue = chores.filter((c) => c.status === 'completed');
  const activeList = chores.filter(
    (c) => c.status === 'pending' || c.status === 'rejected'
  );
  const history = chores.filter(
    (c) => c.status === 'approved' || c.status === 'cancelled'
  );

  const handleApprove = async (chore: Chore) => {
    setActingId(chore.id);
    try {
      const updated = await choresAPI.approveChore(chore.id);
      setChores((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setError(errorMessage(err, "We couldn't approve this chore. Try again in a moment."));
    } finally {
      setActingId(null);
    }
  };

  const submitReject = async (chore: Chore) => {
    setActingId(chore.id);
    try {
      const updated = await choresAPI.rejectChore(
        chore.id,
        rejectReason.trim() || undefined
      );
      setChores((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setRejectingId(null);
      setRejectReason('');
    } catch (err) {
      setError(errorMessage(err, "We couldn't send this chore back. Try again in a moment."));
    } finally {
      setActingId(null);
    }
  };

  const handleCancel = async (chore: Chore) => {
    if (!window.confirm(`Cancel "${chore.title}"? This can't be undone.`)) return;
    setActingId(chore.id);
    try {
      await choresAPI.cancelChore(chore.id);
      setChores((prev) => prev.filter((c) => c.id !== chore.id));
    } catch (err) {
      setError(errorMessage(err, "We couldn't cancel this chore. Try again in a moment."));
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
                <ClipboardList className="h-6 w-6 text-cg-sage" />
                Chores and tasks
              </h1>
              <p className="text-muted-foreground font-medium mt-1">
                Assign, approve, and reward chores for {familyTitle || 'your family'}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={reload}
              aria-label="Refresh chores"
            >
              <RefreshCw className="h-5 w-5 text-muted-foreground" />
            </Button>
            <Button
              type="button"
              onClick={() => setShowCreate(true)}
              disabled={children.length === 0}
            >
              <Plus className="h-4 w-4" />
              Create chore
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
              <p className="font-medium">Loading chores…</p>
            </div>
          ) : children.length === 0 ? (
            <div className="bg-card border-2 border-border rounded-2xl p-8 text-center">
              <ClipboardList className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
              <p className="text-foreground font-bold mb-1">
                No children added yet
              </p>
              <p className="text-muted-foreground text-sm mb-4">
                Chores you assign will show up here. Add a child to this Family File first.
              </p>
              <Button asChild variant="outline">
                <Link href={`/family-files/${familyFileId}`}>Add a child</Link>
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Review queue */}
              <section className="bg-card border-2 border-border rounded-2xl p-6">
                <h2
                  className="text-lg font-bold text-foreground mb-4 flex items-center gap-2"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  <CheckCircle2 className="h-5 w-5 text-cg-amber-dark" />
                  Needs your review
                  {reviewQueue.length > 0 && (
                    <span className="ml-2 text-sm px-2 py-0.5 rounded-full bg-cg-amber-subtle text-cg-amber-dark border border-cg-amber-subtle">
                      {reviewQueue.length}
                    </span>
                  )}
                </h2>
                {reviewQueue.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nothing to review. When a child marks a chore done, it shows up here.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {reviewQueue.map((chore) => {
                      const child = childById.get(chore.child_id);
                      const busy = actingId === chore.id;
                      return (
                        <li
                          key={chore.id}
                          className="rounded-xl border-2 border-cg-amber-subtle bg-cg-amber-subtle/50 p-4"
                        >
                          <div className="flex items-start justify-between gap-3 mb-2">
                            <div className="min-w-0">
                              <p className="font-bold text-foreground">
                                {chore.title}
                              </p>
                              <p className="text-sm text-muted-foreground">
                                {child?.preferred_name || child?.first_name || 'Child'}
                                {chore.completed_at &&
                                  ` • marked done ${new Date(chore.completed_at).toLocaleDateString()}`}
                              </p>
                            </div>
                            {chore.reward_amount &&
                              Number(chore.reward_amount) > 0 && (
                                <span className="text-sm font-bold text-cg-sage flex-shrink-0">
                                  {safeCurrency(chore.reward_amount)}
                                </span>
                              )}
                          </div>
                          {chore.description && (
                            <p className="text-sm text-foreground mb-3">
                              {chore.description}
                            </p>
                          )}

                          {(chore.completion_photo_url || chore.completion_note) && (
                            <div className="mb-3 flex items-start gap-3">
                              {chore.completion_photo_url && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPhotoModal({
                                      url: chore.completion_photo_url as string,
                                      title: chore.title,
                                    })
                                  }
                                  className="relative group rounded-lg overflow-hidden border-2 border-cg-amber-subtle flex-shrink-0 focus:outline-none focus:ring-2 focus:ring-cg-sage"
                                  aria-label={`View full proof photo for ${chore.title}`}
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element -- user-uploaded photo from an arbitrary storage host */}
                                  <img
                                    src={chore.completion_photo_url}
                                    alt=""
                                    className="h-20 w-20 object-cover"
                                  />
                                  <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center text-white opacity-0 group-hover:opacity-100">
                                    <ZoomIn className="h-5 w-5" />
                                  </span>
                                </button>
                              )}
                              {chore.completion_note && (
                                <p className="text-sm italic text-muted-foreground flex-1">
                                  &ldquo;{chore.completion_note}&rdquo;
                                </p>
                              )}
                            </div>
                          )}

                          {rejectingId === chore.id ? (
                            <div className="space-y-2">
                              <label htmlFor={`reject-${chore.id}`} className="text-sm font-semibold text-foreground block">
                                What still needs doing? (optional)
                              </label>
                              <textarea
                                id={`reject-${chore.id}`}
                                value={rejectReason}
                                onChange={(e) => setRejectReason(e.target.value)}
                                rows={2}
                                className={fieldClass}
                              />
                              <div className="flex gap-2">
                                <Button
                                  type="button"
                                  variant="warning"
                                  className="flex-1"
                                  onClick={() => submitReject(chore)}
                                  disabled={busy}
                                >
                                  {busy ? 'Sending back…' : 'Send chore back'}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  onClick={() => {
                                    setRejectingId(null);
                                    setRejectReason('');
                                  }}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex gap-2">
                              <Button
                                type="button"
                                className="flex-1"
                                onClick={() => handleApprove(chore)}
                                disabled={busy}
                              >
                                {busy ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-4 w-4" />
                                )}
                                Approve chore
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                className="flex-1 border-cg-amber text-cg-amber-dark hover:bg-cg-amber-subtle"
                                onClick={() => {
                                  setRejectingId(chore.id);
                                  setRejectReason('');
                                }}
                                disabled={busy}
                              >
                                <X className="h-4 w-4" />
                                Send back
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Active chores */}
              <section className="bg-card border-2 border-border rounded-2xl p-6">
                <h2
                  className="text-lg font-bold text-foreground mb-4 flex items-center gap-2"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  <Clock className="h-5 w-5 text-muted-foreground" />
                  Active chores
                </h2>
                {activeList.length === 0 ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      No active chores. Chores you assign show up here until they&apos;re done.
                    </p>
                    <Button type="button" variant="outline" onClick={() => setShowCreate(true)}>
                      <Plus className="h-4 w-4" />
                      Create chore
                    </Button>
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {activeList.map((chore) =>
                      editingId === chore.id ? (
                        <ChoreEditForm
                          key={chore.id}
                          chore={chore}
                          onCancelEdit={() => setEditingId(null)}
                          onSaved={(updated) => {
                            setChores((prev) =>
                              prev.map((c) => (c.id === updated.id ? updated : c))
                            );
                            setEditingId(null);
                          }}
                        />
                      ) : (
                        <ChoreRow
                          key={chore.id}
                          chore={chore}
                          child={childById.get(chore.child_id)}
                          onStartEdit={() => setEditingId(chore.id)}
                          onCancel={() => handleCancel(chore)}
                          busy={actingId === chore.id}
                        />
                      )
                    )}
                  </ul>
                )}
              </section>

              {/* History */}
              <section className="bg-card border-2 border-border rounded-2xl p-6 lg:col-span-2">
                <h2
                  className="text-lg font-bold text-foreground mb-4"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  History
                </h2>
                {history.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Approved and cancelled chores will show up here.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {history.map((chore) => {
                      const child = childById.get(chore.child_id);
                      return (
                        <li
                          key={chore.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-muted"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground truncate">
                              {chore.title}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              {child?.preferred_name || child?.first_name || 'Child'}
                              {chore.approved_at
                                ? ` • ${new Date(chore.approved_at).toLocaleDateString()}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            {chore.reward_amount &&
                              Number(chore.reward_amount) > 0 && (
                                <span className="text-sm font-bold text-cg-sage">
                                  {safeCurrency(chore.reward_amount)}
                                </span>
                              )}
                            <span
                              className={`text-xs font-semibold px-2 py-0.5 rounded-full ${statusBadgeClass(chore.status)}`}
                            >
                              {statusLabel(chore.status)}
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

        <CreateChoreDialog
          open={showCreate}
          familyFileId={familyFileId}
          kids={children}
          onClose={() => setShowCreate(false)}
          onCreated={(c) => {
            setChores((prev) => [c, ...prev]);
            setShowCreate(false);
          }}
        />

        <Dialog open={photoModal !== null} onOpenChange={(open) => !open && setPhotoModal(null)}>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>Proof photo</DialogTitle>
              <DialogDescription>{photoModal?.title}</DialogDescription>
            </DialogHeader>
            {photoModal && (
              /* eslint-disable-next-line @next/next/no-img-element -- user-uploaded photo from an arbitrary storage host */
              <img
                src={photoModal.url}
                alt={`Proof of completion for ${photoModal.title}`}
                className="max-h-[75vh] w-full object-contain rounded-lg"
              />
            )}
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}

/* ───────── Chore row ───────── */

function ChoreRow({
  chore,
  child,
  onStartEdit,
  onCancel,
  busy,
}: {
  chore: Chore;
  child: FamilyFileChild | undefined;
  onStartEdit: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  return (
    <li className="rounded-xl border-2 border-border bg-muted/30 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-bold text-foreground">{chore.title}</p>
            <span
              className={`text-xs font-semibold px-2 py-0.5 rounded-full ${statusBadgeClass(chore.status)}`}
            >
              {statusLabel(chore.status)}
            </span>
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">
            {child?.preferred_name || child?.first_name || 'Child'}
            {chore.due_at &&
              ` • due ${new Date(chore.due_at).toLocaleDateString()}`}
          </p>
          {chore.description && (
            <p className="text-sm text-foreground mt-1">{chore.description}</p>
          )}
          {chore.status === 'rejected' && chore.rejection_reason && (
            <p className="mt-1 text-sm text-cg-amber-dark bg-cg-amber-subtle border border-cg-amber-subtle rounded-md px-2 py-1 inline-block">
              Sent back: {chore.rejection_reason}
            </p>
          )}
        </div>
        <div className="flex flex-col items-end gap-2 flex-shrink-0">
          {chore.reward_amount && Number(chore.reward_amount) > 0 && (
            <span className="text-sm font-bold text-cg-sage">
              {safeCurrency(chore.reward_amount)}
            </span>
          )}
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onStartEdit}
              disabled={busy}
              className="text-muted-foreground"
              aria-label={`Edit ${chore.title}`}
            >
              <Edit2 className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onCancel}
              disabled={busy}
              className="hover:bg-cg-error-subtle text-cg-error"
              aria-label={`Cancel ${chore.title}`}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>
      </div>
    </li>
  );
}

/* ───────── Inline edit form (mounted fresh each time editing starts) ───────── */

function ChoreEditForm({
  chore,
  onCancelEdit,
  onSaved,
}: {
  chore: Chore;
  onCancelEdit: () => void;
  onSaved: (c: Chore) => void;
}) {
  const [title, setTitle] = useState(chore.title);
  const [description, setDescription] = useState(chore.description || '');
  const [reward, setReward] = useState(
    chore.reward_amount ? String(chore.reward_amount) : ''
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      const patch: Parameters<typeof choresAPI.updateChore>[1] = {
        title,
        description: description || undefined,
      };
      if (reward !== '') {
        const num = Number(reward);
        if (Number.isFinite(num) && num >= 0) {
          patch.reward_amount = num;
        }
      }
      const updated = await choresAPI.updateChore(chore.id, patch);
      onSaved(updated);
    } catch (e) {
      setErr(errorMessage(e, "We couldn't save your changes. Try again in a moment."));
    } finally {
      setSaving(false);
    }
  };

  const idBase = `edit-${chore.id}`;

  return (
    <li className="rounded-xl border-2 border-cg-sage/30 bg-cg-sage/5 p-4 space-y-2">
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
      <div>
        <label htmlFor={`${idBase}-reward`} className="text-sm font-semibold text-foreground block mb-1">Reward in dollars (optional)</label>
        <input
          id={`${idBase}-reward`}
          type="number"
          step="0.01"
          min="0"
          inputMode="decimal"
          value={reward}
          onChange={(e) => setReward(e.target.value)}
          placeholder="0.00"
          className={fieldClass}
        />
      </div>
      {err && <p role="alert" className="text-sm text-cg-error">{err}</p>}
      <div className="flex gap-2">
        <Button
          type="button"
          className="flex-1"
          onClick={save}
          disabled={saving || !title.trim()}
        >
          {saving ? 'Saving changes…' : 'Save changes'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancelEdit}>
          Cancel
        </Button>
      </div>
    </li>
  );
}

/* ───────── Create dialog ───────── */

function CreateChoreDialog({
  open,
  familyFileId,
  kids,
  onClose,
  onCreated,
}: {
  open: boolean;
  familyFileId: string;
  kids: FamilyFileChild[];
  onClose: () => void;
  onCreated: (c: Chore) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle style={{ fontFamily: 'var(--font-serif)' }}>New chore</DialogTitle>
          <DialogDescription>
            Pick a child, name the chore, and add a reward if you like.
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so the form starts fresh every time. */}
        {open && (
          <CreateChoreForm
            familyFileId={familyFileId}
            kids={kids}
            onClose={onClose}
            onCreated={onCreated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CreateChoreForm({
  familyFileId,
  kids,
  onClose,
  onCreated,
}: {
  familyFileId: string;
  kids: FamilyFileChild[];
  onClose: () => void;
  onCreated: (c: Chore) => void;
}) {
  const [childId, setChildId] = useState(kids[0]?.id || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [reward, setReward] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    if (!childId || !title.trim()) {
      setErr('Pick a child and give the chore a name.');
      return;
    }
    setSubmitting(true);
    setErr(null);
    try {
      const payload: Parameters<typeof choresAPI.createChore>[0] = {
        family_file_id: familyFileId,
        child_id: childId,
        title: title.trim(),
      };
      if (description.trim()) payload.description = description.trim();
      if (reward !== '') {
        const num = Number(reward);
        if (Number.isFinite(num) && num >= 0) payload.reward_amount = num;
      }
      if (dueAt) payload.due_at = new Date(dueAt).toISOString();
      const created = await choresAPI.createChore(payload);
      onCreated(created);
    } catch (e) {
      setErr(errorMessage(e, "We couldn't create this chore. Try again in a moment."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="new-chore-child" className="text-sm font-semibold text-foreground block mb-1">
          Child
        </label>
        <select
          id="new-chore-child"
          value={childId}
          onChange={(e) => setChildId(e.target.value)}
          className={fieldClass}
        >
          {kids.map((c) => (
            <option key={c.id} value={c.id}>
              {c.preferred_name || c.first_name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="new-chore-title" className="text-sm font-semibold text-foreground block mb-1">
          Title
        </label>
        <input
          id="new-chore-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Take out the trash"
          className={fieldClass}
        />
      </div>

      <div>
        <label htmlFor="new-chore-desc" className="text-sm font-semibold text-foreground block mb-1">
          Description (optional)
        </label>
        <textarea
          id="new-chore-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          placeholder="Any details or instructions"
          className={fieldClass}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="new-chore-reward" className="text-sm font-semibold text-foreground block mb-1">
            Reward in dollars (optional)
          </label>
          <input
            id="new-chore-reward"
            type="number"
            step="0.01"
            min="0"
            inputMode="decimal"
            value={reward}
            onChange={(e) => setReward(e.target.value)}
            placeholder="0.00"
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="new-chore-due" className="text-sm font-semibold text-foreground block mb-1">
            Due (optional)
          </label>
          <input
            id="new-chore-due"
            type="datetime-local"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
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
          disabled={submitting || !title.trim() || !childId}
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          Create chore
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
