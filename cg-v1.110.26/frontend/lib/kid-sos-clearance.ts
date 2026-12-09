'use client';

/**
 * Keeps KidSpace's floating "I need help" button clear of whatever sits at the
 * bottom of the screen (the tab bar, a message box). Bottom bars register
 * themselves with `ref={bottomBarRef}`; the help button reads `useSosLift` and
 * floats just above the highest one, so it never covers "Send".
 */
import { useEffect, useState } from 'react';

const bars = new Set<HTMLElement>();
const listeners = new Set<() => void>();
let observer: ResizeObserver | null = null;

function notify() {
  listeners.forEach((fn) => fn());
}

function getObserver(): ResizeObserver | null {
  if (typeof ResizeObserver === 'undefined') return null;
  if (!observer) observer = new ResizeObserver(notify);
  return observer;
}

/** How far above the bottom edge the help button must sit, in px. */
export function measureLift(): number {
  if (typeof window === 'undefined') return 0;
  const vh = window.innerHeight;
  let lift = 0;
  bars.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.height === 0) return;
    // Only bars in the bottom part of the screen push the button up.
    if (r.bottom >= vh - 200 && r.top < vh) lift = Math.max(lift, vh - r.top);
  });
  return Math.ceil(lift);
}

/**
 * Callback ref that registers an element as a bottom bar while it is in the
 * page. A callback ref (not an effect) so bars that appear later, such as a
 * message box shown after loading, are still counted.
 */
export function bottomBarRef(el: HTMLElement | null): void | (() => void) {
  if (!el) return;
  bars.add(el);
  getObserver()?.observe(el);
  notify();
  return () => {
    bars.delete(el);
    getObserver()?.unobserve(el);
    notify();
  };
}

/** Live lift for the help button. */
export function useSosLift(): number {
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const update = () => setLift(measureLift());
    listeners.add(update);
    window.addEventListener('resize', update);
    // The on-screen keyboard moves bars without resizing them.
    window.visualViewport?.addEventListener('resize', update);
    update();
    return () => {
      listeners.delete(update);
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);
  return lift;
}
