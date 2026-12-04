#!/usr/bin/env bash
# CommonGround API container entrypoint (Dockerfile CMD → /app/start.sh).
#
# 1. Apply database migrations. FAIL CLOSED: if they cannot be applied, exit
#    non-zero and never start the app on an old schema.
# 2. exec uvicorn.
#
# Why: the old step was `timeout 60 alembic upgrade head || echo "Migration
# warning"`, which silently skipped two production migrations and served
# the new code against the old schema.
#
# Migration session settings (PGOPTIONS, read by libpq/psycopg2, which
# alembic/env.py uses):
#   lock_timeout=10s    a migration waiting on a busy table gives up after 10 s
#                       instead of queueing behind (and blocking) live traffic;
#                       the attempt is then retried.
#   statement_timeout=0 a long data migration is never cut off mid-statement
#                       by a role-level default.
# If the connection pooler rejects the `options` startup parameter, the retry
# runs without PGOPTIONS (logged) rather than failing the deploy on a setting.
#
# Retries: up to MIGRATION_ATTEMPTS (3) attempts, backoff 5 s then 15 s, each
# attempt bounded by the time left in a MIGRATION_BUDGET_SECONDS (300 s)
# overall budget.
#
# What a non-zero exit does:
#   - Render (render.yaml, web service, Docker runtime, healthCheckPath
#     /health): the new instance never passes its health check, so the deploy
#     is marked FAILED and the previous deploy keeps serving traffic. Render
#     does not retry a failed deploy on its own; it needs a new push or a
#     manual redeploy. (If an already-live instance restarts and hits a
#     failing migration, Render restarts it with backoff; it does not serve
#     on the old schema.) Two instances (numInstances: 2) each run this step;
#     Alembic's version table plus lock_timeout make the second a no-op or a
#     retried wait, not a double-apply.
#   - Railway (railway.toml): restartPolicyType ON_FAILURE with
#     restartPolicyMaxRetries 3, so it stops after 3 restarts; the deploy
#     fails its health check.
# Worker and cron services in render.yaml override the command
# (dockerCommand) and do not run this script.
set -uo pipefail

log() { echo "[start] $(date -u +%Y-%m-%dT%H:%M:%SZ) $*"; }

log "Starting CommonGround API..."
log "PORT=${PORT:-8000}"
log "DATABASE_URL set: $([ -n "${DATABASE_URL:-}" ] && echo YES || echo NO)"
log "SECRET_KEY set: $([ -n "${SECRET_KEY:-}" ] && echo YES || echo NO)"
log "SUPABASE_URL set: $([ -n "${SUPABASE_URL:-}" ] && echo YES || echo NO)"

MIGRATION_ATTEMPTS="${MIGRATION_ATTEMPTS:-3}"
MIGRATION_BUDGET_SECONDS="${MIGRATION_BUDGET_SECONDS:-300}"
MIGRATION_PGOPTIONS="-c lock_timeout=10s -c statement_timeout=0"
ALEMBIC="${ALEMBIC_BIN:-alembic}"

run_migrations() {
  local deadline=$((SECONDS + MIGRATION_BUDGET_SECONDS))
  local backoffs=(5 15 30 60)
  local use_pgoptions=1
  local attempt=1
  local output status remaining

  while [ "$attempt" -le "$MIGRATION_ATTEMPTS" ]; do
    remaining=$((deadline - SECONDS))
    if [ "$remaining" -le 0 ]; then
      log "MIGRATION FAILED: ${MIGRATION_BUDGET_SECONDS}s budget used up before attempt ${attempt}."
      return 1
    fi

    if [ "$use_pgoptions" -eq 1 ]; then
      log "Migrations: attempt ${attempt}/${MIGRATION_ATTEMPTS} (lock_timeout=10s, statement_timeout=0, ${remaining}s left)"
      output=$(PGOPTIONS="$MIGRATION_PGOPTIONS" timeout --kill-after=10 "$remaining" "$ALEMBIC" upgrade head 2>&1)
    else
      log "Migrations: attempt ${attempt}/${MIGRATION_ATTEMPTS} (without PGOPTIONS, ${remaining}s left)"
      output=$(timeout --kill-after=10 "$remaining" "$ALEMBIC" upgrade head 2>&1)
    fi
    status=$?
    printf '%s\n' "$output"

    if [ "$status" -eq 0 ]; then
      log "Migrations complete: $("$ALEMBIC" current 2>/dev/null | tail -n 1)"
      return 0
    fi

    if [ "$status" -eq 124 ] || [ "$status" -eq 137 ]; then
      log "Migrations: attempt ${attempt} timed out (overall ${MIGRATION_BUDGET_SECONDS}s budget)."
    else
      log "Migrations: attempt ${attempt} failed with exit code ${status}."
    fi

    if [ "$use_pgoptions" -eq 1 ] && printf '%s' "$output" | grep -qi "unsupported startup parameter"; then
      log "WARNING: the database pooler rejected PGOPTIONS; retrying without lock_timeout/statement_timeout."
      use_pgoptions=0
    fi

    if [ "$attempt" -lt "$MIGRATION_ATTEMPTS" ]; then
      local wait=${backoffs[$((attempt - 1))]:-60}
      remaining=$((deadline - SECONDS))
      if [ "$wait" -ge "$remaining" ]; then
        log "MIGRATION FAILED: no time left in the ${MIGRATION_BUDGET_SECONDS}s budget for another attempt."
        return 1
      fi
      log "Migrations: retrying in ${wait}s..."
      sleep "$wait"
    fi
    attempt=$((attempt + 1))
  done
  return 1
}

if ! run_migrations; then
  log "MIGRATION FAILED after ${MIGRATION_ATTEMPTS} attempts. Refusing to start the API on an old schema; exiting 1 so the deploy fails."
  exit 1
fi

log "Starting uvicorn on port ${PORT:-8000}..."
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --workers 2 --loop uvloop --no-access-log --limit-concurrency 120 --timeout-keep-alive 10 --proxy-headers --forwarded-allow-ips="*" --log-level warning
