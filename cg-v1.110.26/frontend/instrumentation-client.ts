// Sentry client-side initialization for @sentry/nextjs v10+
// This file replaces the legacy sentry.client.config.ts convention.
// Next.js automatically loads this file in the browser runtime.
//
// Children's privacy (see docs/legal/TRACKING_INVENTORY.md):
//   - Session Replay never records a child surface
//     (components/analytics/child-surface.ts). It is only attached on a
//     parent/marketing page, and stopped for the rest of the page's life the
//     moment the app navigates to a child surface.
//   - Replay masks all text and inputs and blocks all media everywhere.
//   - Every event and transaction is scrubbed of user data, IP and query
//     strings; events from child surfaces also lose URL/text breadcrumbs
//     (components/analytics/sentry-scrub.ts).
//   - No performance traces are sampled on child surfaces.
//   - Google Analytics' kill-switch is flipped here, before the URL changes,
//     so gtag.js never sends a hit from a child surface.

import * as Sentry from "@sentry/nextjs";
import { isChildSurface } from "@/components/analytics/child-surface";
import { scrubSentryEvent } from "@/components/analytics/sentry-scrub";
import { applyGaGate } from "@/components/analytics/ga";

const isProduction = process.env.NODE_ENV === "production";
const TRACES_SAMPLE_RATE = isProduction ? 0.2 : 1.0;

function currentPath(): string | null {
  return typeof window === "undefined" ? null : window.location.pathname;
}

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_ENVIRONMENT || "development",
  release: `commonground-frontend@${process.env.NEXT_PUBLIC_APP_VERSION || "1.0.0"}`,

  // Never attach IPs, cookies or user details automatically.
  sendDefaultPii: false,

  // Performance: sample 20% in prod, 100% in dev — but never on a child surface.
  tracesSampler: ({ name }) =>
    isChildSurface(name) || isChildSurface(currentPath()) ? 0 : TRACES_SAMPLE_RATE,

  // Propagate the trace to our API (a different subdomain, so it must be listed
  // explicitly — Sentry only propagates same-origin by default). This links the
  // browser transaction to the backend spans for end-to-end distributed traces.
  // The backend CORS allows the sentry-trace/baggage headers (see main.py).
  tracePropagationTargets: [
    /^\//,                                   // same-origin relative
    "localhost:8000",
    /https:\/\/api\.find-commonground\.com/,
    /https:\/\/.*\.onrender\.com/,
  ],

  // Session replay: capture 10% of sessions, 100% of error sessions — only
  // once the replay integration is attached, which never happens on a child
  // surface (see attachReplay below).
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,

  // Only the lightweight page-load tracing loads eagerly. Session Replay is
  // the heaviest client integration (it continuously records the DOM) — it
  // was adding ~seconds of main-thread blocking (TBT) that also delayed LCP
  // on the marketing pages. It's added after the browser goes idle instead
  // (see below): error capture and tracing work immediately; replay attaches
  // a moment later with no UX loss. The Feedback widget was removed entirely.
  integrations: [
    Sentry.browserTracingIntegration(),
  ],

  beforeSend(event) {
    // Don't send ResizeObserver loop errors (browser noise)
    if (event.exception?.values?.[0]?.value?.includes("ResizeObserver")) {
      return null;
    }
    return scrubSentryEvent(event, { pagePath: currentPath() });
  },

  beforeSendTransaction(event) {
    return scrubSentryEvent(event, { pagePath: currentPath() });
  },

  // Ignore common non-actionable errors
  ignoreErrors: [
    "ResizeObserver loop",
    "ResizeObserver loop completed with undelivered notifications",
    "Non-Error promise rejection captured",
    "AbortError",
    "Network request failed",
    "Load failed",
    "Failed to fetch",
    // Chrome extension errors
    /^chrome-extension:\/\//,
  ],

  // Enable in all environments — error tracking only sends when DSN is configured.
  enabled: true,
});

/* ── Session Replay, gated on child surfaces ─────────────────────────
 * Once a child surface has been on screen, replay stays off until the next
 * full page load: stopping is synchronous, restarting mid-session would
 * bypass sampling, and a device that shows KidSpace is likely the child's.
 * ------------------------------------------------------------------- */
let replayBlocked = false;
let replayAttached = false;

function blockReplay() {
  replayBlocked = true;
  try {
    const replay = Sentry.getReplay();
    if (replay) void replay.stop();
  } catch {
    /* non-fatal: nothing is recording */
  }
}

function attachReplay() {
  if (replayAttached || replayBlocked) return;
  if (isChildSurface(currentPath())) {
    blockReplay();
    return;
  }
  try {
    Sentry.addIntegration(
      Sentry.replayIntegration({
        maskAllText: true,
        maskAllInputs: true,
        blockAllMedia: true,
      })
    );
    replayAttached = true;
  } catch {
    /* non-fatal: monitoring enrichment only */
  }
}

if (typeof window !== "undefined") {
  // Analytics kill-switch for the first page (before gtag.js can exist).
  applyGaGate(window.location.pathname);

  if (isChildSurface(window.location.pathname)) {
    replayBlocked = true;
  } else {
    // Defer the heavy Session Replay integration until the browser is idle,
    // so it doesn't block hydration / delay LCP on first paint.
    const schedule = (cb: () => void) => {
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(cb, { timeout: 5000 });
      } else {
        window.setTimeout(cb, 2500);
      }
    };
    if (document.readyState === "complete") {
      schedule(attachReplay);
    } else {
      window.addEventListener("load", () => schedule(attachReplay), { once: true });
    }
  }

  // Back/forward: capture phase on window runs before other popstate listeners.
  window.addEventListener(
    "popstate",
    () => {
      applyGaGate(window.location.pathname);
      if (isChildSurface(window.location.pathname)) blockReplay();
    },
    { capture: true }
  );
}

// Called by Next.js before every client-side navigation, before the URL
// changes: flip trackers off ahead of a child surface, then let Sentry
// instrument the navigation as before.
export function onRouterTransitionStart(
  href: string,
  navigationType: "push" | "replace" | "traverse"
) {
  const path = (() => {
    try {
      return new URL(href, window.location.href).pathname;
    } catch {
      return href;
    }
  })();
  applyGaGate(path);
  if (isChildSurface(path)) blockReplay();
  Sentry.captureRouterTransitionStart(href, navigationType);
}
