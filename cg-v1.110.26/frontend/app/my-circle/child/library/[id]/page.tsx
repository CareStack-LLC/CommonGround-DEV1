'use client';

/**
 * KidSpace solo storybook reader. Reading with a grown-up happens on a video
 * call (Theater), started from the library's "Read with a grown-up" button;
 * this page never shares pages with anyone.
 */

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { Document, Page } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Loader2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { OriginalsBadge } from '@/components/kidcoms/originals-badge';
import { kidspaceFetch } from '@/lib/kidspace-fetch';
import { usePlaybackGrant } from '@/hooks/use-screen-time';
import { TimesUp } from '@/components/kidcoms/times-up';
import { useFitBox, useSwipePages } from '@/components/kidcoms/pdf-reader-kit';
import { clampPage } from '@/components/kidcoms/theater-protocol';
import { hasSession } from '@/lib/participant-session';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

/** Widest a page gets at 100% on big screens (it fits the width on phones). */
const MAX_PAGE_WIDTH = 900;
const MIN_SCALE = 1;
const MAX_SCALE = 2.5;

interface ApiBook {
  id: string;
  title: string;
  cover_url?: string | null;
  page_count?: number | null;
  author_name?: string | null;
  author?: { name?: string } | null;
}

export default function BookReaderPage() {
  const router = useRouter();
  const params = useParams();
  const bookId = params.id as string;

  const [isLoading, setIsLoading] = useState(true);
  // The server decides whether this book may open (age, hidden titles,
  // today's time). Reading counts toward the daily budget while it is open.
  const playback = usePlaybackGrant('book', bookId || null, { active: true, autoStart: true });
  const timeUp = playback.status === 'time_up';
  const [bookLoaded, setBookLoaded] = useState(false);
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [scale, setScale] = useState<number>(MIN_SCALE);
  const [error, setError] = useState<string | null>(null);
  const [fitRef, box] = useFitBox<HTMLDivElement>();

  // Fetch book from API
  const [book, setBook] = useState<{ id: string; title: string; cover: string; pages: number; author: string } | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- function declaration below (hoisted)
    validateAndLoadUser();
    const fetchBook = async () => {
      try {
        const res = await kidspaceFetch(`${API_BASE}/api/v1/kidspace/books?limit=200`);
        if (res.ok) {
          const data = await res.json();
          const items = data.books || data || [];
          // The list holds details only; the pages come with the grant.
          const found = (items as ApiBook[]).find((b) => b.id === bookId);
          if (found) {
            setBook({
              id: found.id,
              title: found.title,
              cover: found.cover_url || '',
              pages: found.page_count || 0,
              author: found.author_name || found.author?.name || '',
            });
          }
        }
      } catch {
        // API unavailable
      } finally {
        setBookLoaded(true);
      }
    };
    fetchBook();
  }, [bookId]);

  function validateAndLoadUser() {
    try {
      const signedIn = hasSession('child');
      const userStr = localStorage.getItem('child_user');

      if (!signedIn || !userStr) {
        router.push('/my-circle/child');
        return;
      }

      const user = JSON.parse(userStr) as { familyFileId?: string };

      if (!user.familyFileId) {
        console.error('Missing family file ID');
        localStorage.clear();
        router.push('/my-circle/child');
        return;
      }

      setIsLoading(false);
    } catch (error) {
      console.error('Failed to load user:', error);
      localStorage.clear();
      router.push('/my-circle/child');
    }
  }

  function onDocumentLoadSuccess({ numPages }: { numPages: number }) {
    setNumPages(numPages);
    setPageNumber((p) => clampPage(p, numPages));
    setError(null);
  }

  function onDocumentLoadError(error: Error) {
    console.error('PDF load error:', error);
    setError("We couldn't open this book right now. Try again in a little while.");
  }

  const goToPrevPage = useCallback(() => {
    setPageNumber((prev) => clampPage(prev - 1, numPages));
  }, [numPages]);

  const goToNextPage = useCallback(() => {
    setPageNumber((prev) => clampPage(prev + 1, numPages));
  }, [numPages]);

  const swipe = useSwipePages(goToPrevPage, goToNextPage, scale <= MIN_SCALE);

  function zoomIn() {
    setScale((prev) => Math.min(MAX_SCALE, prev + 0.25));
  }

  function zoomOut() {
    setScale((prev) => Math.max(MIN_SCALE, prev - 0.25));
  }

  // Less the page's 1px border on each side, so 100% never scrolls sideways.
  const pageWidth = box.width > 2 ? Math.floor(Math.min(box.width - 2, MAX_PAGE_WIDTH) * scale) : undefined;

  if (isLoading || !bookLoaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-kid-cream">
        <div className="text-lg text-kid-muted" style={{ fontFamily: 'var(--font-kid-heading)' }}>Opening your book…</div>
      </div>
    );
  }

  // Not in this child's library, or the server would not open it.
  if (!book || playback.status === 'unavailable') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-kid-cream px-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-2 text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>We can&apos;t find this book</h1>
          <p className="text-lg text-kid-muted mb-6" style={{ fontFamily: 'var(--font-kid-body)' }}>Let&apos;s go back and pick another one.</p>
          <button
            onClick={() => router.push('/my-circle/child/library')}
            className="kid-target bg-kid-warm hover:bg-kid-warm-hover text-white px-6 py-3 rounded-kid font-bold text-lg transition-colors"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            Back to books
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-kid-cream overflow-x-hidden">
      {timeUp && <TimesUp />}

      {/* Header */}
      <header className="sticky top-0 z-10 bg-kid-cream border-b border-kid-line">
        <div className="max-w-5xl mx-auto px-3 sm:px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => router.push('/my-circle/child/library')}
                className="kid-target w-14 h-14 sm:w-16 sm:h-16 shrink-0 rounded-kid flex items-center justify-center transition-colors bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash"
                aria-label="Back to library"
              >
                <ArrowLeft className="w-7 h-7" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h1 className="text-lg sm:text-xl font-bold truncate text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                    {book.title}
                  </h1>
                  <span className="hidden sm:inline-flex shrink-0">
                    <OriginalsBadge size="sm" />
                  </span>
                </div>
                {book.author && (
                  <p className="text-base truncate text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>by {book.author}</p>
                )}
              </div>
            </div>

            {/* Zoom Controls */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                onClick={zoomOut}
                disabled={scale <= MIN_SCALE}
                className="w-12 h-12 rounded-full flex items-center justify-center transition-colors bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash disabled:opacity-40 disabled:cursor-not-allowed"
                aria-label="Make smaller"
              >
                <ZoomOut className="w-5 h-5" />
              </button>
              <span className="hidden sm:inline text-base font-bold min-w-[3rem] text-center text-kid-ink" style={{ fontFamily: 'var(--font-kid-body)' }}>
                {Math.round(scale * 100)}%
              </span>
              <button
                onClick={zoomIn}
                disabled={scale >= MAX_SCALE}
                className="w-12 h-12 rounded-full flex items-center justify-center transition-colors bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash disabled:opacity-40 disabled:cursor-not-allowed"
                aria-label="Make bigger"
              >
                <ZoomIn className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* PDF Viewer */}
      <main className="max-w-5xl mx-auto px-2 sm:px-4 py-4 sm:py-6">
        <div className="rounded-kid p-2 sm:p-4 bg-kid-card border border-kid-line">
          {timeUp ? null : !playback.url && playback.status !== 'error' ? (
            // The pages are fetched only after the server grants this book.
            <div className="flex items-center justify-center min-h-[50vh]" role="status" aria-label="Opening your book">
              <Loader2 className="w-8 h-8 text-kid-warm animate-spin" aria-hidden="true" />
            </div>
          ) : error || !playback.url ? (
            <div className="flex items-center justify-center min-h-[50vh]">
              <div className="text-center">
                <p className="text-kid-ink text-lg font-semibold mb-4" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  {error || "We couldn't open this book right now. Try again in a little while."}
                </p>
                <button
                  onClick={() => router.push('/my-circle/child/library')}
                  className="kid-target bg-kid-warm hover:bg-kid-warm-hover text-white px-6 py-3 rounded-kid font-bold text-lg transition-colors"
                  style={{ fontFamily: 'var(--font-kid-heading)' }}
                >
                  Back to books
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* PDF Document: fits the width; swipe to turn pages */}
              <div
                ref={fitRef}
                className="overflow-x-auto"
                onTouchStart={swipe.onTouchStart}
                onTouchEnd={swipe.onTouchEnd}
              >
                <Document
                  file={playback.url}
                  onLoadSuccess={onDocumentLoadSuccess}
                  onLoadError={onDocumentLoadError}
                  className="flex w-max min-w-full justify-center"
                  loading={
                    <div className="flex items-center justify-center min-h-[50vh]">
                      <Loader2 className="w-8 h-8 text-kid-warm animate-spin" />
                    </div>
                  }
                >
                  {pageWidth !== undefined && (
                    <Page
                      pageNumber={pageNumber}
                      width={pageWidth}
                      renderTextLayer={true}
                      renderAnnotationLayer={true}
                      className="border border-kid-line"
                    />
                  )}
                </Document>
              </div>

              {/* Page Navigation */}
              {numPages > 0 && (
                <div className="mt-4 sm:mt-6 flex items-center justify-center gap-4">
                  <button
                    onClick={goToPrevPage}
                    disabled={pageNumber <= 1}
                    className={cn(
                      'kid-target w-16 h-16 rounded-full flex items-center justify-center transition-colors',
                      pageNumber <= 1
                        ? 'opacity-40 cursor-not-allowed bg-kid-wash text-kid-muted'
                        : 'bg-kid-warm hover:bg-kid-warm-hover text-white'
                    )}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-8 h-8" />
                  </button>

                  <div className="px-5 py-2 rounded-full bg-kid-wash border border-kid-line">
                    <span className="text-lg font-bold text-kid-ink tabular-nums" style={{ fontFamily: 'var(--font-kid-body)' }}>
                      {pageNumber} / {numPages}
                    </span>
                  </div>

                  <button
                    onClick={goToNextPage}
                    disabled={pageNumber >= numPages}
                    className={cn(
                      'kid-target w-16 h-16 rounded-full flex items-center justify-center transition-colors',
                      pageNumber >= numPages
                        ? 'opacity-40 cursor-not-allowed bg-kid-wash text-kid-muted'
                        : 'bg-kid-warm hover:bg-kid-warm-hover text-white'
                    )}
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-8 h-8" />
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
