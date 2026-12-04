/**
 * Google Analytics 4 (gtag.js) runtime, gated so it never runs for children.
 *
 * - gtag.js is only downloaded when the current page is not a child surface
 *   (see ./child-surface.ts). A session that starts on a child surface never
 *   loads it at all.
 * - On every navigation the `ga-disable-<id>` window flag is set from the
 *   destination path *before* the URL changes (instrumentation-client.ts calls
 *   applyGaGate from onRouterTransitionStart, and a capture-phase popstate
 *   listener covers back/forward). gtag.js checks that flag before every hit,
 *   so nothing is sent while a child surface is on screen, including GA4
 *   enhanced-measurement history events.
 * - Google signals and ad personalisation are off, IPs are anonymised, and
 *   page views are sent by us with the query string stripped (utm_* kept for
 *   campaign attribution) so ids in query strings never reach Google.
 *
 * Owner setting (GA4 admin, not code): turn off Enhanced measurement →
 * "Page changes based on browser history events", or GA4 also logs its own
 * history page views (unsanitised URL) on parent pages, double-counting ours.
 */

import { isChildSurface } from './child-surface';

export const GA_MEASUREMENT_ID = 'G-Y3BC0JNN56';
const DISABLE_FLAG = `ga-disable-${GA_MEASUREMENT_ID}`;

type Gtag = (...args: unknown[]) => void;
type GaWindow = Window & {
  dataLayer?: unknown[];
  gtag?: Gtag;
  [DISABLE_FLAG: string]: unknown;
};

let initialised = false;
let scriptRequested = false;

function gaWindow(): GaWindow | null {
  return typeof window === 'undefined' ? null : (window as unknown as GaWindow);
}

function currentPath(): string | null {
  const w = gaWindow();
  return w ? w.location.pathname : null;
}

/** True when analytics may run for `path` (defaults to the current page). */
export function gaAllowed(path: string | null | undefined = currentPath()): boolean {
  return !isChildSurface(path);
}

/**
 * Set the gtag kill-switch for `pathOrUrl`. Call this *before* the URL
 * changes. Returns whether analytics is allowed there.
 */
export function applyGaGate(pathOrUrl: string | null | undefined): boolean {
  const w = gaWindow();
  const allowed = gaAllowed(pathOrUrl);
  if (w) w[DISABLE_FLAG] = !allowed;
  return allowed;
}

/** Strip every query parameter except utm_* (campaign attribution) and drop the hash. */
export function sanitisePageLocation(href: string): string {
  try {
    const url = new URL(href);
    const kept = new URLSearchParams();
    url.searchParams.forEach((value, key) => {
      if (/^utm_[a-z_]+$/i.test(key)) kept.append(key, value);
    });
    const query = kept.toString();
    return `${url.origin}${url.pathname}${query ? `?${query}` : ''}`;
  } catch {
    return '';
  }
}

function loadScriptWhenIdle(w: GaWindow) {
  if (scriptRequested) return;
  scriptRequested = true;
  // gtag.js costs ~650 ms of main thread on mobile: fetch it once the page is
  // idle. Calls made before it arrives queue in dataLayer and flush on load.
  const load = () => {
    if (!gaAllowed()) {
      // The user reached a child surface before the page went idle.
      scriptRequested = false;
      return;
    }
    const s = w.document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
    w.document.head.appendChild(s);
  };
  const schedule = () => {
    if (typeof w.requestIdleCallback === 'function') {
      w.requestIdleCallback(load, { timeout: 5000 });
    } else {
      w.setTimeout(load, 2500);
    }
  };
  if (w.document.readyState === 'complete') schedule();
  else w.addEventListener('load', schedule, { once: true });
}

/** Initialise gtag (once) and request gtag.js. No-op on child surfaces. */
export function initGa(): void {
  const w = gaWindow();
  if (!w || !applyGaGate(w.location.pathname)) return;
  if (!initialised) {
    initialised = true;
    w.dataLayer = w.dataLayer || [];
    // gtag.js reads `arguments` objects from dataLayer, so this must push
    // `arguments`, not an array.
    w.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer!.push(arguments);
    };
    w.gtag('js', new Date());
    w.gtag('config', GA_MEASUREMENT_ID, {
      send_page_view: false, // sent by trackPageView with a sanitised URL
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      anonymize_ip: true,
    });
  }
  loadScriptWhenIdle(w);
}

/** Send a page view for the current page, unless it is a child surface. */
export function trackPageView(): void {
  const w = gaWindow();
  if (!w || !w.gtag || !applyGaGate(w.location.pathname)) return;
  const pageLocation = sanitisePageLocation(w.location.href);
  if (!pageLocation) return;
  w.gtag('event', 'page_view', {
    page_location: pageLocation,
    page_path: w.location.pathname,
    page_title: w.document.title,
  });
}

let guardsInstalled = false;

/**
 * Keep the kill-switch in step with back/forward navigation. Capture phase on
 * window runs before gtag.js's own (bubble-phase) history listener.
 */
export function installGaNavigationGuards(): void {
  const w = gaWindow();
  if (!w || guardsInstalled) return;
  guardsInstalled = true;
  applyGaGate(w.location.pathname);
  w.addEventListener('popstate', () => applyGaGate(w.location.pathname), { capture: true });
}
