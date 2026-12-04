/**
 * Child surfaces: every route where a child uses the app, or where a child's
 * live communication, profile or activity is on screen.
 *
 * No third-party analytics (Google Analytics) and no Sentry Session Replay run
 * on these routes, and Sentry events raised on them lose their breadcrumbs.
 * docs/legal/TRACKING_INVENTORY.md lists the same routes; keep the two in step.
 *
 * Dependency-free on purpose: it is imported by instrumentation-client.ts
 * (runs before React) and unit-tested with `node --test` (pnpm test:telemetry).
 */

/** `[x]` is one dynamic path segment; a trailing `/**` covers the route and everything under it. */
export const CHILD_SURFACE_ROUTES: readonly string[] = [
  // KidSpace: the child's own app (login, dashboard, calls, chat, arcade, library, movies…)
  '/my-circle/child/**',
  // Circle contacts (grandparents etc.): calls and chat with the child, contact portal
  '/my-circle/contact/**',
  '/my-circle/[contactId]/chat/**',
  // KidComs video sessions and theatre mode
  '/kidcoms/**',
  '/family-files/[id]/kidcoms/**',
  // Parent views that show a child's conversations, calls, reading or profile
  '/family-files/[id]/my-circle/**',
  '/family-files/[id]/circle-calls/**',
  '/family-files/[id]/read/**',
  '/family-files/[id]/children/**',
  '/cases/[id]/children/**',
  '/messages/child/**',
  '/wallet/child/**',
  // Supervised visits (a child is on the call)
  '/supervision/**',
];

const CHILD_SURFACE_PATTERNS: readonly RegExp[] = CHILD_SURFACE_ROUTES.map((route) => {
  const body = route
    .replace(/\/\*\*$/, '')
    .split('/')
    .map((seg) => (/^\[.+\]$/.test(seg) ? '[^/]+' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('/');
  return new RegExp(`^${body}(?:/.*)?$`, 'i');
});

/** Normalise a path or URL to a decoded pathname with no query, hash or trailing slash. */
function toPathname(pathOrUrl: string): string {
  let path = pathOrUrl.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) {
    try {
      path = new URL(path, 'https://placeholder.invalid').pathname;
    } catch {
      /* fall through with the raw string */
    }
  }
  path = path.split(/[?#]/)[0] || '/';
  try {
    path = decodeURIComponent(path);
  } catch {
    /* malformed escape: match on the raw path */
  }
  path = path.replace(/\/{2,}/g, '/');
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path;
}

/**
 * True when `pathOrUrl` is a child surface. Accepts a pathname, a path with a
 * query/hash, or an absolute URL. Fails closed: a missing or non-string value
 * counts as a child surface, so trackers stay off until the path is known.
 */
export function isChildSurface(pathOrUrl: string | null | undefined): boolean {
  if (typeof pathOrUrl !== 'string') return true;
  const path = toPathname(pathOrUrl);
  return CHILD_SURFACE_PATTERNS.some((re) => re.test(path));
}
