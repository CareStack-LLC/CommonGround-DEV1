'use client';

import { useCallback, useState } from 'react';
import { Document, Page } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Users, Loader2 } from 'lucide-react';
import { useFitBox, useSwipePages } from './pdf-reader-kit';
import { clampPage, isPageNumber } from './theater-protocol';

interface TheaterPdfViewerProps {
  src: string;
  title?: string;
  /** The shared page (from either side). Applied once the book has loaded. */
  currentPage?: number;
  onPageChange?: (page: number) => void;
  /** Someone else is in the call, so the page is shared with them. */
  together?: boolean;
}

const MIN_SCALE = 1;
const MAX_SCALE = 2.5;

/**
 * Storybook in Theater. Key it by book id: page state is per book.
 *
 * Phones: the other person's video bubble sits top-right, so every control
 * (zoom, page turns) lives in the bottom bar, and a page fits the width so
 * nothing scrolls sideways. Swipe left/right to turn pages.
 */
export function TheaterPdfViewer({
  src,
  title,
  currentPage: syncedPage,
  onPageChange,
  together = false,
}: TheaterPdfViewerProps) {
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [renderedPage, setRenderedPage] = useState<number>(0);
  const [aspect, setAspect] = useState<number | null>(null);
  const [scale, setScale] = useState<number>(MIN_SCALE);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fitRef, box] = useFitBox<HTMLDivElement>();

  // Follow the shared page. It may arrive before the book loads (a late
  // joiner's snapshot), so it is applied again once the page count is known.
  const [applied, setApplied] = useState<{ page: number | undefined; numPages: number }>({
    page: undefined,
    numPages: 0,
  });
  if (applied.page !== syncedPage || applied.numPages !== numPages) {
    setApplied({ page: syncedPage, numPages });
    if (numPages > 0 && isPageNumber(syncedPage)) {
      setPageNumber(clampPage(syncedPage, numPages));
    }
  }

  function onDocumentLoadSuccess({ numPages: n }: { numPages: number }) {
    setNumPages(n);
    setIsLoading(false);
    setError(null);
  }

  function onDocumentLoadError(err: Error) {
    console.error('PDF load error:', err);
    setError("We couldn't open this storybook");
    setIsLoading(false);
  }

  const goToPage = useCallback(
    (page: number) => {
      if (numPages < 1) return;
      const next = clampPage(page, numPages);
      if (next === pageNumber) return;
      setPageNumber(next);
      onPageChange?.(next);
    },
    [numPages, pageNumber, onPageChange],
  );
  const previousPage = useCallback(() => goToPage(pageNumber - 1), [goToPage, pageNumber]);
  const nextPage = useCallback(() => goToPage(pageNumber + 1), [goToPage, pageNumber]);
  const swipe = useSwipePages(previousPage, nextPage, scale <= MIN_SCALE);

  // Phones fit the page to the width (scroll down for the rest); wider
  // screens fit the whole page in view. Zoom goes from there.
  const fitWidth =
    box.width > 0
      ? box.width >= 640 && aspect && box.height > 0
        ? Math.min(box.width, Math.floor(box.height * aspect))
        : box.width
      : 0;
  const pageWidth = fitWidth > 0 ? Math.floor(fitWidth * scale) : undefined;

  const turning = numPages > 0 && renderedPage !== pageNumber;

  const zoomControls = (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label="Zoom out"
        onClick={() => setScale((s) => Math.max(MIN_SCALE, s - 0.25))}
        disabled={scale <= MIN_SCALE}
        className="h-12 w-12 flex items-center justify-center rounded-xl text-gray-300 hover:text-white hover:bg-gray-700 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <ZoomOut className="h-5 w-5" />
      </button>
      <span className="hidden sm:inline text-gray-400 text-xs w-10 text-center tabular-nums">
        {Math.round(scale * 100)}%
      </span>
      <button
        type="button"
        aria-label="Zoom in"
        onClick={() => setScale((s) => Math.min(MAX_SCALE, s + 0.25))}
        disabled={scale >= MAX_SCALE}
        className="h-12 w-12 flex items-center justify-center rounded-xl text-gray-300 hover:text-white hover:bg-gray-700 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <ZoomIn className="h-5 w-5" />
      </button>
    </div>
  );

  return (
    <div className="h-full w-full flex flex-col bg-gray-900 rounded-xl overflow-hidden surface-dark">
      {/* Title and status. Right padding on phones keeps it clear of the
          other person's video bubble. */}
      <div className="flex items-center gap-3 pl-4 pr-28 md:pr-4 py-2 bg-gray-800/50 border-b border-gray-700 min-h-[44px]">
        {title && <h3 className="text-white font-medium text-sm truncate min-w-0">{title}</h3>}
        {together && numPages > 0 && (
          <div
            className="flex shrink-0 items-center gap-1.5 px-2.5 py-1 bg-green-500/20 text-green-400 rounded-full text-xs font-medium"
            role="status"
            aria-live="polite"
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{turning ? 'Turning…' : 'In sync'}</span>
          </div>
        )}
      </div>

      {/* PDF Content */}
      <div
        ref={fitRef}
        className="flex-1 min-h-0 overflow-auto p-2 md:p-4"
        onTouchStart={swipe.onTouchStart}
        onTouchEnd={swipe.onTouchEnd}
      >
        {isLoading && !error && (
          <div className="h-full flex flex-col items-center justify-center text-center">
            <Loader2 className="h-12 w-12 animate-spin text-cg-sage mx-auto mb-4" />
            <p className="text-gray-400">Loading storybook...</p>
          </div>
        )}

        {error && (
          <div role="alert" className="h-full flex flex-col items-center justify-center text-center">
            <p className="text-red-400 mb-2">{error}</p>
            <p className="text-gray-500 text-sm">Please try another storybook</p>
          </div>
        )}

        <Document
          file={src}
          onLoadSuccess={onDocumentLoadSuccess}
          onLoadError={onDocumentLoadError}
          loading={null}
          className="flex min-h-full w-max min-w-full items-center justify-center"
        >
          {pageWidth !== undefined && numPages > 0 && (
            <Page
              pageNumber={pageNumber}
              width={pageWidth}
              renderTextLayer={false}
              renderAnnotationLayer={false}
              className="rounded-lg overflow-hidden"
              onLoadSuccess={(page) => {
                if (page.originalWidth > 0 && page.originalHeight > 0) {
                  setAspect(page.originalWidth / page.originalHeight);
                }
              }}
              onRenderSuccess={() => setRenderedPage(pageNumber)}
              loading={
                <div className="flex items-center justify-center p-8">
                  <Loader2 className="h-8 w-8 animate-spin text-cg-sage" />
                </div>
              }
            />
          )}
        </Document>
      </div>

      {/* Bottom bar: progress, page turns and zoom (kept clear of the video bubbles) */}
      {numPages > 0 && (
        <div className="bg-gray-800/90 border-t border-gray-700 px-3 pt-2 pb-2">
          <button
            type="button"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              goToPage(Math.ceil(ratio * numPages));
            }}
            className="group relative block h-3 w-full rounded-full bg-gray-700 overflow-hidden cursor-pointer"
            aria-label={`Story progress, page ${pageNumber} of ${numPages}`}
          >
            <div
              className="h-full bg-[var(--portal-primary,#1C735B)] transition-all duration-300 ease-out"
              style={{ width: `${(pageNumber / numPages) * 100}%` }}
            />
          </button>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="hidden sm:block w-[136px]" aria-hidden="true" />
            <div className="flex items-center gap-2 sm:gap-4">
              <button
                type="button"
                aria-label="Previous page"
                onClick={previousPage}
                disabled={pageNumber <= 1}
                className="h-12 w-12 sm:h-14 sm:w-14 flex items-center justify-center bg-gray-700 hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl transition-colors"
              >
                <ChevronLeft className="h-7 w-7" />
              </button>
              <span className="text-white font-medium text-sm sm:text-base tabular-nums whitespace-nowrap">
                {pageNumber} <span className="text-gray-400">of</span> {numPages}
              </span>
              <button
                type="button"
                aria-label="Next page"
                onClick={nextPage}
                disabled={pageNumber >= numPages}
                className="h-12 w-12 sm:h-14 sm:w-14 flex items-center justify-center bg-gray-700 hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl transition-colors"
              >
                <ChevronRight className="h-7 w-7" />
              </button>
            </div>
            {zoomControls}
          </div>
        </div>
      )}
    </div>
  );
}
