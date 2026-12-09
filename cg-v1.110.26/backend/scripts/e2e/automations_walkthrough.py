"""Background-automation walkthrough against a LOCAL stack.

Runs every scheduled job for real against a seeded local Postgres DB, checks
the effect in the DB, runs each a second time (idempotency) and checks the
scheduler wrappers survive Redis being down.

    # local DB seeded with scripts.dev.seed_local_family, server on :8404
    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_core_auto \
    REDIS_URL=redis://127.0.0.1:1 API=http://localhost:8404 \
        python -m scripts.e2e.automations_walkthrough

Exchanges are created through the real API (so the creation path's instances
are what the roller extends); everything else is seeded directly. Refuses to
run unless DATABASE_URL points at localhost. Exits 1 on any failed check.
"""

from __future__ import annotations

import asyncio
import os
import sys
import uuid
from datetime import date, datetime, timedelta
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

url = os.environ.get("DATABASE_URL", "")
if urlparse(url.replace("+asyncpg", "")).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: DATABASE_URL must point at localhost.")

import httpx  # noqa: E402
from sqlalchemy import delete, func, select  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_refresh_token  # noqa: E402
from app.models.child import Child  # noqa: E402
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance  # noqa: E402
from app.models.email_outbox import EmailOutbox  # noqa: E402
from app.models.family_file import FamilyFile  # noqa: E402
from app.models.notification import Notification  # noqa: E402
from app.models.schedule import ScheduleEvent  # noqa: E402
from app.models.user import User  # noqa: E402

API = os.environ.get("API", "http://localhost:8404")


def safety_event(fam: FamilyFile, created_at: datetime, **kw):
    from app.models.circle_message import ChatSafetyEvent

    return ChatSafetyEvent(
        id=str(uuid.uuid4()), family_file_id=fam.id, channel="circle", sender_type="circle_contact",
        sender_id=str(uuid.uuid4()), sender_name="Walkthrough", category="insult", severity="mild",
        action_taken="blocked", created_at=created_at, **kw,
    )
FAILURES: list[str] = []


def check(cond: bool, label: str) -> None:
    print(("  ok   " if cond else "  FAIL ") + label)
    if not cond:
        FAILURES.append(label)


async def family() -> tuple[FamilyFile, list[Child]]:
    async with AsyncSessionLocal() as db:
        a = (await db.execute(select(User).where(User.email == "alex.local@example.test"))).scalar_one()
        fam = (await db.execute(select(FamilyFile).where(FamilyFile.parent_a_id == a.id))).scalar_one()
        kids = (await db.execute(select(Child).where(Child.family_file_id == fam.id))).scalars().all()
        return fam, list(kids)


async def api_token(user_id: str) -> str:
    async with httpx.AsyncClient(base_url=API, timeout=30) as c:
        r = await c.post("/api/v1/auth/refresh",
                         json={"refresh_token": create_refresh_token({"sub": user_id})})
        r.raise_for_status()
        return r.json()["access_token"]


async def create_exchange(token: str, fam: FamilyFile, kids: list[Child], **kw) -> str:
    body = {
        "case_id": fam.id, "exchange_type": "pickup", "from_parent_id": fam.parent_a_id,
        "to_parent_id": fam.parent_b_id, "child_ids": [k.id for k in kids],
        "location": "Library", **kw,
    }
    async with httpx.AsyncClient(base_url=API, timeout=30) as c:
        r = await c.post("/api/v1/exchanges/", json=body, headers={"Authorization": f"Bearer {token}"})
        if r.status_code != 201:
            raise RuntimeError(f"create exchange {r.status_code}: {r.text[:300]}")
        return r.json()["id"]


async def instances(exchange_id: str) -> list[CustodyExchangeInstance]:
    async with AsyncSessionLocal() as db:
        return list((await db.execute(
            select(CustodyExchangeInstance).where(CustodyExchangeInstance.exchange_id == exchange_id)
            .order_by(CustodyExchangeInstance.scheduled_time)
        )).scalars().all())


# ---------------------------------------------------------------------------


async def roller(fam, kids, token) -> None:
    print("\n== schedule_roller (recurring exchanges roll forward) ==")
    from app.services.schedule_roller import run_schedule_roller

    now = datetime.utcnow()
    # Anchor two days ago at 17:00 UTC, so the next weekly/biweekly
    # occurrences fall well inside the horizon.
    anchor = (now - timedelta(days=2)).replace(hour=17, minute=0, second=0, microsecond=0)
    app_wd = (anchor.weekday() + 1) % 7  # app convention 0=Sun

    ids = {}
    for pattern, days in (("weekly", [app_wd]), ("biweekly", [app_wd]), ("monthly", None)):
        ids[pattern] = await create_exchange(
            token, fam, kids, scheduled_time=anchor.isoformat() + "Z", is_recurring=True,
            recurrence_pattern=pattern, recurrence_days=days, title=f"walkthrough {pattern}",
        )
    before = {p: await instances(i) for p, i in ids.items()}
    # Simulate "8 weeks later": drop the last 3 weeks of future instances the
    # creation path made, so the roller has real work to do.
    cut = now + timedelta(days=35)
    async with AsyncSessionLocal() as db:
        await db.execute(delete(CustodyExchangeInstance).where(
            CustodyExchangeInstance.exchange_id.in_(list(ids.values())),
            CustodyExchangeInstance.scheduled_time > cut))
        await db.commit()

    async with AsyncSessionLocal() as db:
        first = await run_schedule_roller(db)
    print("  run 1:", {k: v for k, v in first.items() if k != "errors"}, first["errors"])
    after = {p: await instances(i) for p, i in ids.items()}
    async with AsyncSessionLocal() as db:
        second = await run_schedule_roller(db)
    check(second["exchange_instances_created"] == 0 and not second["errors"],
          f"roller run 2 creates nothing (idempotent): {second['exchange_instances_created']}")
    check(not first["errors"], "roller run 1 has no errors")

    for pattern, rows in after.items():
        dates = [r.scheduled_time for r in rows]
        check(len(dates) == len({d.date() for d in dates}), f"{pattern}: no two instances on one day")
        check(all(r.window_start and r.window_end for r in rows), f"{pattern}: every instance has a check-in window")
        check(all(d.hour == 17 and d.minute == 0 for d in dates), f"{pattern}: all at the anchor time")
        made = {d.date() for d in (r.scheduled_time for r in before[pattern])}
        future = [d for d in dates if d > cut]
        if pattern == "weekly":
            check(all((d.date() - anchor.date()).days % 7 == 0 for d in dates), "weekly: every 7 days")
            check(len(future) >= 2, f"weekly: rolled forward past day 35 ({len(future)})")
        elif pattern == "biweekly":
            check(all((d.date() - anchor.date()).days % 14 == 0 for d in dates),
                  "biweekly: every 14 days from the anchor (no off-week handoffs)")
            check(len(future) >= 1, f"biweekly: rolled forward past day 35 ({len(future)})")
        else:
            check(all(d.day == anchor.day for d in dates), "monthly: same day of the month")
        # Everything the creation path made in the kept range is still there.
        check({d for d in made if datetime.combine(d, datetime.min.time()) <= cut} <=
              {d.date() for d in dates}, f"{pattern}: creation-path instances kept")
    return ids


async def auto_close(fam, kids, token) -> None:
    print("\n== auto_close_expired_exchanges ==")
    from app.services.custody_exchange import CustodyExchangeService

    async with AsyncSessionLocal() as db:
        ex = CustodyExchange(
            id=str(uuid.uuid4()), family_file_id=fam.id, created_by=fam.parent_a_id,
            exchange_type="pickup", from_parent_id=fam.parent_a_id, to_parent_id=fam.parent_b_id,
            child_ids=[k.id for k in kids], scheduled_time=datetime.utcnow() - timedelta(hours=3),
            is_recurring=False, status="active", title="walkthrough past one-off",
        )
        db.add(ex)
        await db.flush()
        past = datetime.utcnow() - timedelta(hours=3)
        inst = CustodyExchangeInstance(id=str(uuid.uuid4()), exchange_id=ex.id, scheduled_time=past,
                                       status="scheduled", window_start=past - timedelta(minutes=30),
                                       window_end=past + timedelta(minutes=30))
        legacy = CustodyExchangeInstance(id=str(uuid.uuid4()), exchange_id=ex.id,
                                         scheduled_time=past - timedelta(days=1), status="scheduled")
        db.add_all([inst, legacy])
        await db.commit()
        inst_id, legacy_id = inst.id, legacy.id
    async with AsyncSessionLocal() as db:
        n1 = await CustodyExchangeService.auto_close_expired_windows(db)
    async with AsyncSessionLocal() as db:
        n2 = await CustodyExchangeService.auto_close_expired_windows(db)
        rows = {r.id: r for r in (await db.execute(select(CustodyExchangeInstance).where(
            CustodyExchangeInstance.id.in_([inst_id, legacy_id])))).scalars().all()}
    check(n1 >= 2, f"run 1 closed the two expired instances (closed={n1})")
    check(n2 == 0, f"run 2 closes nothing (closed={n2})")
    for r in rows.values():
        check(r.status != "scheduled" and r.auto_closed and r.handoff_outcome is not None,
              f"instance {r.id[:8]} -> status={r.status} outcome={r.handoff_outcome}")


async def reminders(fam, kids) -> None:
    print("\n== exchange_reminders (24h / 2h) ==")
    from app.services.exchange_reminders import send_due_reminders

    now = datetime.utcnow()
    async with AsyncSessionLocal() as db:
        ex = CustodyExchange(
            id=str(uuid.uuid4()), family_file_id=fam.id, created_by=fam.parent_a_id,
            exchange_type="pickup", from_parent_id=fam.parent_a_id, to_parent_id=fam.parent_b_id,
            child_ids=[k.id for k in kids], scheduled_time=now + timedelta(hours=20),
            is_recurring=False, status="active", title="walkthrough reminder", location="Library",
        )
        db.add(ex)
        await db.flush()
        t24 = (now + timedelta(hours=20)).replace(second=0, microsecond=0)
        t2 = (now + timedelta(minutes=90)).replace(second=0, microsecond=0)
        db.add_all([
            CustodyExchangeInstance(id=str(uuid.uuid4()), exchange_id=ex.id, scheduled_time=t24, status="scheduled",
                                    window_start=t24 - timedelta(minutes=30), window_end=t24 + timedelta(minutes=30)),
            CustodyExchangeInstance(id=str(uuid.uuid4()), exchange_id=ex.id, scheduled_time=t2, status="scheduled",
                                    window_start=t2 - timedelta(minutes=30), window_end=t2 + timedelta(minutes=30)),
        ])
        await db.commit()
        notes_before = await db.scalar(select(func.count(Notification.id)).where(
            Notification.notification_type == "exchange_reminder"))
    async with AsyncSessionLocal() as db:
        s1 = await send_due_reminders(db)
    async with AsyncSessionLocal() as db:
        s2 = await send_due_reminders(db)
        rows = (await db.execute(select(Notification).where(
            Notification.notification_type == "exchange_reminder").order_by(Notification.created_at))).scalars().all()
    new = rows[notes_before:]
    check(s1 == 4, f"run 1 notified both parents for both handoffs (sent={s1})")
    check(s2 == 0, f"run 2 sends nothing (sent={s2})")
    check({n.title for n in new} == {"Handoff tomorrow", "Handoff in 2 hours"}, "24h and 2h titles")
    local = t2.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(fam.timezone or "America/Los_Angeles"))
    check(any(local.strftime("%-I:%M %p") in n.body for n in new), f"time shown in family zone ({local:%-I:%M %p})")


async def birthdays(fam) -> None:
    print("\n== birthday_event_generator ==")
    from app.services.birthday_events import generate_birthday_events

    tomorrow = datetime.utcnow().date() + timedelta(days=1)
    async with AsyncSessionLocal() as db:
        kid = Child(id=str(uuid.uuid4()), family_file_id=fam.id, first_name="Bday",
                    last_name="Walkthrough", date_of_birth=date(2018, tomorrow.month, min(tomorrow.day, 28)),
                    status="active")
        db.add(kid)
        await db.commit()
    async with AsyncSessionLocal() as db:
        r1 = await generate_birthday_events(db)
    async with AsyncSessionLocal() as db:
        r2 = await generate_birthday_events(db)
        evs = (await db.execute(select(ScheduleEvent).where(
            ScheduleEvent.family_file_id == fam.id, ScheduleEvent.event_type == "birthday"))).scalars().all()
    mine = [e for e in evs if kid.id in (e.child_ids or [])]
    check(r1["created"] >= 1 and not r1["errors"], f"run 1 created events ({r1})")
    check(r2["created"] == 0, f"run 2 creates nothing ({r2})")
    check(len(mine) == 1 and mine[0].title == "Bday's birthday" and mine[0].all_day, "one all-day event for the new child")
    tz = ZoneInfo(fam.timezone or "America/Los_Angeles")
    if mine:
        start_local = mine[0].start_time.replace(tzinfo=ZoneInfo("UTC")).astimezone(tz)
        check(start_local.hour == 0 and start_local.date() == kid.date_of_birth.replace(year=start_local.year),
              f"event starts at local midnight on the birthday ({start_local:%Y-%m-%d %H:%M %Z})")


async def outbox() -> None:
    print("\n== email_outbox_dispatcher ==")
    from app.services import email_outbox_dispatcher as d
    from app.services.email import email_service

    async with AsyncSessionLocal() as db:
        row = EmailOutbox(to_email="parent@example.test", subject="Walkthrough", html_body="<p>x</p>",
                          category="invitation", status="pending", attempts=0,
                          next_attempt_at=datetime.utcnow() - timedelta(minutes=1))
        db.add(row)
        await db.commit()
        rid = row.id

    async def state():
        async with AsyncSessionLocal() as db:
            r = (await db.execute(select(EmailOutbox).where(EmailOutbox.id == rid))).scalar_one()
            return r.status, r.attempts, r.next_attempt_at

    # 1) EMAIL_ENABLED=false: nothing is consumed, nothing dead-letters.
    email_service.enabled = False
    for _ in range(6):
        async with AsyncSessionLocal() as db:
            await d.dispatch_pending_emails(db)
    st = await state()
    check(st[0] == "pending" and st[1] == 0, f"email disabled: row kept pending, attempts untouched ({st[:2]})")

    # 2) Provider failing: retried with backoff, then dead after MAX_ATTEMPTS.
    email_service.enabled = True
    orig = email_service._deliver_once

    async def failing(*a, **k):
        return None, ("provider 400", False)

    email_service._deliver_once = failing
    try:
        backoffs = []
        for i in range(d.MAX_ATTEMPTS):
            async with AsyncSessionLocal() as db:
                await db.execute(EmailOutbox.__table__.update().where(EmailOutbox.id == rid)
                                 .values(next_attempt_at=datetime.utcnow() - timedelta(seconds=1)))
                await db.commit()
                await d.dispatch_pending_emails(db)
            st = await state()
            backoffs.append(st)
        check([b[1] for b in backoffs] == list(range(1, d.MAX_ATTEMPTS + 1)), "one attempt per tick")
        check(backoffs[-2][0] == "pending" and backoffs[-1][0] == "dead", "dead-lettered after 5 attempts")
        gaps = [(b[2] - datetime.utcnow()).total_seconds() / 60 for b in backoffs[:-1]]
        check(all(g2 > g1 for g1, g2 in zip(gaps, gaps[1:])), f"backoff grows ({[round(g) for g in gaps]} min)")

        # 3) A later success sends.
        async def ok(*a, **k):
            return "msg_123", None

        email_service._deliver_once = ok
        async with AsyncSessionLocal() as db:
            row2 = EmailOutbox(to_email="p2@example.test", subject="W2", html_body="x", category="security",
                               status="pending", attempts=2, next_attempt_at=datetime.utcnow())
            db.add(row2)
            await db.commit()
            await d.dispatch_pending_emails(db)
            await db.refresh(row2)
            check(row2.status == "sent" and row2.provider_message_id == "msg_123", "retry succeeds -> sent")
    finally:
        email_service._deliver_once = orig
        email_service.enabled = False


async def digest(fam) -> None:
    print("\n== aria_weekly_digest (Sunday 6pm family time) ==")
    from app.services.aria_digest import send_due_digests

    from sqlalchemy import update

    from app.models.family_aria_settings import FamilyAriaSettings

    async with AsyncSessionLocal() as db:  # re-runnable: forget earlier sends
        await db.execute(update(FamilyAriaSettings).where(FamilyAriaSettings.family_file_id == fam.id)
                         .values(last_digest_week=None))
        await db.execute(delete(Notification).where(Notification.family_file_id == fam.id,
                                                    Notification.title == "Your weekly ARIA summary"))
        await db.commit()
    tz = ZoneInfo(fam.timezone or "America/Los_Angeles")
    today = datetime.now(tz)
    sunday = (today + timedelta(days=(6 - today.weekday()) % 7)).replace(hour=18, minute=5, second=0, microsecond=0)
    sun_utc = sunday.astimezone(ZoneInfo("UTC")).replace(tzinfo=None)
    async with AsyncSessionLocal() as db:
        db.add(safety_event(fam, sun_utc - timedelta(days=1)))
        await db.commit()
    async with AsyncSessionLocal() as db:
        before = await send_due_digests(db, now=sun_utc - timedelta(hours=1))  # 5pm: not due
        s1 = await send_due_digests(db, now=sun_utc)
        s2 = await send_due_digests(db, now=sun_utc + timedelta(hours=1))
        notes = (await db.execute(select(Notification).where(
            Notification.family_file_id == fam.id, Notification.title == "Your weekly ARIA summary"))).scalars().all()
    check(before == 0, "5pm Sunday local: not due yet")
    check(s1 == 2, f"6pm Sunday local: both parents get it (sent={s1})")
    check(s2 == 0, "7pm: not sent twice in one week")
    check(len(notes) == 2 and all("Messages:" in n.body for n in notes), "digest notifications have counts only")


async def retention_and_memory(fam) -> None:
    print("\n== data_retention + aria_memory_cleanup ==")
    from sqlalchemy import text

    from app.services import retention
    from app.services.aria_session_memory import cleanup_old_sessions

    old = datetime.utcnow() - timedelta(days=800)
    async with AsyncSessionLocal() as db:
        from app.models.circle_message import ChatSafetyEvent

        await db.execute(text("DELETE FROM aria_session_memory WHERE family_file_id = :f"), {"f": fam.id})
        await db.execute(delete(ChatSafetyEvent).where(ChatSafetyEvent.family_file_id == fam.id,
                                                       ChatSafetyEvent.sender_name == "Walkthrough"))

        keep = safety_event(fam, datetime.utcnow() - timedelta(days=10))
        doomed = safety_event(fam, old)
        held = safety_event(fam, old, legal_hold=True)
        db.add_all([keep, doomed, held])
        gone_user = User(id=str(uuid.uuid4()), supabase_id=str(uuid.uuid4()), email=f"gone-{uuid.uuid4().hex[:6]}@example.test",
                         first_name="Gone", last_name="User", is_active=False,
                         deleted_at=datetime.utcnow() - timedelta(days=1))
        db.add(gone_user)
        for days in (100, 10):
            await db.execute(text(
                "INSERT INTO aria_session_memory (id, sender_id, recipient_id, family_file_id, session_date) "
                "VALUES (:i, :s, :r, :f, :d)"),
                {"i": str(uuid.uuid4()), "s": fam.parent_a_id, "r": fam.parent_b_id, "f": fam.id,
                 "d": (datetime.utcnow() - timedelta(days=days)).date()})
        await db.commit()
        ids = [keep.id, doomed.id, held.id]
    async with AsyncSessionLocal() as db:
        dry = {r["name"]: r for r in await retention.run_all(db, dry_run=True)}
        r1 = {r["name"]: r for r in await retention.run_all(db)}
        r2 = {r["name"]: r for r in await retention.run_all(db)}
        left = set((await db.execute(select(ChatSafetyEvent.id).where(ChatSafetyEvent.id.in_(ids)))).scalars().all())
        u = (await db.execute(select(User).where(User.id == gone_user.id))).scalar_one()
        m1 = await cleanup_old_sessions(db)
        m2 = await cleanup_old_sessions(db)
        mem_left = await db.scalar(text("SELECT count(*) FROM aria_session_memory WHERE family_file_id = :f"), {"f": fam.id})
    check(dry["chat_safety_events"]["rows"] == 1 and dry["chat_safety_events"]["held"] == 1, "dry run counts 1 doomed, 1 held")
    check(r1["chat_safety_events"]["rows"] == 1 and r2["chat_safety_events"]["rows"] == 0, "run 1 deletes 1, run 2 deletes 0")
    check(left == {keep.id, held.id}, "recent and legal-hold safety events kept")
    check(r1["account_deletions"]["rows"] >= 1 and u.is_deleted and r2["account_deletions"]["rows"] == 0,
          "pending account deletion finalised once")
    errs = {k: v["errors"] for k, v in r1.items() if v["errors"] and k != "export_files"}
    check(not errs, f"no policy errors besides storage (local Supabase absent): {errs}")
    check(m1 >= 1 and m2 == 0 and mem_left == 1, f"ARIA memory: 100-day row purged once, 10-day kept ({m1},{m2},{mem_left})")


async def room_cleanup(fam, kids) -> None:
    print("\n== daily_room_cleanup ==")
    from app.models.kidcoms import KidComsSession
    from app.services.daily_room_cleaner import cleanup_abandoned_sessions

    async with AsyncSessionLocal() as db:
        s = KidComsSession(id=str(uuid.uuid4()), family_file_id=fam.id, child_id=kids[0].id,
                           status="active", daily_room_name=f"walk-{uuid.uuid4().hex[:8]}",
                           initiated_by_id=fam.parent_a_id, initiated_by_type="parent",
                           started_at=datetime.utcnow() - timedelta(hours=3))
        fresh = KidComsSession(id=str(uuid.uuid4()), family_file_id=fam.id, child_id=kids[0].id,
                               status="active", daily_room_name=f"walk-{uuid.uuid4().hex[:8]}",
                               initiated_by_id=fam.parent_a_id, initiated_by_type="parent",
                               started_at=datetime.utcnow() - timedelta(minutes=5))
        db.add_all([s, fresh])
        await db.commit()
    async with AsyncSessionLocal() as db:
        r1 = await cleanup_abandoned_sessions(db)
    async with AsyncSessionLocal() as db:
        r2 = await cleanup_abandoned_sessions(db)
        st = {x.id: x.status for x in (await db.execute(select(KidComsSession).where(
            KidComsSession.id.in_([s.id, fresh.id])))).scalars().all()}
    check(r1["cleaned"] >= 1 and r2["cleaned"] == 0, f"abandoned call closed once ({r1['cleaned']},{r2['cleaned']})")
    check(st[s.id] == "completed" and st[fresh.id] == "active", f"3h-old closed, 5-min-old untouched ({st})")


async def alerts() -> None:
    print("\n== alert_evaluator (every registered metric) ==")
    from app.models.alert_rule import AlertHistory, AlertRule
    from app.services.alert_evaluator import run_alert_evaluator
    from app.services.alert_metric_registry import METRIC_REGISTRY

    async with AsyncSessionLocal() as db:
        await db.execute(delete(AlertHistory))
        await db.execute(delete(AlertRule))
        for path in METRIC_REGISTRY:
            db.add(AlertRule(id=str(uuid.uuid4()), name=f"walk {path}", metric_path=path,
                             comparison="gte", threshold_value=0, notify_push=False, enabled=True))
        await db.commit()
    r1 = await run_alert_evaluator()
    r2 = await run_alert_evaluator()
    async with AsyncSessionLocal() as db:
        rules = (await db.execute(select(AlertRule))).scalars().all()
        hist = await db.scalar(select(func.count(AlertHistory.id)))
    check(not r1["errors"] and r1["evaluated"] == len(METRIC_REGISTRY), f"run 1 evaluated all rules ({r1})")
    bad = [r.metric_path for r in rules if r.last_value is None]
    check(not bad, f"every metric resolved to a value (None: {bad})")
    check(r1["transitions"] == len(METRIC_REGISTRY) and r2["transitions"] == 0 and hist == len(METRIC_REGISTRY),
          f"each rule fired once (history rows={hist}, run 2 transitions={r2['transitions']})")
    async with AsyncSessionLocal() as db:
        await db.execute(delete(AlertHistory))
        await db.execute(delete(AlertRule))
        await db.commit()


async def wrappers_with_dead_redis() -> None:
    print("\n== scheduler wrappers with Redis unreachable ==")
    from app.core import redis_client
    from app.services import scheduler

    redis_client._client, redis_client._initialized = None, False
    from app.core.config import settings

    settings.REDIS_URL = "redis://127.0.0.1:1/0"
    for name in sorted(n for n in dir(scheduler) if n.startswith("_run_")):
        try:
            await getattr(scheduler, name)()
            check(True, f"{name} ran (Redis down)")
        except Exception as exc:  # noqa: BLE001
            check(False, f"{name} raised {exc!r}")


async def main() -> None:
    fam, kids = await family()
    token = await api_token(fam.parent_a_id)
    await roller(fam, kids, token)
    await auto_close(fam, kids, token)
    await reminders(fam, kids)
    await birthdays(fam)
    await outbox()
    await digest(fam)
    await retention_and_memory(fam)
    await room_cleanup(fam, kids)
    await alerts()
    await wrappers_with_dead_redis()
    print(f"\n{len(FAILURES)} failed check(s)")
    for f in FAILURES:
        print("  -", f)
    sys.exit(1 if FAILURES else 0)


if __name__ == "__main__":
    asyncio.run(main())
