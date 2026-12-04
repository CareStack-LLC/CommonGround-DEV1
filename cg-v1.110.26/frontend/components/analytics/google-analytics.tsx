'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { initGa, installGaNavigationGuards, trackPageView } from './ga';

/**
 * Loads Google Analytics on parent and marketing pages only. On a child
 * surface it neither loads gtag.js nor sends anything (see ./ga.ts).
 * Renders nothing.
 */
export function GoogleAnalytics() {
  const pathname = usePathname();

  useEffect(() => {
    installGaNavigationGuards();
  }, []);

  useEffect(() => {
    // initGa and trackPageView both re-check the current path and stop on a
    // child surface, so a navigation into KidSpace sends nothing.
    initGa();
    trackPageView();
  }, [pathname]);

  return null;
}
