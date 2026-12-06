# KidSpace proof list

The rule: a KidSpace feature is only "done", and only claimed on the website, when a test here proves it. Each row names the test that proves it. The tests live in `frontend/e2e/kidspace/` and run with:

```bash
cd backend && DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_local_app python -m scripts.dev.seed_local_kidspace
cd frontend && E2E_BASE_URL=http://localhost:3000 E2E_API_URL=http://localhost:8000 pnpm exec playwright test -c playwright.kidspace.config.ts
```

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
| KS-12 | "I need help" is on every screen and tells the child their parents know. | KS-12 (the request is accepted and the confirmation shows). Delivery to parents is **not** proven yet: see SAFE-01. | ✅ |
| KS-G1 | A child adds a plan (movie night, reading time) to the calendar. | KS-G1 | ❌ Phase 1 (server error) |
| KS-G2 | A child messages a parent from the People page. | KS-G2 | ❌ Phase 1 |
| KS-G3 | With no wallet yet, the child is told to ask a parent. | KS-G3 | ❌ Phase 1 |

## Calls (Daily)

| Id | What we can say | Proof | Status |
|---|---|---|---|
| CALL-01 | A child can video call a parent, and both see and hear each other. | Two-browser test with a real Daily key | ⏳ Phase 0.3 |
| CALL-02 | Calls with approved contacts are checked live and paused or ended if something is wrong. | Two-browser test with the monitor running | ⏳ Phase 0.3 |
| CALL-03 | Games, books and movies can be shared during a call. | Two-browser test (a game opens on both screens) | ⏳ Phase 0.3; game sync is unit-tested and harness-tested today |
| CALL-04 | Goodnight calls end on time. | Two-browser test | ⏳ Phase 0.3 |
| CALL-05 | Calls are recorded when a safety check flags them. | Recording test | ⏳ after the Daily plan upgrade; recording is off today |

## Safety

| Id | What we can say | Proof | Status |
|---|---|---|---|
| SAFE-01 | An "I need help" alert reaches a parent even if push notifications are off. | Alert with push off arrives in-app and by email | ⏳ Phase 2 |
| SAFE-02 | Messages to children are checked before they are delivered, and held if the check can't run. | Message test with the AI check switched off | ⏳ Phase 2 |
| SAFE-03 | Children can only call contacts their parents allowed. | Refused-call tests on both call paths | ⏳ Phase 2 |
| SAFE-04 | Children's messages never appear in error reports. | Forced error, captured event checked | ⏳ Phase 2 |
| SAFE-05 | Parents approve every contact before they can chat or call. | Unapproved contact refused | ⏳ Phase 1–2 |

## Parents

| Id | What we can say | Proof | Status |
|---|---|---|---|
| PAR-01 | Parents set a daily screen-time limit. | KS-08 | ✅ |
| PAR-02 | Parents can hide any title. | Hidden title refused | ⏳ |
| PAR-03 | Parents set up KidSpace in one guided flow. | Setup walkthrough test | ⏳ Phase 5 |
| PAR-04 | Parents see what their child watched, read and who they called. | Activity test | ⏳ Phase 5 |

## Last run

5 December 2026, local (tablet viewport, Chromium): 12 proven, 3 known gaps confirmed (15/15 as expected). CI runs the suite on every pull request (`.github/workflows/kidspace-proof.yml`) and keeps the videos and screenshots as the `kidspace-proof` artifact.
