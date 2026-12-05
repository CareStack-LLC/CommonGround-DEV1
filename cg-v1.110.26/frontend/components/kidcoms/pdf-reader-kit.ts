'use client';

/**
 * Shared bits for the storybook readers (Theater and the solo readers):
 * the local pdf.js worker, fit-to-width sizing and swipe page turns.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { pdfjs } from 'react-pdf';

// The worker ships with the app (no third-party CDN at read time).
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

/**
 * Inner size (px, padding excluded) of the element the ref is attached to,
 * kept current with a ResizeObserver. Give the width to react-pdf's `width`
 * so a page fits the screen (no sideways scrolling on a 375px phone).
 * 0 until measured.
 */
export function useFitBox<T extends HTMLElement>(): [
  (el: T | null) => void,
  { width: number; height: number },
] {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const observerRef = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const width = Math.max(0, Math.floor(el.clientWidth - padX));
      const height = Math.max(0, Math.floor(el.clientHeight - padY));
      setBox((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      observerRef.current = observer;
    }
  }, []);
  useEffect(() => () => observerRef.current?.disconnect(), []);
  return [ref, box];
}

/** Horizontal swipe distance (px) that turns a page. */
const SWIPE_PX = 50;

/**
 * Touch handlers that turn the page on a left/right swipe. A mostly vertical
 * drag is ignored, and so is everything while `enabled` is false (a zoomed-in
 * page scrolls sideways instead).
 */
export function useSwipePages(onPrev: () => void, onNext: () => void, enabled = true) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    start.current =
      e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, []);
  const onTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      const s = start.current;
      start.current = null;
      const t = e.changedTouches[0];
      if (!enabled || !s || !t) return;
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (dx < 0) onNext();
      else onPrev();
    },
    [onPrev, onNext, enabled],
  );
  return { onTouchStart, onTouchEnd };
}
