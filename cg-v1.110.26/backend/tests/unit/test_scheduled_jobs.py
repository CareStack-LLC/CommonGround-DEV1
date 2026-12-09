"""Background automation: scheduler registration, roller recurrence, outbox
pause, birthday idempotency, email-monitor digest interval."""

from datetime import date, datetime, timedelta

import pytest

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.child import Child
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.email_outbox import EmailOutbox

pytestmark = pytest.mark.asyncio

DAILY = {"schedule_roller", "aria_memory_cleanup", "data_retention", "birthday_event_generator"}


async def test_scheduler_registers_every_job_with_a_misfire_grace(tmp_path, monkeypatch):
    from app.services import scheduler

    monkeypatch.setattr(scheduler.settings, "SCHEDULER_LOCK_FILE", str(tmp_path / "lock"))
    monkeypatch.setattr(scheduler, "_leader_lock_file", None)
    monkeypatch.setattr(scheduler, "_scheduler", None)
    sched = scheduler.start_scheduler(None)
    try:
        jobs = {j.id: j for j in sched.get_jobs()}
        assert {
            "daily_room_cleanup", "auto_close_expired_exchanges", "supervision_watchdog",
            "exchange_reminders", "goodnight_sweep", "email_outbox_dispatcher",
            "alert_evaluator", "aria_weekly_digest",
        } | DAILY <= set(jobs)
        assert str(sched.timezone) == "UTC"
        for jid, job in jobs.items():
            # APScheduler's default of 1s silently skipped late runs.
            assert job.misfire_grace_time >= 300, jid
            assert job.max_instances == 1 and job.coalesce, jid
        for jid in DAILY:
            assert jobs[jid].misfire_grace_time >= 3600, jid
    finally:
        scheduler.stop_scheduler()
        scheduler._leader_lock_file.close()
        monkeypatch.setattr(scheduler, "_leader_lock_file", None)


async def _family_with_exchange(pattern, anchor, days=None):
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    ex = CustodyExchange(
        id=new_id(), family_file_id=fam.id, created_by=a.id, exchange_type="pickup",
        from_parent_id=a.id, to_parent_id=b.id, child_ids=[], pickup_child_ids=[],
        dropoff_child_ids=[], scheduled_time=anchor, is_recurring=True, status="active",
        recurrence_pattern=pattern, recurrence_days=days, notes_visible_to_coparent=True,
    )
    db.add_all([a, b, fam, ex])
    await db.commit()
    return engine, db, ex


async def _instances(db, ex, live_only=False):
    from sqlalchemy import select

    return [
        r.scheduled_time
        for r in (await db.execute(
            select(CustodyExchangeInstance).where(CustodyExchangeInstance.exchange_id == ex.id)
            .order_by(CustodyExchangeInstance.scheduled_time)
        )).scalars().all()
        if not (live_only and r.status == "cancelled")
    ]


@pytest.mark.parametrize("pattern", ["biweekly", "monthly", "weekly"])
async def test_roller_keeps_the_series_cadence(pattern):
    """The roller restarted biweekly series in the current week (a handoff
    every week) and stepped monthly ones by 30 days."""
    from app.services.schedule_roller import roll_custody_exchanges

    anchor = (datetime.utcnow() - timedelta(days=9)).replace(hour=17, minute=0, second=0, microsecond=0)
    app_wd = (anchor.weekday() + 1) % 7
    engine, db, ex = await _family_with_exchange(pattern, anchor, [app_wd] if pattern != "monthly" else None)
    try:
        first = await roll_custody_exchanges(db)
        second = await roll_custody_exchanges(db)
        times = await _instances(db, ex)
        assert first.exchange_instances_created == len(times) > 0
        assert second.exchange_instances_created == 0
        assert all(t > datetime.utcnow() - timedelta(minutes=1) for t in times)
        assert all(t.hour == 17 and t.minute == 0 for t in times)
        step = {"weekly": 7, "biweekly": 14}.get(pattern)
        if step:
            assert all((t.date() - anchor.date()).days % step == 0 for t in times)
        else:
            assert all(t.day == anchor.day for t in times)
        from sqlalchemy import select

        rows = (await db.execute(select(CustodyExchangeInstance))).scalars().all()
        assert all(r.window_start == r.scheduled_time - timedelta(minutes=30) for r in rows)
        assert all(r.window_end == r.scheduled_time + timedelta(minutes=30) for r in rows)
    finally:
        await db.close()
        await engine.dispose()


async def test_roller_does_not_duplicate_a_day_already_covered():
    from app.services.schedule_roller import roll_custody_exchanges

    anchor = (datetime.utcnow() + timedelta(days=1)).replace(hour=17, minute=0, second=0, microsecond=0)
    engine, db, ex = await _family_with_exchange("weekly", anchor, [(anchor.weekday() + 1) % 7])
    try:
        # A stale handoff on the anchor day at the wrong time (single handoffs
        # are moved with override_time, so this can only come from the old
        # generator): it is replaced, never doubled up.
        db.add(CustodyExchangeInstance(id=new_id(), exchange_id=ex.id,
                                       scheduled_time=anchor.replace(hour=18, minute=30), status="scheduled"))
        await db.commit()
        await roll_custody_exchanges(db)
        await roll_custody_exchanges(db)
        times = await _instances(db, ex, live_only=True)
        assert len(times) == len({t.date() for t in times})
    finally:
        await db.close()
        await engine.dispose()


async def test_outbox_is_left_alone_while_email_is_off(monkeypatch):
    from sqlalchemy import select

    import app.services.email as email_mod
    from app.services.email_outbox_dispatcher import dispatch_pending_emails

    monkeypatch.setattr(email_mod.email_service, "enabled", False)
    engine, db = await make_session()
    try:
        row = EmailOutbox(id=new_id(), to_email="x@example.test", subject="s", html_body="b",
                          category="invitation", status="pending", attempts=4,
                          next_attempt_at=datetime.utcnow() - timedelta(minutes=1))
        db.add(row)
        await db.commit()
        for _ in range(3):
            summary = await dispatch_pending_emails(db)
            assert summary["claimed"] == 0 and summary["paused"]
        got = (await db.execute(select(EmailOutbox))).scalar_one()
        assert got.status == "pending" and got.attempts == 4
    finally:
        await db.close()
        await engine.dispose()


async def test_birthday_events_created_once():
    from sqlalchemy import select

    from app.models.schedule import ScheduleEvent
    from app.services.birthday_events import generate_birthday_events

    engine, db = await make_session()
    try:
        a, b = make_user("a"), make_user("b")
        fam = make_family(a, b)
        fam.timezone = "America/New_York"
        soon = datetime.utcnow().date() + timedelta(days=3)
        kid = Child(id=new_id(), family_file_id=fam.id, first_name="Ada", last_name="T",
                    date_of_birth=date(2019, soon.month, min(soon.day, 28)), status="active")
        db.add_all([a, b, fam, kid])
        await db.commit()
        r1 = await generate_birthday_events(db)
        r2 = await generate_birthday_events(db)
        assert r1["created"] == 1 and r2["created"] == 0
        evs = (await db.execute(select(ScheduleEvent))).scalars().all()
        assert len(evs) == 1 and evs[0].child_ids == [kid.id] and evs[0].all_day
        # The family's local day, not the UTC day (which showed a day early).
        from zoneinfo import ZoneInfo

        ny = ZoneInfo("America/New_York")
        bd = date(soon.year, soon.month, min(soon.day, 28))
        local_midnight = datetime(bd.year, bd.month, bd.day, tzinfo=ny)
        assert evs[0].start_time == local_midnight.astimezone(ZoneInfo("UTC")).replace(tzinfo=None)
        assert evs[0].end_time.replace(tzinfo=ZoneInfo("UTC")).astimezone(ny).date() == bd
    finally:
        await db.close()
        await engine.dispose()


async def test_email_monitor_digest_waits_for_its_interval():
    """It used to send a digest on every 5-minute run."""
    from app.models.inbox import EmailDigest
    from app.worker.email_monitor_worker import DIGEST_INTERVAL_HOURS, _should_send_digest

    engine, db = await make_session()
    try:
        assert await _should_send_digest(db) is True
        now = datetime.utcnow()
        db.add(EmailDigest(id=new_id(), period_start=now - timedelta(hours=6), period_end=now,
                           created_at=now - timedelta(minutes=5)))
        await db.commit()
        assert await _should_send_digest(db) is False
        old = EmailDigest(id=new_id(), period_start=now, period_end=now,
                          created_at=now - timedelta(hours=DIGEST_INTERVAL_HOURS + 1))
        await db.execute(EmailDigest.__table__.delete())
        db.add(old)
        await db.commit()
        assert await _should_send_digest(db) is True
    finally:
        await db.close()
        await engine.dispose()
