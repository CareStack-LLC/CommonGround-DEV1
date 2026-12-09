# KidSpace claims register

Every statement the website makes about KidSpace, after the December 2026 copy
fix. Each claim has a short id so the KidSpace proof suite can map a test to
it (for example `test_kidspace_claims.py::test_SAFE_1`).

Rule (overhaul plan, Phase 0.4): the website may only claim what a test
proves. A claim with **Proof: none yet** must either get a test or be removed
in the proof-list rewrite.

**Status key**

- **Code**: the behaviour is in the code (file named), but no test proves it yet.
- **Policy**: a commitment in a legal page. Keep the wording; it needs a test
  or an operational check before launch.
- **Gap**: the code doesn't fully support the claim, or support is unclear.
  Fix the code or soften the claim.

Paths are relative to `cg-v1.110.26/frontend/` unless they start with `backend/`.
`(m)` stands for `app/(marketing)/`.

---

## PLAN: plan tiers

Source of truth: `backend/app/services/feature_gate.py` (`FEATURES`) and `lib/plans/plan-matrix.json`.

| Id | Claim | Where | Status |
|---|---|---|---|
| PLAN-1 | KidSpace (child login, chat, calls with parents, games, library, screen time) is on **Plus** ($17.99/mo) and Complete. | `(m)pricing/layout.tsx`, `(m)pricing/page.tsx` (matrix, FAQ), `(m)help/faq/_data.ts` (plans, pricing), `(m)help/guides/kidspace/page.tsx` (Plans), `(m)help/guides/account-billing/page.tsx`, `(m)kidspace/_content.tsx` (hero, cost FAQ), `(m)vs-talkingparents/page.tsx`, `(m)vs-ourfamilywizard/page.tsx`, `(m)aria/_content.tsx`, `(m)walkthrough/page.tsx`, `components/marketing/faq-section.tsx`, `app/page.tsx` (plan table), `lib/plans/index.ts` | Code (`feature_gate.py` `kidspace*: _PLUS`) |
| PLAN-2 | The free plan does not include KidSpace. | `(m)help/faq/_data.ts` | Code |
| PLAN-3 | Circle (up to 5 approved adults) is **Complete** ($34.99/mo). | `(m)pricing/page.tsx`, `(m)help/faq/_data.ts`, `(m)help/guides/kidspace/page.tsx`, `(m)kidspace/_content.tsx`, `(m)grandparents/page.tsx`, `(m)my-circle/page.tsx`, `lib/plans/index.ts`, `components/marketing/blog-content.tsx` | Code (`circle: _COMPLETE`, `circle_contacts_limit: 0,0,5`) |
| PLAN-4 | Watch Together is Complete. | same as PLAN-3, plus `app/page.tsx` ("Included with Complete") | Code (`watch_together: _COMPLETE`; theater sessions gated in `backend/app/api/v1/endpoints/kidcoms.py`) |
| PLAN-5 | Supervised visits are Complete. | `(m)pricing/page.tsx`, `(m)help/faq/_data.ts`, `(m)help/guides/kidspace/page.tsx`, `(m)kidspace/_content.tsx` | Code (`supervised_visits: _COMPLETE`) |
| PLAN-6 | One paid plan covers KidSpace and Circle for both parents and the kids. | `(m)pricing/page.tsx` FAQ | Code (`ensure_family_feature`: "either parent's plan counts") |
| PLAN-7 | Circle contacts (grandparents etc.) join free. | `(m)grandparents/page.tsx`, `(m)my-circle/page.tsx` | Proof: none yet |
| PLAN-8 | GPS handoff check-in is on every plan, including free. | `(m)pricing/layout.tsx`, `(m)help/faq/_data.ts`, `components/marketing/faq-section.tsx` | Code (`silent_handoff` true on all tiers) |

## ACC: access, setup and approvals

| Id | Claim | Where | Status |
|---|---|---|---|
| ACC-1 | KidSpace is for children ages 3–12. | many pages | Code (library `age_min=3`, `age_max=12`); no age gate proven |
| ACC-2 | Kids sign in by tapping their picture and entering a PIN on a tablet a parent set up. | `(m)kidspace/_content.tsx`, `(m)parents/_content.tsx`, `app/page.tsx`, `(m)vs-*` | Proof: none yet |
| ACC-3 | A child can only message and call adults the parents approved (the parents, plus Circle on Complete). | `(m)kidspace/_content.tsx`, `(m)help/faq/_data.ts`, `(m)legal/children/page.tsx` | Proof: none yet |
| ACC-4 | One parent can set up KidSpace and give consent alone; the other parent can join later. | `(m)kidspace/_content.tsx` FAQ, `(m)help/guides/kidspace/page.tsx` setup, `(m)legal/children/page.tsx` | Proof: none yet |
| ACC-5 | Consent is checked with a $0.50 Stripe card charge, refunded straight away; we never see the full card number. | `(m)legal/children/page.tsx`, `(m)legal/privacy/_data.ts` | Policy |
| ACC-6 | Who approves a new Circle contact follows the family setting: both parents by default, or either parent if the family changes it. | `(m)kidspace/_content.tsx`, `(m)help/faq/_data.ts`, `(m)help/guides/kidspace/page.tsx`, `(m)my-circle/page.tsx`, `(m)grandparents/page.tsx`, `lib/plans/index.ts`, `(m)legal/children/page.tsx` | Code (`circle_approval_mode` default `both_parents`) |
| ACC-7 | Either parent can invite a Circle contact. | `(m)my-circle/page.tsx`, `(m)grandparents/page.tsx` | Proof: none yet |
| ACC-8 | Parents can remove any contact at any time. | `(m)kidspace/_content.tsx`, `(m)my-circle/page.tsx`, `(m)help/faq/_data.ts`, `(m)help/guides/kidspace/page.tsx` | Proof: none yet |
| ACC-9 | Parents choose which activities are available. | `(m)help/guides/kidspace/page.tsx` | Code (`KidComsSettings.allowed_features`) |
| ACC-10 | KidSpace doesn't ask the child for an address, phone, email, school or location. | `(m)legal/children/page.tsx` | Policy |
| ACC-11 | Works in a web browser on a phone, tablet or computer with a camera. | `(m)grandparents/page.tsx`, `(m)my-circle/page.tsx` | Proof: none yet |

## CALL: calls

| Id | Claim | Where | Status |
|---|---|---|---|
| CALL-1 | Kids video call each parent from KidSpace (Plus). | many pages | Code (`kidspace_calls`) |
| CALL-2 | Circle contacts can chat and video call the kids (Complete). | `(m)grandparents/page.tsx`, `(m)my-circle/page.tsx`, `lib/plans/index.ts` | Code (`circle`) |
| CALL-3 | Calls only happen inside the calling hours parents set. | `(m)kidspace/_content.tsx`, `(m)my-circle/page.tsx`, `(m)grandparents/page.tsx`, `(m)help/guides/kidspace/page.tsx` | Code (`availability_schedule`, `enforce_availability`, `backend/app/models/call_window.py`) |
| CALL-4 | Parents choose how long calls can last. (Replaces "No call runs longer than 2 hours": the setting allows 5–180 minutes, default 60.) | `(m)kidspace/_content.tsx`, `(m)my-circle/page.tsx`, `(m)grandparents/page.tsx`, `(m)help/guides/kidspace/page.tsx` | Gap: limit is stored (`max_session_duration_minutes`, `max_call_duration_minutes`); enforcement not proven |
| CALL-5 | The activity log shows who called and when. | `(m)kidspace/_content.tsx`, `(m)help/faq/_data.ts`, `(m)help/guides/kidspace/page.tsx`, `(m)grandparents/page.tsx`, `(m)my-circle/page.tsx` | Proof: none yet |
| CALL-6 | Both parents can see the call history. | `(m)help/guides/kidspace/page.tsx` | Proof: none yet |
| CALL-7 | Games are played live on the call; your move shows up on their screen. | `app/page.tsx`, `(m)help/guides/kidspace/page.tsx` | Code (`components/kidcoms/games/game-sync.ts`) |

## SAFE: ARIA safety checks and supervision

| Id | Claim | Where | Status |
|---|---|---|---|
| SAFE-1 | ARIA checks a child's messages before they are delivered. | `(m)help/faq/_data.ts`, `(m)help/guides/kidspace/page.tsx`, `lib/plans/index.ts` | Proof: none yet |
| SAFE-2 | Calls with Circle contacts are checked live. | same | Proof: none yet |
| SAFE-3 | Parent–child calls are supervised only when a court or both parents turn supervision on. | `(m)help/faq/_data.ts`, `(m)help/guides/kidspace/page.tsx`, `(m)kidspace/_content.tsx`, `(m)high-conflict/page.tsx`, `(m)aria/_content.tsx` | Proof: none yet |
| SAFE-4 | A supervised call goes: private warning to the parent, then a pause, then the call ends if needed, with a report. | `(m)kidspace/_content.tsx`, `(m)high-conflict/page.tsx` | Proof: none yet |
| SAFE-5 | Parents are notified when ARIA flags something. | `(m)help/guides/kidspace/page.tsx` | Code (`notify_on_aria_flag` default true); delivery not proven |
| SAFE-6 | KidSpace has an SOS button for the child. | `(m)kidspace/_content.tsx`, `(m)features/page.tsx` | Code (`components/kidcoms/child-sos-button.tsx`) |
| SAFE-7 | During monitored calls, only the adult's microphone is sent for transcription. | `(m)legal/children/page.tsx`, `(m)legal/privacy/_data.ts` | Policy |
| SAFE-8 | No Google Analytics, no ad tracking, no AI training on child data; Sentry has no IPs or screen recording on child screens. | `(m)legal/children/page.tsx`, `(m)legal/privacy/_data.ts` | Policy |

## REC: recording

| Id | Claim | Where | Status |
|---|---|---|---|
| REC-1 | Calls are not recorded by default. | `(m)legal/children/page.tsx`, `(m)help/guides/kidspace/page.tsx` | Code (`record_sessions` default false) |
| REC-2 | A call is recorded only when safety checks flag it or a court order requires it; recordings are kept 30 days unless a safety review or legal hold is open. | `(m)legal/children/page.tsx`, `(m)legal/privacy/_data.ts`, `(m)help/guides/kidspace/page.tsx` | Policy |
| REC-3 | Recording isn't switched on yet, so no calls are recorded today. | `(m)help/guides/kidspace/page.tsx` | True today (Daily cloud recording off until launch). Update this line when recording goes live. |

## LIB: library and Watch Together

| Id | Claim | Where | Status |
|---|---|---|---|
| LIB-1 | A small, age-filtered library of videos and books; the child only sees titles for their age. | `(m)pricing/page.tsx`, `lib/plans/index.ts`, `(m)help/faq/_data.ts`, `(m)help/guides/kidspace/page.tsx`, `(m)kidspace/_content.tsx`, `(m)grandparents/page.tsx`, `(m)my-circle/page.tsx`, `app/page.tsx` | Code (`kidspace_media.py` `age_min`/`age_max`) |
| LIB-2 | Parents can hide any title. | `(m)kidspace/_content.tsx`, `(m)features/page.tsx`, `(m)help/guides/kidspace/page.tsx` | Code (`_child_blocked_ids` in `backend/app/api/v1/endpoints/kidspace_media.py`) |
| LIB-3 | No open YouTube. | `(m)kidspace/_content.tsx`, `(m)grandparents/page.tsx` | Code (library is Mux and stored books only) |
| LIB-4 | Watch Together keeps playback in step, so both see the same moment (Complete). | `(m)help/guides/kidspace/page.tsx`, `app/page.tsx`, `(m)kidspace/_content.tsx` | Code (`components/kidcoms/theater-sync.ts`) |
| LIB-5 | In Watch Together you can open a book together and both see the same page (Complete). | `(m)help/guides/kidspace/page.tsx`, `(m)help/faq/_data.ts` | Code (`theater-protocol.ts` `page` action) |

## GAME: games

| Id | Claim | Where | Status |
|---|---|---|---|
| GAME-1 | Named games exist: Question Jar, Story Stones, Spot It Together, Solar Sprint, Puck Pond, River Run, Jigsaw Together, Word Hunt, Bridge Builder, Colour Mixers, Tic Tac Toe, Four in a Row, Checkers, Dots and Boxes, Memory Match. | `(m)help/guides/kidspace/page.tsx`; subsets in `(m)help/faq/_data.ts`, `(m)kidspace/_content.tsx`, `(m)grandparents/page.tsx`, `(m)my-circle/page.tsx`, `(m)for-dads/page.tsx`, `app/page.tsx` | Code (`SHARED_GAMES` in `components/kidcoms/games/shared-game.tsx`) |
| GAME-2 | Some games are team play (River Run, Spot It Together); others are one against one (Checkers, Four in a Row). | `(m)help/guides/kidspace/page.tsx` | Code |

## SCR: screen time

| Id | Claim | Where | Status |
|---|---|---|---|
| SCR-1 | Parents set daily screen-time limits; when time is up KidSpace tells the child kindly. | `(m)kidspace/_content.tsx`, `(m)features/page.tsx`, `(m)pricing/page.tsx` | Code (`screen_time`, `components/kidcoms/times-up.tsx`) |

## PRIV: privacy and retention

| Id | Claim | Where | Status |
|---|---|---|---|
| PRIV-1 | Family data is encrypted in transit. | `(m)kidspace/_content.tsx` | Proof: none yet (HTTPS) |
| PRIV-2 | Children's health and care details are encrypted in our database. (Replaces "encrypted at rest" for all data, which backend config doesn't show.) | `(m)kidspace/_content.tsx` | Code (`backend/app/core/field_crypto.py`, `EncryptedText` on `backend/app/models/child.py`) |
| PRIV-3 | We never sell a child's (or family's) data. | `(m)kidspace/_content.tsx`, `(m)legal/children/page.tsx` | Policy |
| PRIV-4 | Retention: child chat 12 months; call recordings 30 days (max 12 months on open flag or hold); transcripts and monitor events 12 months; supervised-visit transcripts and recordings 90 days (2 years if flagged or held); safety events 24 months; screen-time usage 90 days; goodnight call details 90 days; chore photos 30 days; device setup codes 24 hours; backups roll off in 30 days. | `(m)legal/privacy/_data.ts` `RETENTION_SCHEDULE`, `(m)legal/children/page.tsx` | Policy |
| PRIV-5 | A deleted child profile is erased within 30 days; withdrawing consent closes KidSpace straight away, then deletes the data. | `(m)legal/children/page.tsx`, `(m)legal/privacy/_data.ts` | Policy |
| PRIV-6 | Data requests: reply within 5 business days, finished within 30 days. | `(m)legal/children/page.tsx` | Policy |

## Known open items (not KidSpace copy)

- `(m)legal/privacy/_data.ts`: `OPERATOR_NAME` and `OPERATOR_ADDRESS` are now
  set (SimpleTech Systems, 6111 S Gramercy Pl, Los Angeles, CA 90047), as the
  COPPA notice requires (16 CFR 312.4(d)(1)).
- `(m)pricing/page.tsx` "Is it private?" says messages are "encrypted in transit
  and at rest". Only field-level encryption of child health data is in backend
  config; at-rest encryption of messages depends on the database host. Not
  changed here (not a KidSpace claim).
