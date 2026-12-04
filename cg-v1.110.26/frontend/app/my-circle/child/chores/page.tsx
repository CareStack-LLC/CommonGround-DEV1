'use client';

/**
 * Wave 3 C2 — Child's chores page.
 *
 * Lists chores assigned to the logged-in child, lets them mark one complete
 * (which flips status to "completed" → parent reviews → approve pays the
 * wallet). Shows rejection feedback from a parent when a chore was sent back.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Star,
  X,
} from 'lucide-react';
import { choresAPI, Chore } from '@/lib/api';
import { safeCurrency } from '@/lib/format-utils';

// Client-side photo constraints. Kept in sync with the backend's
// CHORE_PROOF_* constants so we reject before wasting an upload.
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_PHOTO_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
];

/**
 * Shrink an oversized image to fit within MAX_PHOTO_BYTES using a plain
 * canvas (no new deps). Re-encodes as JPEG at decreasing quality until it
 * fits or we give up. HEIC can't be decoded by most browsers into a canvas,
 * so we bail out and let the backend decide.
 */
async function compressIfNeeded(file: File): Promise<File> {
  if (file.size <= MAX_PHOTO_BYTES) return file;
  if (file.type === 'image/heic') return file; // can't decode; send as-is

  const img = document.createElement('img');
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not read image'));
      img.src = url;
    });

    // Start from the original dimensions and step down until the re-encoded
    // blob is under the cap. Most phone photos land on the first pass.
    let width = img.naturalWidth;
    let height = img.naturalHeight;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    for (let attempt = 0; attempt < 5; attempt++) {
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const quality = 0.85 - attempt * 0.1;
      const blob: Blob | null = await new Promise((r) =>
        canvas.toBlob(r, 'image/jpeg', Math.max(quality, 0.45))
      );
      if (blob && blob.size <= MAX_PHOTO_BYTES) {
        return new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), {
          type: 'image/jpeg',
        });
      }
      // Shrink dimensions ~20% each retry.
      width = Math.round(width * 0.8);
      height = Math.round(height * 0.8);
    }
    return file; // fall through; server will reject if still too big
  } finally {
    URL.revokeObjectURL(url);
  }
}

type StatusFilter = 'active' | 'done' | 'all';

function statusGroup(status: Chore['status']): 'active' | 'done' {
  if (status === 'approved' || status === 'cancelled') return 'done';
  return 'active';
}

function statusLabel(status: Chore['status']) {
  switch (status) {
    case 'pending':
      return 'To do';
    case 'completed':
      return 'Waiting on parent';
    case 'approved':
      return 'Done';
    case 'rejected':
      return 'Try again';
    case 'cancelled':
      return 'Cancelled';
  }
}

export default function ChildChoresPage() {
  const router = useRouter();
  const [chores, setChores] = useState<Chore[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>('active');
  const [error, setError] = useState<string | null>(null);
  const [completingId, setCompletingId] = useState<string | null>(null);
  // The chore currently being completed in the proof sheet. Null = sheet closed.
  const [proofChore, setProofChore] = useState<Chore | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const rows = await choresAPI.listMyChoresAsChild();
      setChores(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn't open your chores just now.");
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount (pre-existing pattern)
    load();
  }, [router, load]);

  const submitComplete = async (
    chore: Chore,
    opts: { photo?: File; note?: string }
  ) => {
    setCompletingId(chore.id);
    try {
      const updated = await choresAPI.markChoreCompleteAsChild(chore.id, opts);
      setChores((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setProofChore(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again in a little while.");

    } finally {
      setCompletingId(null);
    }
  };

  const visible =
    filter === 'all'
      ? chores
      : chores.filter((c) => statusGroup(c.status) === filter);

  return (
    <div className="min-h-screen bg-kid-cream text-kid-ink">
      <header className="sticky top-0 z-10 bg-kid-cream border-b border-kid-line">
        <div className="max-w-3xl mx-auto flex items-center justify-between px-4 py-2">
          <button
            onClick={() => router.push('/my-circle/child/dashboard')}
            className="kid-target rounded-kid !px-3 flex items-center gap-2 text-kid-ink hover:bg-kid-wash text-lg font-semibold"
          >
            <ArrowLeft className="h-6 w-6" aria-hidden="true" />
            Back
          </button>
          <h1 className="!text-2xl text-kid-ink font-bold" style={{ fontFamily: 'var(--font-kid-heading)' }}>
            My Chores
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
          {(['active', 'done', 'all'] as StatusFilter[]).map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={`!py-2 rounded-full text-lg font-semibold transition-colors ${
                filter === f
                  ? 'bg-kid-go text-white'
                  : 'bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash'
              }`}
            >
              {f === 'active' ? 'To do' : f === 'done' ? 'Done' : 'All'}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-5 space-y-3">
        {error && (
          <div role="alert" className="rounded-kid bg-kid-help-wash border border-kid-line text-kid-ink px-4 py-3 text-base">
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-10 w-10 animate-spin text-kid-go" aria-label="Loading" />
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-kid border border-kid-line bg-kid-wash px-4 py-10 text-center">
            <Star className="h-10 w-10 text-kid-warm mx-auto mb-2" aria-hidden="true" />
            <p className="text-kid-ink text-lg">
              {filter === 'active'
                ? 'No chores right now. Enjoy your free time.'
                : 'Nothing here yet.'}
            </p>
          </div>
        ) : (
          visible.map((chore) => {
            const isCompleting = completingId === chore.id;
            const canComplete = chore.status === 'pending' || chore.status === 'rejected';
            return (
              <div
                key={chore.id}
                className="rounded-kid border border-kid-line bg-kid-card px-4 py-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3
                        className="!text-xl text-kid-ink font-bold"
                        style={{ fontFamily: 'var(--font-kid-heading)' }}
                      >
                        {chore.title}
                      </h3>
                      <span
                        className={`text-base font-semibold px-3 py-0.5 rounded-full ${
                          chore.status === 'approved'
                            ? 'bg-kid-go-wash text-kid-go'
                            : chore.status === 'rejected'
                              ? 'bg-kid-wash text-kid-warm'
                              : chore.status === 'completed'
                                ? 'bg-kid-info-wash text-kid-info'
                                : chore.status === 'cancelled'
                                  ? 'bg-kid-wash text-kid-muted'
                                  : 'bg-kid-go-wash text-kid-go'
                        }`}
                      >
                        {statusLabel(chore.status)}
                      </span>
                    </div>
                    {chore.description && (
                      <p className="text-kid-ink text-base mt-1">{chore.description}</p>
                    )}
                    {chore.due_at && (
                      <p className="text-kid-muted text-base mt-1 flex items-center gap-1">
                        <Clock className="h-4 w-4" aria-hidden="true" />
                        Due {new Date(chore.due_at).toLocaleDateString()}
                      </p>
                    )}
                    {chore.status === 'rejected' && chore.rejection_reason && (
                      <p className="mt-2 text-kid-ink text-base bg-kid-wash border border-kid-line rounded-2xl px-3 py-2">
                        <span className="font-semibold">Your parent says:</span> {chore.rejection_reason}
                      </p>
                    )}
                  </div>
                  {chore.reward_amount && Number(chore.reward_amount) > 0 && (
                    <div className="text-right flex-shrink-0">
                      <p className="text-base text-kid-muted">You earn</p>
                      <p className="text-kid-go text-lg font-bold">
                        {safeCurrency(chore.reward_amount)}
                      </p>
                    </div>
                  )}
                </div>

                {canComplete && (
                  <button
                    onClick={() => setProofChore(chore)}
                    disabled={isCompleting}
                    className="kid-target rounded-kid mt-3 w-full flex items-center justify-center gap-2 bg-kid-go hover:bg-kid-go-hover disabled:opacity-60 disabled:cursor-wait text-white text-lg font-bold transition-colors"
                  >
                    {isCompleting ? (
                      <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                    )}
                    I did it!
                  </button>
                )}

                {(chore.has_completion_photo || chore.completion_note) &&
                  (chore.status === 'completed' ||
                    chore.status === 'approved' ||
                    chore.status === 'rejected') && (
                    <div className="mt-3 flex items-start gap-3">
                      {/* The photo itself is for parents only. */}
                      {chore.has_completion_photo && (
                        <span className="flex items-center gap-1.5 text-base text-kid-muted">
                          <ImageIcon className="h-5 w-5" aria-hidden="true" />
                          Photo sent
                        </span>
                      )}
                      {chore.completion_note && (
                        <p className="text-base text-kid-muted italic flex-1">
                          &ldquo;{chore.completion_note}&rdquo;
                        </p>
                      )}
                    </div>
                  )}

                {chore.status === 'completed' && (
                  <div className="mt-3 flex items-center gap-2 text-base text-kid-info">
                    <Clock className="h-5 w-5" aria-hidden="true" />
                    A parent will check it soon.
                  </div>
                )}

                {chore.status === 'approved' && (
                  <div className="mt-3 flex items-center gap-2 text-base text-kid-go">
                    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    All done. Nice work.
                  </div>
                )}

                {chore.status === 'cancelled' && (
                  <div className="mt-3 flex items-center gap-2 text-base text-kid-muted">
                    <X className="h-5 w-5" aria-hidden="true" />
                    A parent took this one off your list.
                  </div>
                )}
              </div>
            );
          })
        )}
      </main>

      {proofChore && (
        <ProofSheet
          chore={proofChore}
          submitting={completingId === proofChore.id}
          onClose={() => setProofChore(null)}
          onSubmit={(opts) => submitComplete(proofChore, opts)}
        />
      )}
    </div>
  );
}

/* ────────────── Proof-of-completion sheet (photo + note) ────────────── */

function ProofSheet({
  chore,
  submitting,
  onClose,
  onSubmit,
}: {
  chore: Chore;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (opts: { photo?: File; note?: string }) => void;
}) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Revoke object URL when the preview changes or the sheet closes, so we
  // don't leak blob URLs into the tab's memory.
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFile = async (f: File | null) => {
    setLocalError(null);
    if (!f) {
      setPhoto(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      return;
    }
    if (!ALLOWED_PHOTO_TYPES.includes(f.type)) {
      setLocalError('Please pick a photo (JPG, PNG, WebP or HEIC).');
      return;
    }
    setPreparing(true);
    try {
      const prepared = await compressIfNeeded(f);
      if (prepared.size > MAX_PHOTO_BYTES) {
        setLocalError('That photo is too big. Try taking a new one.');
        return;
      }
      setPhoto(prepared);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(prepared));
    } catch {
      setLocalError("We couldn't open that photo. Try another one.");
    } finally {
      setPreparing(false);
    }
  };

  const submit = () => {
    if (submitting || preparing) return;
    onSubmit({
      photo: photo ?? undefined,
      note: note.trim() || undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--portal-overlay)] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mark it done"
        className="w-full max-w-md bg-kid-card border-t sm:border border-kid-line rounded-t-kid sm:rounded-kid shadow-md p-5 space-y-4 text-kid-ink"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p
              className="text-2xl font-bold text-kid-ink"
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              Mark it done
            </p>
            <p className="text-base text-kid-muted truncate">{chore.title}</p>
          </div>
          <button
            onClick={onClose}
            className="kid-target rounded-full !p-0 flex items-center justify-center text-kid-ink hover:bg-kid-wash"
            aria-label="Close"
          >
            <X className="h-7 w-7" aria-hidden="true" />
          </button>
        </div>

        <p className="text-base text-kid-muted">
          You can add a photo if you like. It helps your parent check it faster.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0] || null)}
        />

        {previewUrl ? (
          <div className="relative rounded-kid overflow-hidden border border-kid-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt="Preview"
              className="w-full max-h-64 object-cover"
            />
            <button
              onClick={() => handleFile(null)}
              className="absolute top-2 right-2 rounded-full !p-0 flex items-center justify-center bg-kid-card border border-kid-line hover:bg-kid-wash"
              aria-label="Remove photo"
            >
              <X className="h-6 w-6 text-kid-ink" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={preparing}
            className="kid-target w-full flex items-center justify-center gap-2 border-2 border-dashed border-kid-line hover:border-kid-go bg-kid-wash rounded-kid !py-6 text-kid-ink transition-colors"
          >
            {preparing ? (
              <Loader2 className="h-6 w-6 animate-spin text-kid-go" aria-label="Getting your photo ready" />
            ) : (
              <>
                <Camera className="h-6 w-6 text-kid-go" aria-hidden="true" />
                <span className="text-lg font-semibold">Add a photo</span>
              </>
            )}
          </button>
        )}

        {!previewUrl && !preparing && (
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 text-base text-kid-info hover:underline !py-2"
          >
            <ImageIcon className="h-5 w-5" aria-hidden="true" />
            or pick from your photos
          </button>
        )}

        <div>
          <label className="block text-base font-semibold text-kid-ink mb-1">
            Add a note (if you want)
          </label>
          <textarea aria-label="Note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 500))}
            rows={2}
            placeholder="I did the dishes and swept the floor"
            className="w-full rounded-2xl bg-kid-card border border-kid-line px-3 py-2 text-base text-kid-ink placeholder:text-kid-muted focus:outline-none focus:ring-2 focus:ring-kid-go"
          />
        </div>

        {localError && (
          <p role="alert" className="text-base text-kid-ink bg-kid-help-wash border border-kid-line rounded-2xl px-3 py-2">
            {localError}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <button
            onClick={submit}
            disabled={submitting || preparing}
            className="kid-target rounded-kid flex-1 flex items-center justify-center gap-2 bg-kid-go hover:bg-kid-go-hover disabled:opacity-60 text-white text-lg font-bold transition-colors"
          >
            {submitting ? (
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            )}
            {photo ? 'Send with photo' : 'Mark done'}
          </button>
          <button
            onClick={onClose}
            disabled={submitting}
            className="kid-target rounded-kid text-lg font-semibold text-kid-ink bg-kid-card border border-kid-line hover:bg-kid-wash disabled:opacity-60"
          >
            Not yet
          </button>
        </div>
      </div>
    </div>
  );
}
