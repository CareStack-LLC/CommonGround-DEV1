"""
APScheduler wrapper for background maintenance jobs.

Registers maintenance jobs, among them:
    - daily_room_cleanup: sweeps abandoned KidComs sessions every
      DAILY_ROOM_CLEANUP_INTERVAL_MIN minutes (default 15).
    - data_retention: nightly retention.run_all() (04:30 UTC).

The scheduler is started from the FastAPI lifespan startup hook and
stopped on shutdown. Each job runs in the event loop with its own
AsyncSessionLocal() session — there is no request context here.

Env knobs (read from app.core.config.settings with sensible fallbacks):
    DAILY_ROOM_CLEANUP_INTERVAL_MIN   How often the sweep runs (minutes).
    DAILY_ROOM_ABANDON_THRESHOLD_MIN  How old a session must be before
                                      it is considered abandoned.
"""

from __future__ import annotations

import logging
from typing import Optional

import sentry_sdk
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.distributed_lock import redis_lock
from app.services.daily_room_cleaner import cleanup_abandoned_sessions
from app.services.aria_session_memory import cleanup_old_sessions as aria_cleanup_old_sessions
from app.services.birthday_events import generate_birthday_events
from app.services.schedule_roller import run_schedule_roller
from app.services.custody_exchange import CustodyExchangeService

logger = logging.getLogger(__name__)


# Module-level singleton. Created lazily so test processes that never
# call start_scheduler() do not spin up a background loop.
_scheduler: Optional[AsyncIOScheduler] = None

INTERVAL_GRACE_SECONDS = 300
DAILY_GRACE_SECONDS = 3600


def _interval_minutes() -> int:
    """Cron interval in minutes — default 15."""
    return int(getattr(settings, "DAILY_ROOM_CLEANUP_INTERVAL_MIN", 15))


async def _run_birthday_event_generator() -> None:
    """Wave 3 C15: ensure upcoming birthday events exist for each active child."""
    try:
        async with redis_lock("sched:birthday_events", ttl_seconds=600) as acquired:
            if not acquired:
                return
            async with AsyncSessionLocal() as db:
                try:
                    summary = await generate_birthday_events(db)
                except Exception:
                    await db.rollback()
                    raise
        logger.info("scheduler: birthday_events result=%s", summary)
    except Exception as exc:  # noqa: BLE001
        logger.exception("scheduler: birthday_events failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_aria_memory_cleanup() -> None:
    """Wave 3 C12: purge ARIA session-memory rows older than 90 days.

    Idempotent — re-running the same day deletes 0 additional rows.
    """
    try:
        async with AsyncSessionLocal() as db:
            try:
                removed = await aria_cleanup_old_sessions(db)
            except Exception:
                await db.rollback()
                raise
        logger.info("scheduler: aria_memory_cleanup removed=%d rows", removed)
    except Exception as exc:  # noqa: BLE001
        logger.exception("scheduler: aria_memory_cleanup failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_retention() -> None:
    """Nightly data retention (children's data, recordings, supervised visits,
    audit and event logs, deleted accounts).

    Each policy is logged with its counts; see services/retention.py.
    """
    try:
        async with redis_lock("sched:retention", ttl_seconds=3600) as acquired:
            if not acquired:
                return
            from app.services import retention

            async with AsyncSessionLocal() as db:
                results = await retention.run_all(db)
        logger.info("scheduler: retention result=%s", results)
    except Exception as exc:  # noqa: BLE001
        logger.exception("scheduler: retention failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_schedule_roller() -> None:
    """Rolls custody exchanges (+8w) and recurring obligations (+6mo) forward.

    Idempotent — running twice in one day is safe; existing rows are skipped.
    Any exception is logged + reported; never re-raised.
    """
    try:
        async with redis_lock("sched:schedule_roller", ttl_seconds=1800) as acquired:
            if not acquired:
                return
            async with AsyncSessionLocal() as db:
                try:
                    summary = await run_schedule_roller(db)
                except Exception:
                    await db.rollback()
                    raise
        logger.info("scheduler: schedule_roller result=%s", summary)
    except Exception as exc:  # noqa: BLE001
        logger.exception("scheduler: schedule_roller failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _exists(stmt) -> bool:
    from sqlalchemy import exists, select
    async with AsyncSessionLocal() as db:
        return bool(await db.scalar(select(exists(stmt))))


async def _any_live_monitored_call() -> bool:
    """True if a supervised visit or a monitored call is active or paused."""
    from sqlalchemy import select
    from app.models.call_monitor import CallMonitorSession
    from app.models.supervision import SupervisedSession

    live = ("active", "paused")
    return (
        await _exists(select(SupervisedSession.id).where(SupervisedSession.status.in_(live)))
        or await _exists(select(CallMonitorSession.id).where(CallMonitorSession.status.in_(live)))
    )


async def _any_open_goodnight_call() -> bool:
    from sqlalchemy import select
    from app.models.call_window import GoodnightCall

    return await _exists(select(GoodnightCall.id).where(GoodnightCall.ended_at.is_(None)))


async def _run_supervision_watchdog() -> None:
    """Fail closed when an adult's audio relay stops on a call with a child.

    Two watchdogs share this job (and its one Redis lock, to keep command
    usage flat): supervised visits (pause, then end), and the call monitor for
    Circle calls (mute the contact at 45s, end at 120s) and ordinary
    parent-child calls (record the gap). Each runs in its own session so one
    failing never stops the other.
    """
    try:
        # Cheap DB check first: with no live supervised/monitored call there is
        # nothing to watch, so skip the Redis lock (this job runs every 20s and
        # was the largest single source of Upstash commands).
        if not await _any_live_monitored_call():
            return
        async with redis_lock("sched:supervision_watchdog", ttl_seconds=15) as acquired:
            if not acquired:
                return
            await _run_call_watchdogs()
    except Exception as exc:  # noqa: BLE001 — never kill the scheduler
        logger.exception("scheduler: supervision watchdog failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_call_watchdogs() -> None:
    try:
        async with AsyncSessionLocal() as db:
            from app.services.supervision import watchdog

            changed = await watchdog(db)
        if changed:
            logger.info("scheduler: supervision watchdog changed=%d", changed)
    except Exception as exc:  # noqa: BLE001
        logger.exception("scheduler: supervision watchdog failed: %s", exc)
        sentry_sdk.capture_exception(exc)
    try:
        async with AsyncSessionLocal() as db:
            from app.services.call_monitor import watchdog as call_monitor_watchdog

            changed = await call_monitor_watchdog(db)
        if changed:
            logger.info("scheduler: call monitor watchdog changed=%d", changed)
    except Exception as exc:  # noqa: BLE001
        logger.exception("scheduler: call monitor watchdog failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_aria_weekly_digest() -> None:
    """Weekly ARIA digest: hourly tick; each family is sent Sunday 6pm local, once a week."""
    try:
        async with redis_lock("sched:aria_weekly_digest", ttl_seconds=1800) as acquired:
            if not acquired:
                return
            async with AsyncSessionLocal() as db:
                from app.services.aria_digest import send_due_digests

                sent = await send_due_digests(db)
        if sent:
            logger.info("scheduler: aria weekly digest sent=%d", sent)
    except Exception as exc:  # noqa: BLE001
        logger.exception("scheduler: aria weekly digest failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_auto_close_expired_exchanges() -> None:
    """
    Court-ready custody tracking: auto-close exchange instances whose
    check-in window has expired.

    Without this, instances stay in ``scheduled`` forever and never get a
    final outcome — compliance totals are perpetually incomplete. Runs
    every 5 minutes so a missed handoff is surfaced quickly on the
    dashboard.

    Promotion to ``completed`` passes through ``_guard_completion`` (see
    ADR-001 / the court_ready_exchange_integrity migration), so any row
    that fails the evidence chain falls through to ``disputed`` with an
    audit breadcrumb instead of silently sliding to ``completed``.
    """
    try:
        async with redis_lock("sched:auto_close", ttl_seconds=240) as acquired:
            if not acquired:
                return
            async with AsyncSessionLocal() as db:
                try:
                    # auto_close_expired_windows commits internally.
                    closed = await CustodyExchangeService.auto_close_expired_windows(db)
                except Exception:
                    await db.rollback()
                    raise
        if closed:
            logger.info("scheduler: auto_close_expired_exchanges closed=%d", closed)
    except Exception as exc:  # noqa: BLE001 — never kill the scheduler
        logger.exception("scheduler: auto_close_expired_exchanges failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_exchange_reminders() -> None:
    """24h and 2h handoff reminders (in-app, email, push); sent once each."""
    try:
        async with redis_lock("sched:exchange_reminders", ttl_seconds=600) as acquired:
            if not acquired:
                return
            async with AsyncSessionLocal() as db:
                from app.services.exchange_reminders import send_due_reminders

                sent = await send_due_reminders(db)
        if sent:
            logger.info("scheduler: exchange_reminders sent=%d", sent)
    except Exception as exc:  # noqa: BLE001 — never kill the scheduler
        logger.exception("scheduler: exchange_reminders failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_goodnight_sweep() -> None:
    """End Goodnight calls whose timer and goodbye minute are over."""
    try:
        if not await _any_open_goodnight_call():
            return
        async with redis_lock("sched:goodnight_sweep", ttl_seconds=55) as acquired:
            if not acquired:
                return
            async with AsyncSessionLocal() as db:
                from app.services.call_windows import end_due_goodnight_calls

                ended = await end_due_goodnight_calls(db)
        if ended:
            logger.info("scheduler: goodnight_sweep ended=%d", ended)
    except Exception as exc:  # noqa: BLE001 — never kill the scheduler
        logger.exception("scheduler: goodnight_sweep failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_alert_evaluator_tick() -> None:
    """Wave 6 Phase C: evaluate all enabled AlertRules every 5 minutes.

    The evaluator opens its own session internally; we just log results
    and swallow exceptions so APScheduler continues scheduling future
    runs even if the alert system is temporarily broken.
    """
    try:
        from app.services.alert_evaluator import run_alert_evaluator
        summary = await run_alert_evaluator()
        if summary.get("transitions", 0) > 0 or summary.get("errors"):
            logger.info("scheduler: alert_evaluator result=%s", summary)
    except Exception as exc:  # noqa: BLE001
        logger.exception("scheduler: alert_evaluator failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_email_outbox_dispatcher() -> None:
    """Reliability batch 1: drain the email_outbox spillover queue.

    Critical emails (invitations, security alerts, ARIA interventions) that
    exhausted EmailService's in-process retries land in email_outbox; this
    tick re-sends them with exponential backoff and dead-letters after 5
    attempts. Rows are claimed FOR UPDATE SKIP LOCKED, so the redis_lock is
    only a duplicate-work optimization, not a correctness requirement.
    """
    try:
        async with redis_lock("sched:email_outbox", ttl_seconds=110) as acquired:
            if not acquired:
                return
            from app.services.email_outbox_dispatcher import dispatch_pending_emails
            async with AsyncSessionLocal() as db:
                try:
                    await dispatch_pending_emails(db)
                except Exception:
                    await db.rollback()
                    raise
    except Exception as exc:  # noqa: BLE001 — never kill the scheduler
        logger.exception("scheduler: email_outbox_dispatcher failed: %s", exc)
        sentry_sdk.capture_exception(exc)


async def _run_daily_room_cleanup() -> None:
    """
    Scheduled wrapper around cleanup_abandoned_sessions.

    Opens a fresh AsyncSessionLocal() per tick (the scheduler has no
    request context). Any exception is logged + reported to Sentry; we
    never re-raise so APScheduler keeps scheduling future runs.
    """
    try:
        # Second host (overlapping deploy, scale-out) must not sweep the same
        # sessions and run their post-call ARIA analysis twice.
        async with redis_lock("sched:daily_room_cleanup", ttl_seconds=600) as acquired:
            if not acquired:
                return
            async with AsyncSessionLocal() as db:
                try:
                    summary = await cleanup_abandoned_sessions(db)
                except Exception:
                    await db.rollback()
                    raise
        # cleanup_abandoned_sessions already logs — only log here at DEBUG
        # so we don't double up in normal conditions.
        logger.debug("scheduler: daily_room_cleanup result=%s", summary)
    except Exception as exc:  # noqa: BLE001 — never kill the scheduler
        logger.exception("scheduler: daily_room_cleanup failed: %s", exc)
        sentry_sdk.capture_exception(exc)


_leader_lock_file = None  # open file holding the per-host scheduler lock


def _acquire_host_leadership() -> bool:
    """Elect one scheduler per host among the uvicorn worker processes.

    Every worker used to run every job, doubling the Redis lock traffic
    (~2.5M Upstash commands/month while idle). An exclusive, non-blocking
    flock on a local file picks one worker; the lock is released by the OS if
    that process exits, so its replacement takes over on startup. The Redis
    locks inside each job still guard against a second host (overlapping
    deploys, scaling).
    """
    global _leader_lock_file
    path = settings.SCHEDULER_LOCK_FILE or "/tmp/commonground-scheduler.lock"
    try:
        import fcntl
    except ImportError:  # non-POSIX: no election, keep old behaviour
        return True
    try:
        f = open(path, "a+")
        fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return False
    _leader_lock_file = f
    return True


def start_scheduler(app) -> Optional[AsyncIOScheduler]:  # noqa: ARG001 — FastAPI app kept for symmetry
    """
    Start the process-wide AsyncIOScheduler and register jobs.

    Called from FastAPI lifespan startup. Idempotent: calling twice is a
    no-op (returns the existing scheduler). Only one worker process per host
    runs it (see _acquire_host_leadership); the others return None.
    """
    global _scheduler

    if _scheduler is not None and _scheduler.running:
        logger.debug("scheduler: already running, skipping start")
        return _scheduler

    if not _acquire_host_leadership():
        logger.info("scheduler: another worker on this host runs the jobs; not starting here")
        return None

    interval_min = _interval_minutes()

    # misfire_grace_time: APScheduler's default is 1 second. A run that wakes
    # up more than 1s late (the event loop was busy with a PDF render, a sync
    # SDK call, a slow request) is silently skipped, so a daily job could miss
    # its whole day. Interval jobs get 5 minutes, the daily crons an hour.
    _scheduler = AsyncIOScheduler(
        timezone="UTC",
        job_defaults={"misfire_grace_time": INTERVAL_GRACE_SECONDS},
    )
    _scheduler.add_job(
        _run_daily_room_cleanup,
        trigger=IntervalTrigger(minutes=interval_min),
        id="daily_room_cleanup",
        name="KidComs abandoned-session sweeper",
        replace_existing=True,
        # Coalesce missed runs and allow only one concurrent instance so
        # a slow sweep can't pile up ticks when the server is busy.
        coalesce=True,
        max_instances=1,
    )
    # Wave 2 B9: daily roll-forward of recurring custody exchanges + obligations.
    # Runs at 03:00 UTC — off-peak, idempotent.
    _scheduler.add_job(
        _run_schedule_roller,
        trigger=CronTrigger(hour=3, minute=0),
        id="schedule_roller",
        name="Recurring exchange/obligation roller",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
        misfire_grace_time=DAILY_GRACE_SECONDS,
    )
    # Wave 3 C12: ARIA session-memory TTL cleanup. Runs daily at 03:30 UTC.
    _scheduler.add_job(
        _run_aria_memory_cleanup,
        trigger=CronTrigger(hour=3, minute=30),
        id="aria_memory_cleanup",
        name="ARIA session-memory 90-day TTL purge",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
        misfire_grace_time=DAILY_GRACE_SECONDS,
    )
    # Data retention: purge children's data past its retention period and
    # finalise account deletions. Runs nightly at 04:30 UTC.
    _scheduler.add_job(
        _run_retention,
        trigger=CronTrigger(hour=4, minute=30),
        id="data_retention",
        name="Nightly data retention (child data, recordings, supervised visits, audit/event logs, deleted accounts)",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
        misfire_grace_time=DAILY_GRACE_SECONDS,
    )
    # Wave 3 C15: birthday event generator. Runs daily at 04:00 UTC.
    _scheduler.add_job(
        _run_birthday_event_generator,
        trigger=CronTrigger(hour=4, minute=0),
        id="birthday_event_generator",
        name="Upcoming-birthday calendar event generator",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
        misfire_grace_time=DAILY_GRACE_SECONDS,
    )
    # Court-ready custody tracking: auto-close expired exchange windows
    # every 5 minutes so missed/incomplete handoffs get a final outcome
    # quickly. Idempotent — already-closed rows are skipped.
    _scheduler.add_job(
        _run_auto_close_expired_exchanges,
        trigger=IntervalTrigger(minutes=5),
        id="auto_close_expired_exchanges",
        name="Custody exchange window auto-closer",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    # Supervised visits: pause/end calls whose monitoring audio stopped.
    _scheduler.add_job(
        _run_supervision_watchdog,
        trigger=IntervalTrigger(seconds=20),
        id="supervision_watchdog",
        name="Call monitoring watchdog (supervised visits + call monitor)",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    # Handoff reminders 24h and 2h ahead — every 15 min, sent once each
    # (tracked on the instance, not in Redis).
    _scheduler.add_job(
        _run_exchange_reminders,
        trigger=IntervalTrigger(minutes=15),
        id="exchange_reminders",
        name="24h custody exchange reminders",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    # Goodnight calls: end any past their deadline (the room is deleted,
    # which removes everyone). Every minute.
    _scheduler.add_job(
        _run_goodnight_sweep,
        trigger=IntervalTrigger(minutes=1),
        id="goodnight_sweep",
        name="KidSpace Goodnight call deadline sweep",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    # Reliability batch 1: email outbox spillover dispatcher — every 2
    # minutes, re-send critical emails that exhausted in-process retries.
    _scheduler.add_job(
        _run_email_outbox_dispatcher,
        trigger=IntervalTrigger(minutes=2),
        id="email_outbox_dispatcher",
        name="Critical email outbox dispatcher",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    # Wave 6 Phase C: alert rule evaluator — every 5 minutes, evaluate every
    # enabled AlertRule and fire notifications on state transitions.
    _scheduler.add_job(
        _run_alert_evaluator_tick,
        trigger=IntervalTrigger(minutes=5),
        id="alert_evaluator",
        name="Superadmin alert rule evaluator",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    # Weekly ARIA digest for parents: hourly at :05; a family is due on Sunday
    # from 6pm in its own time zone and is sent once per ISO week.
    _scheduler.add_job(
        _run_aria_weekly_digest,
        trigger=CronTrigger(minute=5),
        id="aria_weekly_digest",
        name="Weekly ARIA digest for parents (Sunday 6pm family time)",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    _scheduler.start()
    logger.info(
        "scheduler: started (daily_room_cleanup every %d min, "
        "abandon threshold=%d min; schedule_roller daily @ 03:00 UTC)",
        interval_min,
        int(getattr(settings, "DAILY_ROOM_ABANDON_THRESHOLD_MIN", 60)),
    )
    return _scheduler


def stop_scheduler() -> None:
    """
    Shut the scheduler down on FastAPI lifespan exit.

    Uses `wait=False` so shutdown does not block on an in-flight sweep —
    the DB session opened by the job is self-contained and will be closed
    when the coroutine unwinds.
    """
    global _scheduler
    if _scheduler is None:
        return
    try:
        if _scheduler.running:
            _scheduler.shutdown(wait=False)
            logger.info("scheduler: stopped")
    except Exception as exc:  # noqa: BLE001
        logger.warning("scheduler: error during shutdown: %s", exc)
    finally:
        _scheduler = None
