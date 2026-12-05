<!-- Draft for counsel review. Not legal advice. -->

# Subprocessors

> **Draft for counsel review.** Prepared 4 December 2026. Mirrored on the Privacy Policy
> (`frontend/app/(marketing)/legal/privacy/_data.ts`, `SUBPROCESSORS`). Change both together.

These are the service providers that process personal information for CommonGround. Each one acts on our instructions, for the purpose listed. **None of them may sell the data, use it for advertising, or build profiles of children.** We do not sell personal information and we do not use children's data for advertising or behavioural tracking.

"Child data" below means data collected from a child through KidSpace, or information about a child that a parent enters.

| Vendor | What they do for us | Child data? | Where it is set up in code |
|---|---|---|---|
| **Supabase** | Database (PostgreSQL), sign-in (auth), file storage, realtime updates, backups | Yes: everything we store | `backend/app/core/config.py` `SUPABASE_*`, `backend/app/core/supabase.py`, `frontend/lib/supabase.ts` |
| **Render** | Hosts the CommonGround API (us-east) | Yes, in transit and in memory while processing | Deployment (`api.find-commonground.com`) |
| **Vercel** | Hosts the website and web app | Yes, in transit (pages and requests) | Deployment (`www.find-commonground.com`) |
| **Daily.co** | Video and voice calls. Records a call **only** when a call is flagged or a court order requires it; the recording is copied to our storage and deleted from Daily | Yes: live call audio and video; recordings when triggered | `backend/app/services/daily_video.py`, `DAILY_*` |
| **Anthropic** | All AI features (Claude, business API): ARIA safety checks of co-parent messages, children's chats (Circle and parent-child) and monitored-call text; picture safety checks in kids' chat (Claude vision); agreement guidance; court-order and form extraction; the help assistant; internal admin tools | Yes: message and child chat text, images and call text for safety checks | `backend/app/core/llm.py`, `backend/app/core/ai_clients.py`, `services/aria_child_chat.py` |
| **Deepgram** | Speech-to-text (Nova-3) of the **adult's** microphone during monitored calls, sent as short clips. Every request carries Deepgram's model-improvement opt-out (`mip_opt_out=true`), so the audio is not used to train its models. DPA status: **needs signing**; Deepgram's retention period to be confirmed in the DPA | Adult call audio clips only, which may pick up a child's voice in the adult's room | `backend/app/services/transcription.py`, `DEEPGRAM_*` |
| **Mux** | Video delivery for the KidSpace library. No viewer tracking for children | Plays video to the child's device; no child identifiers sent | `backend/app/services/mux.py`, `MUX_*` |
| **Stripe** | Payments; card verification for parental consent | No. Parent payment and card data only. Card numbers go to Stripe, never to us | `STRIPE_*`, `backend/app/services/` Stripe wrappers |
| **Sentry** | Error monitoring | Error reports only. No IP addresses; no session replay on child screens | `SENTRY_DSN`, frontend Sentry config |
| **Google Analytics** | Website and parent-page analytics | **No.** Never loaded on child screens | Frontend root layout (`frontend/app/layout.tsx`) |
| **Upstash (Redis)** | Rate limiting, short-lived security state (token revocation, PIN lockout counters) | Short-lived identifiers only (for example a PIN-attempt counter) | `REDIS_URL`, `backend/app/core/rate_limit.py`, `backend/app/core/redis_client.py` |
| **Resend** | All email to adults: transactional (sign-in, invitations, notices) and marketing contacts for adults who opt in | No. Emails go to adults; may mention a child's first name | `RESEND_API_KEY`, `backend/app/services/email.py` |
| **Mapbox** | Maps and geocoding for parents' custody-exchange check-ins | No. Parent location only, when the parent turns check-ins on | `MAPBOX_API_KEY`, `frontend/components/schedule/silent-handoff-checkin.tsx` |
| **Browser push services** (Google, Apple, Mozilla, depending on the browser) | Deliver web push notifications a user has turned on | Notification delivery only | `VAPID_*`, `backend/app/models/push_subscription.py` |

## Not subprocessors

- **Google (Search Console, GA4 reporting API, Gmail monitor):** used by staff to read our own site analytics and support inbox. No child data.
- **Gemini:** a config key exists (`GEMINI_API_KEY`) but no code path calls it. If it is ever enabled it must be added here first.

## Vendor requirements (see `INFORMATION_SECURITY_PROGRAM.md` section 6)

Before a vendor receives child data it must have:

1. A signed data processing agreement (DPA) that limits use to our instructions.
2. **No-training terms:** the vendor may not use our data to train or improve its models (AI vendors), and may not use it for advertising or profiling.
3. Security commitments (encryption in transit and at rest, access control, breach notice to us).
4. Deletion on our instruction and at contract end.
5. An entry in this table and on the Privacy Policy.

**Owner action:** DPAs are not yet confirmed signed for every vendor. Track status in `COPPA_COMPLIANCE_CHECKLIST.md`.

## Change log

| Date | Change |
|---|---|
| 2026-12-04 | First full list (COPPA compliance wave). Added Daily.co, OpenAI, Mux, Sentry, Google Analytics, Upstash, Resend, SendGrid, Mapbox, Render and push services, which the previous Privacy Policy did not name. |
| 2026-12-04 | Removed OpenAI. Added Deepgram (call transcription). Anthropic now handles all AI checks. |
| 2026-12-05 | Removed SendGrid. Resend now handles all email, including marketing contacts for adults who opt in. |
