# KidSpace proof list

The rule: a KidSpace feature is only "done", and only claimed on the website, when a test here proves it. Each row names the test that proves it. The tests live in `frontend/e2e/kidspace/` and run with:

```bash
cd backend && DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_local_app python -m scripts.dev.seed_local_kidspace
cd frontend && mkdir -p public/dev && cp e2e/kidspace/fixtures/test-book.pdf public/dev/read-together-test.pdf
cd frontend && pnpm build && ENABLE_DEV_HARNESS=1 pnpm start   # the harness is for CALL-03
cd frontend && E2E_BASE_URL=http://localhost:3000 E2E_API_URL=http://localhost:8000 pnpm exec playwright test -c playwright.kidspace.config.ts
```

The backend runs with `ARIA3_ENABLED=true` (as in production) and `ARIA3_TEST_STUB=true`, because there is no AI key locally or in CI. The stub stands in for Claude: it allows ordinary messages and acts as if Claude is down for a message containing `[aria-test:offline]`. The backend will not start with the stub unless `ENVIRONMENT` is `development` or `test`. Without the stub and with no AI key, every message from an adult to a child is held, which is what SAFE-02 promises.

Every test keeps a video and a screenshot in `frontend/e2e/kidspace/results/` (CI uploads them as an artifact).

**Status:** ✅ proven (test passes) · ❌ not yet (known gap; the test is marked `test.fail` and turns red when fixed) · ⏳ no test yet.

Test content: Big Buck Bunny, (c) 2008 Blender Foundation, www.bigbuckbunny.org, CC BY 3.0. The full film (1080p, from the Internet Archive) is streamed through KidSpace's own media endpoint.

## Child journey

| Id | What we can say | Proof | Status |
|---|---|---|---|
| KS-01 | A child signs in with their own username and PIN on a number pad. | `kidspace.proof.spec.ts` KS-01 (UI) | ✅ |
| KS-02 | A wrong PIN is refused. | KS-02 (API) | ✅ |
| KS-03 | Parents and children message each other, and the child can reply. | KS-03 (parent sends via API, child reads and replies in the UI, parent sees the reply) | ✅ |
| KS-04 | A child can message a contact their parents approved. | KS-04 | ✅ |
| KS-05 | Movies play in full HD inside KidSpace. | KS-05 (picture moves, height ≥ 1080, streamed through `/kidspace/playback/media`) | ✅ |
| KS-06 | Full-length films play. | KS-06 (Big Buck Bunny plays; the file is the whole 10-minute film) | ✅ |
| KS-07 | Watching counts toward the child's daily screen time. | KS-07 | ✅ |
| KS-08 | When the daily limit is used up, movies won't start, and KidSpace says so kindly. | KS-08 (parent sets the limit; API refuses with `time_up`; the child sees the message) | ✅ |
| KS-09 | Children can read books page by page. | KS-09 | ✅ |
| KS-10 | A child marks a chore done; a parent approves it. | KS-10 | ✅ |
| KS-11 | Children see the rewards their parents set up. | KS-11 | ✅ |
| KS-12 | "I need help" is on every screen and tells the child their parents know. | KS-12 (the request is accepted and the confirmation shows). Delivery to parents: SAFE-01. | ✅ |
| KS-13 | "I need help" never covers the Send button. | KS-13 (the centre of Send is Send, not the help button) | ✅ |
| KS-G1 | A child adds a plan (movie night, reading time) to the calendar, at the time they picked. | KS-G1 (added from Home in the UI; read back at the same local time) | ✅ |
| KS-G2 | A child messages a parent from the People page. | KS-G2 (sent from People, arrives in the parent's thread) | ✅ |
| KS-G3 | With no wallet yet, the child is told to ask a parent. | KS-G3 | ✅ |

## Calls (Daily)

| Id | What we can say | Proof | Status |
|---|---|---|---|
| CALL-01 | A child can video call a parent, and both see and hear each other. | `kidspace-calls/calls.spec.ts` A (and D: the parent calls the child). Both sides decode the other's remote video and play remote audio. Evidence: `docs/kidspace/proof/daily-calls-2026-12-05/`. | ✅ proven on a real Daily room on 5 December 2026 (test A); needs a Daily key, so not in CI |
| CALL-02 | Calls with approved contacts are checked live and paused or ended if something is wrong. | `kidspace-calls/calls.spec.ts` B (child calls Grandma Rosa; the speech monitor receives her microphone and runs until hang-up) and E (a device that claims "muted" while talking is paused 9 seconds later, then the call ends), from #106 and #109. | ✅ proven on a real Daily room on 5 December 2026 (tests B and E); needs a Daily key, so not in CI |
| CALL-03 | Games, books and movies can be shared during a call. | Games: `kidspace-calls/calls.spec.ts` A and B (a game opens on both screens; real Daily room, 5 December 2026). Books and movies: `sharing.proof.spec.ts` CALL-03a (a book opens on both screens; pages turned on either side turn on the other) and CALL-03b (a movie opens on both screens; play, pause from the other side and a 10-second skip stay in step, clocks within 1.5 s). Two separate browsers run the real Watch Together component on the `/dev/watch-together` harness, with the test carrying its call messages in place of Daily; each device's playback grant is proved by KS-05, KS-09 and PAR-02. | ✅ books and movies in CI (harness, no Daily). Before this test, Theater never subscribed to the call's messages (it read the call from a ref that was filled after it mounted), so a shared book or movie did not open on the other device; fixed in `theater-mode.tsx` (the call pages now pass the call object). Games: real Daily room, needs a Daily key |
| CALL-04 | Goodnight calls end on time. | `kidspace-calls/calls.spec.ts` C (a 1-minute Goodnight call shows "Time for bed", the server ends the session and Daily's room is deleted) | ✅ proven on a real Daily room on 5 December 2026 (test C); needs a Daily key, so not in CI |
| CALL-05 | Calls are recorded when a safety check flags them. | Recording test | ⏳ after the Daily plan upgrade; recording is off today |

## Safety

| Id | What we can say | Proof | Status |
|---|---|---|---|
| SAFE-01 | An "I need help" alert reaches both parents even if push notifications are off: in their in-app inbox, as a banner on every parent page until they say they're checking, and by email (retried if sending fails). The child is only told "your parents know" when a parent was reached. | SAFE-01 (push off; both inboxes; parent banner shown and cleared), SAFE-01b (button shows straight after PIN sign-in), backend `tests/security/test_child_sos_delivery.py` (email per parent, no email flood on repeat taps, 503 when nobody was reached) | ✅ |
| SAFE-02 | Messages to children are checked before they are delivered, and held if the check can't run. | `safety.proof.spec.ts` SAFE-02 (family messaging and Circle chat: a message the check can't run on gets 503 `message_held_for_check` with `Retry-After: 60`, is not stored, and the child never sees it; the same parent's next message is delivered). Backend `tests/security/test_child_message_hold.py` (no AI key at all: held on both channels, nothing saved, a child's own message still delivered, patterns still block; the test stub is refused in production) and `test_kids_chat_moderation.py` (held with ARIA 3 switched off too) | ✅ |
| SAFE-03 | Children can only call contacts their parents allowed. | `safety.proof.spec.ts` SAFE-03 (KidSpace calls and Circle calls both refuse a contact waiting for approval, a blocked contact, another family's contact, and a contact with calls switched off; the approved contact passes every check). Backend `tests/security/test_child_call_permissions.py` (also a sibling's contact and a contact with no permission set). | ✅ |
| SAFE-04 | Children's messages never appear in error reports. | Backend `tests/security/test_child_message_error_reports.py`: a real request to the child's send endpoint fails with a database error carrying the message, Sentry runs with the production settings, and nothing it would send (error events, Sentry Logs, transactions) contains the message; the error itself is still reported with its stack. | ✅ |
| SAFE-05 | Parents approve every contact before they can chat or call. | `safety.proof.spec.ts` SAFE-05 (a contact still waiting for the second parent's approval is refused for chat and on both call paths; blocked and other-family contacts are refused for chat) and `test_child_call_permissions.py` | ✅ |

## Parents

| Id | What we can say | Proof | Status |
|---|---|---|---|
| PAR-01 | Parents set a daily screen-time limit. | KS-08 | ✅ |
| PAR-02 | Parents can hide any title. | `safety.proof.spec.ts` PAR-02 (a parent hides Big Buck Bunny and the test book in KidSpace settings: both leave the child's lists, playback is refused with `hidden`, and the film is gone from the child's Movies page) | ✅ |
| PAR-03 | Parents set up KidSpace in one guided flow. | `parents.proof.spec.ts` PAR-03 ("Set up KidSpace" from the KidSpace page lists, for each child and in order: permission, sign-in name and PIN, daily screen time, then the optional contacts and titles, with what is done and which step is next; each step opens the page where it is done; setting the limit marks the child ready). Backend `tests/security/test_kidspace_child_activity.py` (step order and completion, parents only). | ✅ |
| PAR-04 | Parents see what their child watched, read and who they called. | `parents.proof.spec.ts` PAR-04 (the child watches the film and opens a book; both parents see each, with when and how long, under the child's name on the Activity page; the child and another family are refused). Backend `tests/security/test_kidspace_child_activity.py` (calls with a parent or a contact, per child only, other families refused, only a signed-in child is recorded, title id and times only, kept 90 days, exported and deleted with the child's data). | ✅ |

## Last run

9 December 2026, local, fresh seed, production build (tablet viewport, Chromium), backend with ARIA 3 on and the test stub: 26/26 passed (the 18 in `kidspace.proof.spec.ts`, the 4 in `safety.proof.spec.ts`, PAR-03 and PAR-04 in `parents.proof.spec.ts`, CALL-03a and CALL-03b in `sharing.proof.spec.ts`). The backend tests for PAR-03 and PAR-04 (`test_kidspace_child_activity.py`) run in backend CI. The backend safety tests for SAFE-02 to SAFE-05 run in backend CI. CALL-01, CALL-02 and CALL-04 were proven on a real Daily room on 5 December 2026 and need a Daily key, so they are not in CI. CI runs the suite on every pull request (`.github/workflows/kidspace-proof.yml`) and keeps the videos and screenshots as the `kidspace-proof` artifact.

Email delivery itself depends on the email provider being configured in production (`RESEND_API_KEY`); without it the in-app inbox and banner still reach parents.
