# Tracking and telemetry inventory

<!-- Draft for counsel review. Engineering inventory of every analytics or
     telemetry tool in the product, what it receives, and where it runs.
     Keep in step with frontend/components/analytics/child-surface.ts. -->

Last reviewed: 2026-12-04 (COPPA telemetry wave).

**Rule:** no analytics or session-recording tool runs on a child surface. Error
monitoring (Sentry) still catches crashes there, without user data, IPs, query
strings, screen recordings or breadcrumbs that carry URLs or text.

## Child surfaces

Defined once in `frontend/components/analytics/child-surface.ts`
(`isChildSurface(path)`, unit-tested by `pnpm test:telemetry`). `[x]` is one
path segment; each entry covers the route and everything under it.

| Route | Who is on screen |
|---|---|
| `/my-circle/child/**` | The child (KidSpace: login, dashboard, calls, chat, arcade, library, movies, chores, rewards, wallet) |
| `/my-circle/contact/**` | Circle contacts calling or chatting with the child |
| `/my-circle/[contactId]/chat/**` | Circle contact ↔ child chat |
| `/kidcoms/**` | KidComs video sessions and theatre mode |
| `/family-files/[id]/kidcoms/**` | KidComs sessions started from a family file |
| `/family-files/[id]/my-circle/**` | Parent reviewing the child's circle conversations |
| `/family-files/[id]/circle-calls/**` | Circle call history and live calls |
| `/family-files/[id]/read/**` | "Read together" book sessions with the child |
| `/family-files/[id]/children/**`, `/cases/[id]/children/**` | Child profiles (and child ids in the URL) |
| `/messages/child/**` | Parent ↔ child messages |
| `/wallet/child/**` | Child wallet |
| `/supervision/**` | Supervised visits (a child is on the call) |

Backend equivalent (Sentry breadcrumb stripping only), in `backend/app/main.py`
`_CHILD_FACING_API_PREFIXES`: `/api/v1/` + `kidcoms`, `my-circle`, `circle`,
`circle-messages`, `circle-calls`, `circle-parent-messages`, `family-messaging`,
`kidspace`, `children`, `cubbie`, `chores`, `rewards`, `wallets`,
`supervision`, `recordings`.

## Tools

| Tool | Where it runs | What it receives | On child surfaces |
|---|---|---|---|
| **Google Analytics 4** (`G-Y3BC0JNN56`, gtag.js) | Browser, parent and marketing pages | Page views (URL path; query string removed except `utm_*`), page title, the marketing/activation events in `frontend/lib/analytics.ts`, device/browser data and a GA cookie. Google signals off, ad personalisation off, IP anonymised. | **Never loads.** A session that starts on a child surface never downloads gtag.js. On client-side navigation into one, the `ga-disable-G-Y3BC0JNN56` kill-switch is set before the URL changes, no page view is sent, and every `lib/analytics.ts` call is dropped. |
| **Sentry Session Replay** | Browser, parent and marketing pages | 10% of sessions and sessions with an error: a DOM recording with **all text masked, all inputs masked and all media (images, video, canvas) blocked**. | **Never records.** Not attached when the page loads on a child surface; stopped for the rest of the page's life on navigation into one. |
| **Sentry errors and performance** (browser, Next.js server, edge) | Everywhere | Stack traces, browser/OS, release, route. `sendDefaultPii: false`; `beforeSend` removes the user, sets `ip_address: null` (no IP inference), strips query strings and fragments from the request, breadcrumbs and spans, and drops cookies and every header except User-Agent. | Errors are still captured. Breadcrumbs carrying URLs or text (navigation, fetch/XHR, clicks, console) are removed. No performance traces are sampled. |
| **Sentry (backend, FastAPI)** | API server | Exceptions, traces (10%), profiles (5%). `send_default_pii=False`; `before_send` removes all user data, `REMOTE_ADDR`, IP headers (`X-Forwarded-For` etc.), auth/cookie/Referer headers, request bodies and query strings. AI integrations record model/latency/tokens only (`include_prompts=False`). | Errors still captured; events from child-facing API paths lose breadcrumbs with log text or URLs. |
| **Sentry Logs (backend)** | API server | Python log lines at **WARNING and above** only (`sentry_logs_level=WARNING` plus `before_send_log`). INFO/DEBUG stay on the server. | Same rule everywhere. |
| **Mux Data** (viewer analytics, `*.litix.io`) | Would run in the Mux player | Nothing: `disableTracking` and `disableCookies` are set on both players (child movies page, KidComs theatre). No viewer id or metadata is passed. | **Off.** Mux still streams the video (`stream.mux.com`, `image.mux.com`); the CSP allows Mux playback hosts only, not litix.io. |

### Not analytics, listed for completeness

Service providers that process data to deliver a feature, not to measure
users: Daily.co (video calls; collects call-quality stats), Mux (video
delivery), Supabase (database, auth, storage), Stripe.js (loaded only in
parent payment forms), Mapbox (parent schedule/exchange maps; not on child
surfaces). Their data handling belongs in the vendor list of the privacy
policy.

## Owner settings outside the code

- **GA4 admin → Data streams → Enhanced measurement:** turn off "Page changes
  based on browser history events". The app sends its own sanitised page
  views; leaving this on double-counts parent page views and sends unsanitised
  URLs (the kill-switch still blocks it on child surfaces).
- **GA4 admin → Data collection:** confirm Google signals is off and data
  retention is the minimum (2 months).
- **Sentry project settings → Security & Privacy:** enable "Prevent storing of
  IP addresses" and the default data scrubbers as a server-side backstop.
