/**
 * Privacy scrubbing shared by every Sentry runtime (browser, Node, edge).
 *
 * Every event and transaction leaves with:
 *   - no user data, and `user.ip_address: null` so Sentry does not infer the
 *     IP from the connection;
 *   - no query strings or URL fragments (request, breadcrumbs, spans);
 *   - no cookies and no request headers except User-Agent.
 * Events raised on a child surface (./child-surface.ts) also lose every
 * breadcrumb that carries a URL or text (navigation, fetch/xhr, clicks,
 * console messages).
 *
 * Typed loosely on purpose so it stays dependency-free and unit-testable with
 * `node --test`; the Sentry event shape is stable for these fields.
 */

import { isChildSurface } from './child-surface';

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyEvent = Record<string, any>;

/** Drop the query string and fragment from a URL or path. Non-strings pass through. */
export function stripQuery<T>(value: T): T {
  if (typeof value !== 'string') return value;
  const cut = value.search(/[?#]/);
  return (cut === -1 ? value : value.slice(0, cut)) as T;
}

/** Strip query strings from any URL inside a free-text span description ("GET https://…?a=b"). */
function stripQueriesInText(text: unknown): unknown {
  if (typeof text !== 'string') return text;
  return text.replace(/(https?:\/\/[^\s?#]+|\/[^\s?#]*)[?#][^\s]*/g, '$1');
}

const URL_KEYS = ['url', 'from', 'to', 'http.url', 'url.full'];
const QUERY_KEYS = ['http.query', 'http.fragment', 'url.query', 'url.fragment'];

function scrubUrlData(data: any): any {
  if (!data || typeof data !== 'object') return data;
  const out: Record<string, any> = { ...data };
  for (const k of URL_KEYS) if (k in out) out[k] = stripQuery(out[k]);
  for (const k of QUERY_KEYS) delete out[k];
  return out;
}

function breadcrumbHasUrlOrText(b: any): boolean {
  if (!b || typeof b !== 'object') return false;
  if (typeof b.message === 'string' && b.message.length > 0) return true;
  const d = b.data;
  if (d && typeof d === 'object') {
    if (URL_KEYS.some((k) => k in d)) return true;
    if ('arguments' in d || 'target' in d) return true; // console args, ui targets
  }
  const cat = typeof b.category === 'string' ? b.category : '';
  return cat === 'navigation' || cat === 'fetch' || cat === 'xhr' || cat.startsWith('ui.') || cat === 'console';
}

export interface ScrubOptions {
  /** Path of the page the event came from (browser: window.location.pathname). */
  pagePath?: string | null;
}

/** True when the event came from a child surface (page path or request URL). */
export function eventIsFromChildSurface(event: AnyEvent, opts: ScrubOptions = {}): boolean {
  if (typeof opts.pagePath === 'string' && isChildSurface(opts.pagePath)) return true;
  const url = event?.request?.url;
  if (typeof url === 'string' && url && isChildSurface(url)) return true;
  return false;
}

/** Scrub an event or transaction in place and return it. */
export function scrubSentryEvent<E extends AnyEvent>(event: E, opts: ScrubOptions = {}): E {
  if (!event || typeof event !== 'object') return event;
  const fromChild = eventIsFromChildSurface(event, opts);
  const e = event as AnyEvent;

  // User: nothing about the person; null IP stops server-side inference.
  e.user = { ip_address: null };

  if (e.request && typeof e.request === 'object') {
    const req = { ...e.request };
    req.url = stripQuery(req.url);
    delete req.query_string;
    delete req.cookies;
    delete req.data;
    if (req.headers && typeof req.headers === 'object') {
      const ua = req.headers['User-Agent'] ?? req.headers['user-agent'];
      req.headers = ua ? { 'User-Agent': ua } : {};
    }
    if (req.env && typeof req.env === 'object') {
      const env = { ...req.env };
      delete env.REMOTE_ADDR;
      req.env = env;
    }
    e.request = req;
  }

  if (Array.isArray(e.breadcrumbs)) {
    e.breadcrumbs = e.breadcrumbs
      .filter((b: any) => !(fromChild && breadcrumbHasUrlOrText(b)))
      .map((b: any) => (b && b.data ? { ...b, data: scrubUrlData(b.data) } : b));
  }

  if (Array.isArray(e.spans)) {
    e.spans = e.spans.map((s: any) =>
      s && typeof s === 'object'
        ? { ...s, description: stripQueriesInText(s.description), data: scrubUrlData(s.data) }
        : s,
    );
  }
  const trace = e.contexts?.trace;
  if (trace && typeof trace === 'object' && trace.data) {
    e.contexts = { ...e.contexts, trace: { ...trace, data: scrubUrlData(trace.data) } };
  }

  if (fromChild) {
    e.tags = { ...(e.tags || {}), child_surface: 'true' };
  }
  return event;
}
