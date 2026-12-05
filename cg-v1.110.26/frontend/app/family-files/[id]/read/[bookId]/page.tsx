'use client';

/**
 * Parent-side solo book reader (a preview of a KidSpace book).
 *
 * Reading together happens on a video call: the library's "Read together"
 * button starts a KidComs call that opens the book in Theater on both
 * screens. This page shares nothing. With `?childId={id}` the server applies
 * that child's age band and hidden titles to the grant.
 */

import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Document, Page } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { usePlaybackGrant } from '@/hooks/use-screen-time';
import { mediaFetch } from '@/components/kidcoms/theater-playback';
import { useFitBox, useSwipePages } from '@/components/kidcoms/pdf-reader-kit';
import { clampPage } from '@/components/kidcoms/theater-protocol';
import { cn } from '@/lib/utils';

/** Widest a page gets at 100% on big screens (it fits the width on phones). */
const MAX_PAGE_WIDTH = 900;
const MIN_SCALE = 1;
const MAX_SCALE = 2.5;

interface BookPayload {
  id: string;
  title: string;
  author_name?: string | null;
  page_count?: number;
}

/** The library list for this parent; with a child, filtered for that child. */
function booksPath(childId: string | null): string {
  return `/api/v1/kidspace/books?limit=200${childId ? `&child_id=${encodeURIComponent(childId)}` : ''}`;
}

function ReaderContent() {
  const params = useParams();
  const searchParams = useSearchParams();

  const familyFileId = params?.id as string;
  const bookId = params?.bookId as string;
  const childId = searchParams?.get('childId') || null;

  const [book, setBook] = useState<BookPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(MIN_SCALE);
  const [fitRef, box] = useFitBox<HTMLDivElement>();

  // The server grants the book before any page is fetched. With a child in
  // the address, that child's age band and hidden titles apply here too.
  const playback = usePlaybackGrant('book', bookId || null, {
    active: false,
    autoStart: true,
    childId,
  });
  const refused = playback.status === 'unavailable' || playback.status === 'error';

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await mediaFetch(booksPath(childId));
        if (!res.ok) throw new Error('API error');
        const data = await res.json();
        const items: BookPayload[] = data.books || data || [];
        const found = items.find((b) => b.id === bookId);
        if (cancelled) return;
        if (found) setBook(found);
        else setError("We couldn't find this book. Go back to the library and pick another.");
      } catch {
        if (!cancelled) setError("We couldn't load this book. Check your connection and refresh the page.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bookId, childId]);

  const prevPage = useCallback(() => setPageNumber((p) => clampPage(p - 1, numPages)), [numPages]);
  const nextPage = useCallback(() => setPageNumber((p) => clampPage(p + 1, numPages)), [numPages]);
  const swipe = useSwipePages(prevPage, nextPage, scale <= MIN_SCALE);

  // Less the page's 1px border on each side, so 100% never scrolls sideways.
  const pageWidth = box.width > 2 ? Math.floor(Math.min(box.width - 2, MAX_PAGE_WIDTH) * scale) : undefined;

  const libraryHref = `/family-files/${familyFileId}/library${childId ? `?childId=${encodeURIComponent(childId)}` : ''}`;

  return (
    <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
      <Navigation />

      <header className="bg-card border-b-2 border-border">
        <div className="max-w-5xl mx-auto px-3 sm:px-4 py-3 flex items-center gap-2 sm:gap-3">
          <Link
            href={libraryHref}
            className="h-11 w-11 shrink-0 flex items-center justify-center rounded-xl hover:bg-muted transition-colors"
            aria-label="Back to the library"
          >
            <ArrowLeft className="h-5 w-5 text-muted-foreground" />
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold text-foreground truncate">
              {book?.title || 'Loading the book…'}
            </h1>
            {book?.author_name && (
              <p className="text-sm text-muted-foreground truncate">
                by {book.author_name}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setScale((s) => Math.max(MIN_SCALE, s - 0.25))}
              disabled={scale <= MIN_SCALE}
              className="h-11 w-11 flex items-center justify-center rounded-xl hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="hidden sm:inline text-sm font-mono tabular-nums min-w-[3rem] text-center" aria-live="polite">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setScale((s) => Math.min(MAX_SCALE, s + 0.25))}
              disabled={scale >= MAX_SCALE}
              className="h-11 w-11 flex items-center justify-center rounded-xl hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-2 sm:px-4 py-4 sm:py-6">
        <div className="rounded-2xl bg-card border-2 border-border p-2 sm:p-4">
          {error || refused ? (
            <div className="flex items-center justify-center min-h-[50vh]">
              <p role="alert" className="text-cg-error font-semibold text-center">
                {error ||
                  (playback.status === 'unavailable'
                    ? "This book isn't available here. Go back to the library and pick another."
                    : "We couldn't open this book. Refresh the page to try again.")}
              </p>
            </div>
          ) : !book || !playback.url ? (
            <div className="flex items-center justify-center min-h-[50vh]" role="status">
              <Loader2 className="w-8 h-8 text-muted-foreground animate-spin" />
              <span className="sr-only">Loading the book…</span>
            </div>
          ) : (
            <>
              <div
                ref={fitRef}
                className="overflow-x-auto"
                onTouchStart={swipe.onTouchStart}
                onTouchEnd={swipe.onTouchEnd}
              >
                <Document
                  file={playback.url}
                  onLoadSuccess={({ numPages }) => {
                    setNumPages(numPages);
                    setPageNumber((p) => clampPage(p, numPages));
                    setError(null);
                  }}
                  onLoadError={(e) => {
                    console.error('PDF load error:', e);
                    setError("We couldn't open this book. Refresh the page to try again.");
                  }}
                  className="flex w-max min-w-full justify-center"
                  loading={
                    <div className="flex items-center justify-center min-h-[50vh]" role="status">
                      <Loader2 className="w-8 h-8 text-muted-foreground animate-spin" />
                      <span className="sr-only">Loading the book…</span>
                    </div>
                  }
                >
                  {pageWidth !== undefined && (
                    <Page
                      pageNumber={pageNumber}
                      width={pageWidth}
                      renderTextLayer
                      renderAnnotationLayer
                      className="border border-border"
                    />
                  )}
                </Document>
              </div>

              {numPages > 0 && (
                <div className="mt-4 sm:mt-6 flex items-center justify-center gap-4">
                  <button
                    type="button"
                    onClick={prevPage}
                    disabled={pageNumber <= 1}
                    className={cn(
                      'h-12 w-12 flex items-center justify-center rounded-full transition-colors',
                      pageNumber <= 1
                        ? 'bg-muted text-muted-foreground cursor-not-allowed'
                        : 'bg-cg-sage text-white hover:bg-cg-sage-dark',
                    )}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-6 h-6" />
                  </button>
                  <div className="px-5 py-2 rounded-full bg-muted">
                    <span className="text-sm font-mono tabular-nums" aria-live="polite">
                      <span className="sr-only">Page </span>{pageNumber} / {numPages}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={nextPage}
                    disabled={pageNumber >= numPages}
                    className={cn(
                      'h-12 w-12 flex items-center justify-center rounded-full transition-colors',
                      pageNumber >= numPages
                        ? 'bg-muted text-muted-foreground cursor-not-allowed'
                        : 'bg-cg-sage text-white hover:bg-cg-sage-dark',
                    )}
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-6 h-6" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export default function ParentBookReaderPage() {
  return (
    <ProtectedRoute>
      <ReaderContent />
    </ProtectedRoute>
  );
}
