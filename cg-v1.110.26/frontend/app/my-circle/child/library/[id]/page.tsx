'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Loader2,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { OriginalsBadge } from '@/components/kidcoms/originals-badge';
import { useRealtimeBookRead } from '@/hooks/use-realtime-book-read';
import { kidspaceFetch } from '@/lib/kidspace-fetch';
import { usePlaybackGrant } from '@/hooks/use-screen-time';
import { TimesUp } from '@/components/kidcoms/times-up';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

// Set up PDF.js worker
pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface ApiBook {
  id: string;
  title: string;
  cover_url?: string | null;
  page_count?: number | null;
  author_name?: string | null;
  author?: { name?: string } | null;
}

interface ChildUserData {
  userId: string;
  childId: string;
  childName: string;
  avatarId?: string;
  familyFileId: string;
}

export default function BookReaderPage() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const bookId = params.id as string;

  // Read-together is opt-in via ?together=1 (kid clicks "Read with a
  // grown-up" from the library). Once enabled, we subscribe to the
  // broadcast channel AND announce the current page on every turn.
  const togetherMode = searchParams?.get('together') === '1';

  const [userData, setUserData] = useState<ChildUserData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // The server decides whether this book may open (age, hidden titles,
  // today's time). Reading counts toward the daily budget while it is open.
  const playback = usePlaybackGrant('book', bookId || null, { active: true, autoStart: true });
  const timeUp = playback.status === 'time_up';
  const [bookLoaded, setBookLoaded] = useState(false);
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [scale, setScale] = useState<number>(1.2);
  const [error, setError] = useState<string | null>(null);
  const [togetherStatus, setTogetherStatus] = useState<
    'subscribing' | 'connected' | 'error'
  >('subscribing');
  // Suppress the broadcast when the page change came FROM the remote
  // side (otherwise we'd echo it back and start a loop).
  const remoteDrivenRef = useRef<boolean>(false);

  // Fetch book from API
  const [book, setBook] = useState<{ id: string; title: string; cover: string; pages: number; author: string } | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- function declaration below (hoisted)
    validateAndLoadUser();
    const fetchBook = async () => {
      try {
        const res = await kidspaceFetch(`${API_BASE}/api/v1/kidspace/books?limit=50`);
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
      const token = localStorage.getItem('child_token');
      const userStr = localStorage.getItem('child_user');

      if (!token || !userStr) {
        router.push('/my-circle/child');
        return;
      }

      const user = JSON.parse(userStr) as ChildUserData;

      if (!user.familyFileId) {
        console.error('Missing family file ID');
        localStorage.clear();
        router.push('/my-circle/child');
        return;
      }

      setUserData(user);
      setIsLoading(false);
    } catch (error) {
      console.error('Failed to load user:', error);
      localStorage.clear();
      router.push('/my-circle/child');
    }
  }

  function onDocumentLoadSuccess({ numPages }: { numPages: number }) {
    setNumPages(numPages);
    setError(null);
  }

  function onDocumentLoadError(error: Error) {
    console.error('PDF load error:', error);
    setError("We couldn't open this book right now. Try again in a little while.");
  }

  // Broadcast to the remote side whenever THIS client turned the page.
  // `remoteDrivenRef` is flipped when we snap to the other side's page,
  // preventing the echo.
  const { sendPageChange } = useRealtimeBookRead({
    bookId: togetherMode ? bookId : null,
    childId: togetherMode ? userData?.childId ?? null : null,
    senderId: userData?.childId ?? 'anon',
    onPageReceived: (remotePage) => {
      if (remotePage < 1) return;
      remoteDrivenRef.current = true;
      setPageNumber(remotePage);
    },
    onStatusChange: setTogetherStatus,
  });

  useEffect(() => {
    if (!togetherMode) return;
    if (remoteDrivenRef.current) {
      // Local state caught up to the remote page — clear the flag and
      // skip the broadcast so we don't loop.
      remoteDrivenRef.current = false;
      return;
    }
    sendPageChange(pageNumber);
  }, [pageNumber, togetherMode, sendPageChange]);

  function goToPrevPage() {
    setPageNumber((prev) => Math.max(1, prev - 1));
  }

  function goToNextPage() {
    setPageNumber((prev) => Math.min(numPages, prev + 1));
  }

  function zoomIn() {
    setScale((prev) => Math.min(2.0, prev + 0.2));
  }

  function zoomOut() {
    setScale((prev) => Math.max(0.6, prev - 0.2));
  }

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
    <div className="min-h-screen bg-kid-cream">
      {timeUp && <TimesUp />}
      {togetherMode && (
        <div
          className={cn(
            'w-full text-center py-3 text-base font-semibold',
            togetherStatus === 'connected'
              ? 'bg-kid-go text-white'
              : togetherStatus === 'error'
                ? 'bg-kid-wash text-kid-warm'
                : 'bg-kid-wash text-kid-ink',
          )}
          style={{ fontFamily: 'var(--font-kid-heading)' }}
        >
          <span className="inline-flex items-center gap-2">
            <Users className="w-5 h-5" aria-hidden="true" />
            {togetherStatus === 'connected'
              ? 'Reading together. When you turn a page, they see it too.'
              : togetherStatus === 'error'
                ? 'We couldn\u2019t share the pages. You can keep reading on your own.'
                : 'Connecting\u2026'}
          </span>
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-10 bg-kid-cream border-b border-kid-line">
        <div className="max-w-5xl mx-auto px-4 py-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                onClick={() => router.push('/my-circle/child/library')}
                className="kid-target w-16 h-16 rounded-kid flex items-center justify-center transition-colors bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash"
                aria-label="Back to library"
              >
                <ArrowLeft className="w-7 h-7" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold truncate text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                    {book.title}
                  </h1>
                  <OriginalsBadge size="sm" />
                </div>
                {book.author && (
                  <p className="text-base truncate text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>by {book.author}</p>
                )}
              </div>
            </div>

            {/* Zoom Controls */}
            <div className="flex items-center gap-2">
              <button
                onClick={zoomOut}
                className="w-12 h-12 rounded-full flex items-center justify-center transition-colors bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash"
                aria-label="Make smaller"
              >
                <ZoomOut className="w-5 h-5" />
              </button>
              <span className="text-base font-bold min-w-[3rem] text-center text-kid-ink" style={{ fontFamily: 'var(--font-kid-body)' }}>
                {Math.round(scale * 100)}%
              </span>
              <button
                onClick={zoomIn}
                className="w-12 h-12 rounded-full flex items-center justify-center transition-colors bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash"
                aria-label="Make bigger"
              >
                <ZoomIn className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* PDF Viewer */}
      <main className="max-w-5xl mx-auto px-4 py-6">
        <div className="rounded-kid p-4 min-h-[600px] bg-kid-card border border-kid-line">
          {timeUp ? null : !playback.url && playback.status !== 'error' ? (
            // The pages are fetched only after the server grants this book.
            <div className="flex items-center justify-center h-[600px]" role="status" aria-label="Opening your book">
              <Loader2 className="w-8 h-8 text-kid-warm animate-spin" aria-hidden="true" />
            </div>
          ) : error || !playback.url ? (
            <div className="flex items-center justify-center h-[600px]">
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
              {/* PDF Document */}
              <div className="flex justify-center">
                <Document
                  file={playback.url}
                  onLoadSuccess={onDocumentLoadSuccess}
                  onLoadError={onDocumentLoadError}
                  loading={
                    <div className="flex items-center justify-center h-[600px]">
                      <Loader2 className="w-8 h-8 text-kid-warm animate-spin" />
                    </div>
                  }
                >
                  <Page
                    pageNumber={pageNumber}
                    scale={scale}
                    renderTextLayer={true}
                    renderAnnotationLayer={true}
                    className="border border-kid-line"
                  />
                </Document>
              </div>

              {/* Page Navigation */}
              {numPages > 0 && (
                <div className="mt-6 flex items-center justify-center gap-4">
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
                    <span className="text-lg font-bold text-kid-ink" style={{ fontFamily: 'var(--font-kid-body)' }}>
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
