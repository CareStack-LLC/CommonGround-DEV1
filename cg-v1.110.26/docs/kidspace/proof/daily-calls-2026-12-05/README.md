# KidSpace video calls: two-browser proof (2026-12-05)

`frontend/e2e/kidspace-calls/calls.spec.ts` ran against:
- a real Daily room on the current plan (domain `commongrounddev`);
- a production build of the frontend (`next build && next start`), so the production CSP applied, with no `'unsafe-eval'`;
- Chromium with a fake camera and microphone;
- a local database seeded by `backend/scripts/dev/seed_local_calls.py`.

Result: **4 passed (4.3 min)**.

| Test | What it proves |
|---|---|
| production headers | CSP has no `unsafe-eval` and allows `*.daily.co` |
| A: child → parent | Ring, answer, Daily presence = 2, each side decodes the other's **remote** video and plays remote audio, Tic Tac Toe opens on both sides through app messages, child hangs up, session `completed` on the server, Daily room deleted (404), parent taken back to KidSpace |
| B: child → Grandma Rosa | Same steps for a circle contact. The speech monitor leaves "waiting" when she joins, her mic uploads reach `/kidcoms/sessions/{id}/monitor/audio` (200), and the monitor is `ended` after hang-up |
| C: Goodnight (1 min) | Opens straight into Memory Match. The timer and "Time for bed" are on top of the game, and stay up across a poll. The server ends the session at the timer and deletes the room |

Screenshots for each step and two of the recorded videos are in this folder.

## Run it

Start the backend from this branch with a real `DAILY_API_KEY`, a local `DATABASE_URL`, `ALLOWED_ORIGINS=http://localhost:3010` and `RATE_LIMIT_REQUESTS=5000`. All browsers share 127.0.0.1, so the default 100 requests per minute per IP is too low here.

Then build and serve the frontend:

    cd frontend
    NEXT_PUBLIC_API_URL=http://localhost:8010 pnpm exec next build
    NEXT_PUBLIC_API_URL=http://localhost:8010 pnpm exec next start -p 3010

Then run the proof:

    CALLS_BACKEND_ENV_FILE=../backend/.env.local-app CALLS_PYTHON=../backend/.venv/bin/python \
      npx playwright test -c playwright.calls.config.ts

The spec reads `DAILY_API_KEY` from the environment or from that env file, and never prints it.
