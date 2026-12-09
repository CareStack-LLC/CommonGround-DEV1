"""Custody tracker v2: every day counted; missed handoffs keep the child where they were."""

from datetime import date, datetime, timedelta

import pytest
import pytest_asyncio
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.agreement import Agreement
from app.models.child import Child
from app.models.custody_day_record import CustodyDayRecord, DeterminationMethod
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.services.schedule_engine import ScheduleRules
from app.services.schedule_engine import sync as schedule_sync
from app.services.schedule_engine import tracker

TZ = "America/Los_Angeles"


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    fam.timezone = TZ
    child = Child(id=new_id(), family_file_id=fam.id, first_name="K", last_name="T",
                  date_of_birth=date(2018, 1, 1), status="active")
    ag = Agreement(id=new_id(), family_file_id=fam.id, title="SCA", status="active")
    db.add_all([a, b, fam, child, ag])
    await db.commit()

    today = date.today()
    anchor = today - timedelta(days=28 + today.weekday())  # a Monday 4+ weeks back
    rules = ScheduleRules(pattern="week_on_week_off", anchor_date=anchor, timezone=TZ)
    # History: these handoffs were created back when they were in the future.
    await schedule_sync.materialize(db, fam, ag, rules, [child.id], a.id,
                                    start=anchor, end=today + timedelta(days=28),
                                    handoffs_from=datetime(2000, 1, 1))
    await db.commit()
    yield {"db": db, "a": a, "b": b, "fam": fam, "child": child, "anchor": anchor, "today": today}
    await db.close()
    await engine.dispose()


async def _instances(db):
    rows = (await db.execute(
        select(CustodyExchangeInstance, CustodyExchange)
        .join(CustodyExchange, CustodyExchange.id == CustodyExchangeInstance.exchange_id)
        .order_by(CustodyExchangeInstance.scheduled_time)
    )).all()
    return rows


@pytest.mark.asyncio
async def test_every_day_has_a_parent_and_split_is_even(ctx):
    views = await tracker.compute_days(ctx["db"], ctx["fam"], ctx["anchor"], ctx["anchor"] + timedelta(days=28))
    assert len(views) == 28 and all(v.planned_parent_id for v in views)
    s = tracker.summarize(views, ctx["a"].id, ctx["b"].id)
    assert s["planned"][ctx["a"].id] == s["planned"][ctx["b"].id] == 14


@pytest.mark.asyncio
async def test_missed_handoff_keeps_child_with_previous_parent(ctx):
    db = ctx["db"]
    past = [(i, s) for i, s in await _instances(db) if i.scheduled_time < datetime.utcnow()]
    assert len(past) >= 3
    first, second, third = past[0], past[1], past[2]
    first[0].status = "completed"
    second[0].status = "missed"  # the switch a week later didn't happen
    await db.commit()

    start = ctx["anchor"]
    views = await tracker.compute_days(db, ctx["fam"], start, start + timedelta(days=28))
    from zoneinfo import ZoneInfo

    def local_day(dt):
        return dt.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(TZ)).date()

    # Handoffs are at 6 PM local, so the night of the handoff day already
    # belongs to the incoming parent; the next handoff's night does not.
    miss_day, next_day = local_day(second[0].scheduled_time), local_day(third[0].scheduled_time)
    after_miss = [v for v in views if miss_day <= v.day < next_day]
    assert after_miss
    for v in after_miss:
        assert v.planned_parent_id == second[1].to_parent_id
        assert v.actual_parent_id == second[1].from_parent_id  # stayed put
        assert v.method == DeterminationMethod.MISSED_EXCHANGE.value


@pytest.mark.asyncio
async def test_future_days_are_planned_only(ctx):
    today = ctx["today"]
    views = await tracker.compute_days(ctx["db"], ctx["fam"], today + timedelta(days=1), today + timedelta(days=14))
    assert all(v.actual_parent_id == v.planned_parent_id for v in views)
    assert all(v.method == DeterminationMethod.SCHEDULED.value for v in views)


@pytest.mark.asyncio
async def test_rebuild_writes_every_day_and_keeps_manual_overrides(ctx):
    db, child = ctx["db"], ctx["child"]
    start = ctx["anchor"]
    manual = CustodyDayRecord(family_file_id=ctx["fam"].id, child_id=child.id, record_date=start + timedelta(days=2),
                              custodial_parent_id=ctx["b"].id,
                              determination_method=DeterminationMethod.MANUAL_OVERRIDE.value)
    db.add(manual)
    await db.commit()

    written = await tracker.rebuild_day_records(db, ctx["fam"], [child.id], start, start + timedelta(days=21))
    await db.commit()
    assert written == 20  # 21 days minus the manual one
    recs = (await db.execute(select(CustodyDayRecord))).scalars().all()
    assert len(recs) == 21
    kept = next(r for r in recs if r.record_date == start + timedelta(days=2))
    assert kept.determination_method == DeterminationMethod.MANUAL_OVERRIDE.value
    assert kept.custodial_parent_id == ctx["b"].id


@pytest.mark.asyncio
async def test_check_in_completion_refreshes_records_when_flagged(ctx):
    from app.services import feature_flags
    from app.services.custody_exchange import CustodyExchangeService

    db = ctx["db"]
    await feature_flags.set_flag(db, ctx["fam"].id, "custody_tracker_v2", True, None)
    inst, series = next((i, s) for i, s in await _instances(db) if i.scheduled_time > datetime.utcnow())
    await CustodyExchangeService.check_in(db, inst.id, series.from_parent_id)
    await CustodyExchangeService.check_in(db, inst.id, series.to_parent_id)
    recs = (await db.execute(select(CustodyDayRecord))).scalars().all()
    assert len(recs) >= 20  # the days around the handoff were (re)built


@pytest.mark.asyncio
async def test_custody_days_endpoint(ctx):
    from fastapi import FastAPI
    from httpx import ASGITransport, AsyncClient

    from app.api.v1.endpoints import schedule_v2
    from app.core.database import get_db
    from app.core.security import get_current_user

    db = ctx["db"]
    api = FastAPI()
    api.include_router(schedule_v2.router, prefix="/s")

    async def _db():
        yield db

    api.dependency_overrides[get_db] = _db
    api.dependency_overrides[get_current_user] = lambda: ctx["a"]
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://t") as c:
        r = await c.get(f"/s/family-files/{ctx['fam'].id}/custody-days",
                        params={"start": str(ctx["anchor"]), "end": str(ctx["anchor"] + timedelta(days=28))})
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["days"]) == 28
    assert sum(body["planned_overnights"].values()) == 28
