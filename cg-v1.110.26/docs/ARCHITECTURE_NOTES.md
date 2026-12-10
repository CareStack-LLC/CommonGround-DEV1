# Architecture & Security Notes

The "read this before you change auth, errors, rate limiting, or deploys" doc.
Captures the non-obvious parts of the system and the invariants that keep it
secure. Each section points at the code that owns the behaviour.

> Deploy targets are **`api.find-commonground.com`** (backend → Render, us-east)
> and **`www.find-commonground.com`** (frontend → Vercel). Both auto-deploy on
> push to `main`. The old `commonground-api-a0fr.onrender.com` host is retired
> (returns 503) — do not point anything at it.

---

## Authentication & sessions

Tokens are our own HS256 JWTs (minted after Supabase auth). Two rules keep them
out of XSS reach:

- **Access token → in memory only.** Held in a module variable in
  `frontend/lib/api.ts` (`getAccessToken()` / `setAuthTokens()`). Never in
  `localStorage` (which any XSS can read and which survives reloads).
- **Refresh token → HttpOnly cookie** `cg_refresh`, set by the backend
  (`backend/app/core/auth_cookies.py`). JS can never read it.

Flow:
1. `login` / `register` / `oauth-sync` return the access token in the body
   (→ memory) and set the `cg_refresh` cookie.
2. On a full reload the in-memory token is gone, so `AuthProvider`
   (`frontend/lib/auth-context.tsx`) **bootstraps**: if a cached `user` exists it
   calls `/auth/refresh` (which reads the cookie) to mint a fresh access token
   before hitting authenticated endpoints. The 401 interceptor in `api.ts` also
   refreshes on demand.
3. `logout` clears the in-memory token, the cached user, and the cookie.

Cookie attributes (`auth_cookies.py`): `HttpOnly; Secure; SameSite=Lax;
Path=/api/v1/auth`, host-only. **Why Lax works cross-subdomain:** `www` and `api`
are the *same registrable site* (`find-commonground.com`), so a Lax cookie is
sent on the frontend's fetches to the API — which also keeps CSRF tight (no
`SameSite=None`). The API itself is Bearer-header auth, so it stays CSRF-immune;
only `/auth/refresh` consumes the cookie and its response isn't cross-origin
readable. `COOKIE_DOMAIN` exists in config if a true cross-*site* setup is ever
needed.

Backend auth: `get_current_user` (`backend/app/core/security.py`) validates the
Bearer JWT (PyJWT, HS256, verifies `exp`/`type`). JWTs are signed with PyJWT, not
python-jose (dropped to remove the no-fix `ecdsa` Minerva CVE).

**Refresh token is never in a response body** (login/register/oauth-sync/refresh
return only the access token). `/auth/refresh` still *accepts* a body
`refresh_token` as input, for test harnesses.

**Signing out everywhere works without Redis.** Every token carries `iat`.
`users.sessions_revoked_at` is a naive-UTC boundary: any token issued before it
is rejected by `get_current_user`, `/auth/refresh`, the parent/child messaging
requester and the parent websocket (`token_issued_before_revocation`). It is set
by `POST /auth/logout-all` and by a successful password reset (which only takes a
Supabase *recovery* token). Redis revocation still runs on top, but no longer
decides alone. **Any new code that decodes a JWT itself must call
`get_current_user` or `token_issued_before_revocation` and check `type`.**

There are no hardcoded admins: grant one with `backend/scripts/grant_admin.py`.
The court portal's demo access code is gone; `/court/login` returns 501 until real
court-professional sign-in is built.


**Kids and Circle contacts** have one short-lived (1h) session token each and
no refresh token. It is never given to JS: child PIN login / refresh and Circle
login / accept-invite set an HttpOnly cookie (`cg_child` / `cg_circle`;
`Path=/api/v1` because their routes span /my-circle, /kidcoms, /kidspace,
/circle-calls, /circle-messages, /chores...; host-only; `SameSite=Lax`; Secure
in prod; helpers in `auth_cookies.py`). The child/circle/participant getters
in `security.py` read the cookie (an explicit `Authorization: Bearer` still
wins, for parents on shared routes and for tests). Sign-out:
`POST /my-circle/child-users/logout` / `circle-users/logout` (clears the cookie,
blacklists the token). The frontend sends `credentials: 'include'` and keeps
only a non-secret expiry marker (`child_session_expires_at` /
`circle_session_expires_at`, `lib/participant-session.ts`) for "signed in?"
checks and the session keeper. Because these routes are cookie-authenticated,
they rely on SameSite=Lax + the CORS allow-list against CSRF.

**Superadmin impersonation** (`superadmin/users` + `components/impersonation-banner.tsx`)
swaps the in-memory token; only the admin's *original* token + a session id sit
in `localStorage` while an impersonation is active.

---

## Error handling — every error is traceable

Unified envelope so no error is a mystery (`backend/app/core/error_responses.py`
+ the handlers in `main.py`): every error response carries
`error.reference` — the **same id** on the `X-Request-ID` header, the Sentry
event tag, and the canonical request log line. So a user-facing failure is always
joinable to full server-side detail.

- Uncaught 500s hide internals in prod but always return a quotable `reference`.
- `RequestValidationError` → clean per-field list + readable summary.
- `HTTPException` → author message preserved. A dict `detail` keeps its machine code: `{"code": "time_up", "message": "..."}` becomes `{detail: <message>, code: "time_up", error: {...}}` (other keys pass through; `split_http_detail` in `core/error_responses.py`). Frontend reads it with `errorCodeFromBody` (`lib/error-code.ts`).
- All set CORS headers themselves (uncaught exceptions bypass the CORS middleware).

Frontend: `APIError.reference/.errorType/.fields` (`lib/api.ts`); the 5xx toast
shows the reference (`lib/api-error-notify.ts`).

---

## Rate limiting (`backend/app/core/rate_limit.py`)

- Defaults to the **in-memory** limiter (`RATE_LIMIT_USE_REDIS=false`). On a
  single instance it's equivalent to the Redis limiter but burns **zero** Redis
  commands (the Redis path is ~4 commands/request — the main driver that
  exhausted the Upstash quota). Flip the flag on ONLY when running multiple
  instances.
- Fail policy on a Redis error: **fail CLOSED** for `auth`/`payment` categories
  (brute-force protection beats availability there), fail open for general
  traffic.

---

## Redis (Upstash free tier) — degrades, never crashes

`backend/app/core/redis_client.py`. Everything that uses Redis **fails open**:
if Redis is down, `get_redis()` returns `None` and callers must handle it
(JWT-blacklist check, rate limiter, distributed locks, AI-usage tracking,
websocket pub/sub all degrade gracefully — no outage).

Gotchas:
- `get_redis()` **latches** `_initialized=True` on first failure and won't retry
  until process restart. But `/health` does a fresh live ping, so health reflects
  real-time status.
- Upstash free tier has a **500K-command cap**. When exhausted it rejects *every*
  command (incl. PING) → `/health` shows `degraded` and the security fail-opens
  (token revocation, child-PIN lockout) silently disable. `/health` alerts this
  to Sentry (throttled) and caches its result 15s so monitor polls don't burn the
  quota.

---

## Multi-tenant authorization — the invariant

Users may only see data for family files they are a parent of. Endpoints that
take a `family_file_id` MUST verify membership (`current_user.id in
(parent_a_id, parent_b_id)`), never trust an optional client-supplied id.

- Reference helper: `analytics.py::_authorized_family_file_ids()` — scopes to the
  caller's families, 403 on a non-owned id. Use it for any new analytics endpoint.
  (This closed a CRITICAL IDOR where `/analytics/aria-interventions` returned
  every family's raw flagged-message content.)
- Debug/test routes must be gated: `@router.get(..., dependencies=[Depends(block_in_production)])`
  (`security.block_in_production`) — returns 404 in prod.
- Webhooks fail CLOSED on missing/invalid signature in prod (Stripe, Resend,
  Daily, Mux).

---

## Design tokens & dark mode (`frontend/app/globals.css`)

Colors go through semantic tokens (Tailwind v4 `@theme` → `--color-*` → `:root`
light / `.dark` dark). **Never hardcode a brand hex** — use the token class
(`text-cg-sage`, `bg-cg-error`, `text-foreground`, …) or `var(--token)` in inline
styles, so the color flips correctly in dark mode. ~91% of hex is tokenized; the
remainder are legit one-offs (chart/data-viz palettes). Public marketing/auth/
`/brand` pages are intentionally **light-locked**; dark mode is the authenticated
app only.

---

## Schedule engine (schedule_v2 / custody_tracker_v2) — default ON

Both per-family flags default ON since the closed beta (`feature_flags.DEFAULTS`);
an admin can turn them off per family. The plan is ScheduleRules (stored on the
active agreement, or on `FamilyFile.smart_config` for a family whose rotation was
derived from its own recurring handoffs) → `schedule_engine.sync.materialize`
(custody intervals + dated handoffs, 12 weeks, rolled nightly) → the tracker
(`schedule_engine.tracker`, overnight at 11 PM local).

- **Changes take effect from now.** materialize never creates a handoff in the
  past and keeps intervals that already match (no nightly rewrite).
- **v1 families are backfilled once** (`schedule_engine/backfill.py`): lazily on
  the first calendar / v2 page, from the nightly roller, or
  `scripts/backfill_schedule_v2.py` (dry run by default). Legacy series end,
  their future instances are cancelled; past handoffs stay as evidence. Outcome
  is recorded in `smart_config["schedule_v2_backfill"]`.
- Engine-made schedules keep rolling if the flag is later turned off (their
  legacy series are gone); the flag decides how the NEXT agreement activates.
- Reliability harness: `backend/scripts/e2e/schedule_simulation.py` (13 months,
  in-process, simulated clock, independent oracle `schedule_oracle.py`).

---

## Court documents and the AI — redaction is not optional

Custody orders and court forms are de-identified **before** Claude sees them
(`backend/app/services/doc_redaction/`, full description in
`docs/DOC_REDACTION.md`). Names, birth dates, addresses, phones, emails, case
numbers and similar are replaced by stable labels (`[PETITIONER]`,
`[CHILD_1]`, `[DOB_CHILD_1]`, `[ADDRESS_1]` ...) in the text and blacked out
in the page images; the model answers with labels; `RedactionResult.rehydrate`
puts the values back in memory. The label map is never stored or logged.

Invariants:

- **The only things sent are `RedactedDocument.content_parts()` plus static
  instructions, and `RedactionResult.guard(parts)` runs on the final message.**
  Never build a `"document"` block or an image block from uploaded bytes.
- **Fail closed.** Any `DocRedactionError` (unreadable scan, no OCR, outbound
  check hit) means nothing is sent; the upload fails with a "please enter the
  details by hand" message. Do not add a fallback that sends the original.
- `DOC_REDACTION_ENABLED=false` turns AI reading of court documents off. It
  never means "send unredacted", and there is no dev bypass.
- Scans are OCR'd locally (Tesseract inside PyMuPDF; `tesseract-ocr-eng` in
  the Dockerfile). No cloud OCR.
- Redaction is CPU-bound and PyMuPDF is not thread-safe: call
  `redact_documents` through `asyncio.to_thread` (it takes a process-wide lock).
- Log reason codes and counts by type only.

Covered call sites: `CustodyExtractionService.extract_from_pdf`,
`extract_document` / `extract_parent_upload`, and
`services/court_form_extraction.py` (FL-300 / FL-311). The agreement builder,
intake and other AI paths are not covered yet (listed in `DOC_REDACTION.md`).

---

## Known gotchas (will bite you)

- **Naive-UTC convention** backend-wide: store/compare `datetime.utcnow()`
  (naive). Don't mix tz-aware datetimes into comparisons.
- **Stripe SDK blocks the event loop** — never call `stripe.*` directly in an
  `async def`; use `stripe_service` / wrap in `asyncio.to_thread`. Same for the
  sync Anthropic/OpenAI SDKs.
- **Module-docstring-swallowed imports**: an `import` placed right after a
  triple-quoted string that isn't the module docstring becomes part of the string
  → `NameError`/500 at runtime, not at import. Keep the docstring first.
- **Alembic vs actual schema drift**: some prod revisions are stamped applied
  without their DDL landing. When a model column 500s, add an idempotent
  `ADD COLUMN IF NOT EXISTS` heal migration at head rather than trusting the
  version stamp.
- **Anthropic model IDs**: use current IDs (`claude-sonnet-4-5`,
  `claude-haiku-4-5`) — retired IDs 404 in prod.
- **Render env change ≠ live**: updating an env var + `/restart` reuses the old
  deploy's env. POST a new `/deploys` to actually load it.
- **Local `next dev` Turbopack-panics** and **`next start` crashes** on this
  machine (pre-existing/environmental) — verify the frontend via `next build`
  and the deployed site, not a local server.
- **Frontend CI** runs on pnpm (not npm). Deploys are owned by Vercel's Git
  integration; the GitHub Actions workflow only validates the build.
