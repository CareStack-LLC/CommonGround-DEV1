# Release runbook — platform update phases 0–6 (PR #64)

Each step marked **[approve]** touches production and is run only after the
owner says yes for that step.

## What ships

- Security hotfixes (tenant isolation, moderation bypass, call monitoring auth,
  payments, child login), schedule engine, custody tracker, messaging and
  ClearFund fixes, supervised visits (client-relay mode), KidSpace v2,
  accessibility, new fonts and marketing copy.
- 12 new migrations + 1 merge migration (`merge_heads_2911`). All additive.
- New behaviour is behind per-family feature flags, **all off by default**
  (`schedule_v2`, `custody_tracker_v2`, `checkin_enforcement`,
  `supervised_visits`, `kidspace_v2`, `expense_approval`). Security fixes
  are not flagged: they apply on deploy.
- New scheduler jobs: supervision watchdog (every 20 s), handoff reminders
  (every 15 min).
- One new setting: `ARIA_REPLY_SUGGESTIONS_ENABLED` (default `false`).
  No env changes are required.

## How migrations run

The backend container runs `alembic upgrade head` at start (60 s limit) and
**continues even if it fails**. Dry run on a database at main's head
(`retire_pro_starter_2807`): 12 migrations, 0 errors, 6 s. So the main risk
is production schema drift that the local copy doesn't have — hence step 1.

## Steps

1. **[approve] Read-only production check.**
   `SELECT version_num FROM alembic_version;`
   Expected: `retire_pro_starter_2807`. If it's anything else, stop and
   re-run the dry run from that revision.
2. **[owner] Backup.** Supabase dashboard → Database → Backups: confirm
   point-in-time recovery is on, or take a manual backup.
3. **[approve] Merge PR #64** (merge commit). Vercel and Render deploy
   automatically.
4. **Watch the Render deploy log** for `Migrations complete!`. If it shows
   `Migration warning`, run step 1's query again: the app is on the old
   schema — run `alembic upgrade head` by hand from a Render shell
   **[approve]**, or roll back (below).
5. **Smoke test** (no flags on yet): login, messages send with ARIA,
   schedule page, ClearFund list, KidSpace child sign-in, `/health`.
6. **[approve] Agreement repair — read first.** The old activation code
   deactivated agreements in every family file whenever any family activated
   one. Find the affected ones:

   ```sql
   SELECT a.id, a.family_file_id, a.title, a.effective_date, a.updated_at
   FROM agreements a
   WHERE a.status = 'inactive'
     AND a.family_file_id IS NOT NULL
     AND a.effective_date IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM agreements b
                     WHERE b.family_file_id = a.family_file_id
                       AND b.status = 'active')
     AND a.effective_date = (SELECT max(c.effective_date) FROM agreements c
                             WHERE c.family_file_id = a.family_file_id
                               AND c.status = 'inactive')
   ORDER BY a.effective_date DESC;
   ```

   Owner reviews the list. Then, for the approved ids only:

   ```sql
   UPDATE agreements SET status = 'active' WHERE id IN (...approved ids...);
   ```

7. **[approve] Re-seed state landing pages** (`scripts/seed_state_landings.py`)
   so `/lp/*` loses the placeholder quote and old offer text.
8. **Turn flags on for a pilot family first** (superadmin: `PUT /api/v1/admin/family-flags/{family_file_id}/{flag}`), check, then widen.

## Rollback

- Code: revert the merge commit on main (Vercel + Render redeploy).
- Schema: the migrations are additive; old code runs on the new schema, so a
  code rollback does not need a schema rollback.
- Data: restore from step 2's backup only if step 6 went wrong (the UPDATE
  touches `status` only, so it can also be reversed by id).
