'use client';

import { Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle, ChevronLeft, FileText, Loader2, RotateCcw, Upload } from 'lucide-react';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { useFamilyFeatures } from '@/hooks/use-family-features';
import { APIError } from '@/lib/api';
import {
  ACCEPTED_TYPES,
  MAX_UPLOAD_BYTES,
  courtOrderAPI,
  uploadCourtOrder,
  type CourtOrderListItem,
} from '@/lib/court-order-api';

type Phase =
  | { kind: 'idle' }
  | { kind: 'uploading'; progress: number }
  | { kind: 'reading'; uploadId: string }
  | { kind: 'slow'; uploadId: string }
  | { kind: 'failed'; message: string; uploadId?: string };

const POLL_MS = 2500;
const POLL_LIMIT_MS = 3 * 60 * 1000;

function statusText(item: CourtOrderListItem): string {
  if (item.agreement_status === 'active') return 'In effect';
  if (item.agreement_id) return 'Waiting for confirmation';
  if (item.status === 'completed') return 'Ready to review';
  if (item.status === 'failed') return 'Couldn’t be read';
  return 'Reading…';
}

function CourtOrderUploadContent() {
  const router = useRouter();
  const familyFileId = useSearchParams().get('familyFileId');
  const { loading, isOn } = useFamilyFeatures(familyFileId);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [previous, setPrevious] = useState<CourtOrderListItem[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const enabled = isOn('schedule_v2');

  useEffect(() => {
    if (!familyFileId || !enabled) return;
    let alive = true;
    courtOrderAPI
      .list(familyFileId)
      .then((items) => alive && setPrevious(items))
      .catch(() => alive && setPrevious([]));
    return () => {
      alive = false;
    };
  }, [familyFileId, enabled]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const poll = useCallback(
    async (uploadId: string) => {
      const started = Date.now();
      const signal = abortRef.current?.signal;
      while (!signal?.aborted) {
        try {
          const r = await courtOrderAPI.review(uploadId);
          if (r.status === 'completed') {
            router.push(`/agreements/court-order/${uploadId}`);
            return;
          }
          if (r.status === 'failed') {
            setPhase({
              kind: 'failed',
              uploadId,
              message:
                'We couldn’t read this document. Try a clearer scan or photo, or the PDF from the court’s website.',
            });
            return;
          }
        } catch {
          // transient; keep polling until the time limit
        }
        if (Date.now() - started > POLL_LIMIT_MS) {
          setPhase({ kind: 'slow', uploadId });
          return;
        }
        await new Promise((res) => setTimeout(res, POLL_MS));
      }
    },
    [router],
  );

  const pick = (f: File | null | undefined) => {
    setFileError(null);
    setPhase({ kind: 'idle' });
    if (!f) return;
    if (f.size > MAX_UPLOAD_BYTES) {
      setFile(null);
      setFileError('This file is larger than 20 MB. Try a smaller scan or split the document.');
      return;
    }
    const okType = /\.(pdf|jpe?g|png|webp|docx)$/i.test(f.name) || ACCEPTED_TYPES.includes(f.type || '#');
    if (!okType) {
      setFile(null);
      setFileError('Choose a PDF, a photo (JPG, PNG or WebP) or a Word document (.docx).');
      return;
    }
    setFile(f);
  };

  const start = async () => {
    if (!familyFileId) return;
    if (!file) {
      setFileError('Choose your court order first.');
      inputRef.current?.focus();
      return;
    }
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    setPhase({ kind: 'uploading', progress: 0 });
    statusRef.current?.focus();
    try {
      const { upload_id } = await uploadCourtOrder(
        familyFileId,
        file,
        (p) => setPhase({ kind: 'uploading', progress: p }),
        abortRef.current.signal,
      );
      setPhase({ kind: 'reading', uploadId: upload_id });
      await poll(upload_id);
    } catch (e) {
      const err = e as APIError;
      if (err.status === -1) {
        setPhase({ kind: 'idle' });
        return;
      }
      setPhase({ kind: 'failed', message: err.message || 'The upload failed. Please try again.' });
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    setPhase({ kind: 'idle' });
  };

  const busy = phase.kind === 'uploading' || phase.kind === 'reading';

  if (!familyFileId) {
    return (
      <Shell>
        <Notice title="Choose a family file first">
          Open <Link className="underline" href="/agreements">Agreements</Link> and pick the family file this order is for.
        </Notice>
      </Shell>
    );
  }
  if (loading) {
    return (
      <Shell>
        <div className="flex justify-center py-16" role="status">
          <Loader2 className="h-8 w-8 animate-spin text-[var(--portal-primary)]" aria-hidden="true" />
          <span className="sr-only">Loading…</span>
        </div>
      </Shell>
    );
  }
  if (!enabled) {
    return (
      <Shell>
        <Notice title="Not available yet">Court-order import isn&apos;t turned on for this family yet.</Notice>
      </Shell>
    );
  }

  return (
    <Shell familyFileId={familyFileId}>
      <section className="rounded-2xl border-2 border-border bg-card p-5 sm:p-6 shadow-sm">
        <h2 className="text-lg font-bold text-foreground">Upload your court order</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A custody order such as an FL-311 or FL-341. A PDF works best; a clear photo of each page also works.
          Up to 20 MB. Nothing is shared or added to your calendar until you&apos;ve both checked it.
        </p>

        <label
          htmlFor="court-order-file"
          onDragOver={(e: DragEvent) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e: DragEvent) => {
            e.preventDefault();
            setDragging(false);
            if (!busy) pick(e.dataTransfer.files?.[0]);
          }}
          className={`mt-5 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${
            dragging ? 'border-[var(--portal-primary)] bg-[var(--portal-primary)]/5' : 'border-border hover:border-[var(--portal-primary)]/50'
          } ${busy ? 'pointer-events-none opacity-60' : ''}`}
        >
          <Upload className="h-7 w-7 text-[var(--portal-primary)]" aria-hidden="true" />
          <span className="font-semibold text-foreground">{file ? file.name : 'Choose a file or drop it here'}</span>
          <span className="text-xs text-muted-foreground">
            {file ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : 'PDF, JPG, PNG, WebP or DOCX'}
          </span>
        </label>
        <input
          ref={inputRef}
          id="court-order-file"
          type="file"
          accept={ACCEPTED_TYPES}
          className="sr-only"
          disabled={busy}
          aria-describedby={fileError ? 'court-order-file-error' : undefined}
          aria-invalid={fileError ? true : undefined}
          onChange={(e: ChangeEvent<HTMLInputElement>) => pick(e.target.files?.[0])}
        />
        {fileError && (
          <p id="court-order-file-error" className="mt-2 flex items-center gap-1.5 text-sm font-medium text-cg-error">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            {fileError}
          </p>
        )}

        <div ref={statusRef} tabIndex={-1} className="mt-5 outline-none" aria-live="polite">
          {phase.kind === 'uploading' && (
            <div>
              <div className="flex justify-between text-sm font-medium text-foreground">
                <span>Uploading…</span>
                <span>{Math.round(phase.progress * 100)}%</span>
              </div>
              <div
                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(phase.progress * 100)}
              >
                <div
                  className="h-full rounded-full bg-[var(--portal-primary)] transition-[width]"
                  style={{ width: `${Math.round(phase.progress * 100)}%` }}
                />
              </div>
            </div>
          )}
          {phase.kind === 'reading' && (
            <p className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Reading your order. This usually takes under a minute.
            </p>
          )}
          {phase.kind === 'slow' && (
            <div className="rounded-xl bg-muted p-4 text-sm">
              <p className="font-medium text-foreground">This is taking longer than usual.</p>
              <p className="mt-1 text-muted-foreground">
                You can leave this page; the order will be listed below when it&apos;s ready.
              </p>
              <button
                type="button"
                onClick={() => {
                  abortRef.current = new AbortController();
                  setPhase({ kind: 'reading', uploadId: phase.uploadId });
                  void poll(phase.uploadId);
                }}
                className="mt-3 inline-flex items-center gap-2 rounded-lg border-2 border-border bg-card px-3 py-1.5 font-semibold"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Keep waiting
              </button>
            </div>
          )}
          {phase.kind === 'failed' && (
            <div role="alert" className="rounded-xl border-2 border-cg-error-subtle bg-cg-error-subtle/40 p-4 text-sm">
              <p className="flex items-center gap-2 font-semibold text-cg-error-deep">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                {phase.message}
              </p>
            </div>
          )}
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          {busy ? (
            <button
              type="button"
              onClick={cancel}
              className="rounded-xl border-2 border-border bg-card px-5 py-2.5 font-bold text-foreground"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={start}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--portal-primary)] px-5 py-2.5 font-bold text-white shadow-md hover:shadow-lg"
            >
              {phase.kind === 'failed' ? (
                <>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Try again
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Upload and read
                </>
              )}
            </button>
          )}
        </div>
      </section>

      {previous && previous.length > 0 && (
        <section className="mt-6 rounded-2xl border-2 border-border bg-card p-5 shadow-sm">
          <h2 className="font-bold text-foreground">Orders you&apos;ve uploaded</h2>
          <ul className="mt-3 divide-y divide-border">
            {previous.map((item) => (
              <li key={item.upload_id}>
                {item.status === 'completed' ? (
                  <Link
                    href={`/agreements/court-order/${item.upload_id}`}
                    className="flex items-center gap-3 py-3 hover:text-[var(--portal-primary)]"
                  >
                    <PreviousRow item={item} />
                  </Link>
                ) : (
                  <div className="flex items-center gap-3 py-3">
                    <PreviousRow item={item} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Shell>
  );
}

function PreviousRow({ item }: { item: CourtOrderListItem }) {
  const Icon = item.agreement_status === 'active' ? CheckCircle : FileText;
  return (
    <>
      <Icon className="h-5 w-5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="flex-1 min-w-0">
        <span className="block truncate font-medium text-foreground">{item.filename}</span>
        <span className="block text-xs text-muted-foreground">
          {item.uploaded_at ? new Date(item.uploaded_at + (item.uploaded_at.endsWith('Z') ? '' : 'Z')).toLocaleDateString() : ''}
        </span>
      </span>
      <span className="text-sm text-muted-foreground">{statusText(item)}</span>
    </>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-border bg-card p-6 text-center shadow-sm">
      <h2 className="text-lg font-bold text-foreground">{title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

function Shell({ children, familyFileId }: { children: React.ReactNode; familyFileId?: string }) {
  return (
    <div className="min-h-screen bg-background pb-20 lg:pb-0">
      <Navigation />
      <main className="mx-auto max-w-2xl px-4 py-6 sm:py-8">
        <div className="mb-6 flex items-center gap-3">
          <Link
            href={familyFileId ? `/agreements?familyFileId=${encodeURIComponent(familyFileId)}` : '/agreements'}
            className="rounded-xl p-2 -ml-2 hover:bg-muted"
            aria-label="Back to agreements"
          >
            <ChevronLeft className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          </Link>
          <h1 className="text-2xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            Import a court order
          </h1>
        </div>
        {children}
      </main>
    </div>
  );
}

export default function CourtOrderUploadPage() {
  return (
    <ProtectedRoute>
      <Suspense fallback={null}>
        <CourtOrderUploadContent />
      </Suspense>
    </ProtectedRoute>
  );
}
