"""Swaps that actually change the schedule: request -> approve -> handoffs move."""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import schedule_v2
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.agreement import Agreement
from app.models.child import Child
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.custody_interval import CustodyInterval
from app.services import feature_flags
from app.services.schedule_engine import ScheduleRules
from app.services.schedule_engine import sync as schedule_sync

TZ = "America/Chicago"


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    # Production sessions don't autoflush (app.core.database); with it on, a
    # status change that was never flushed still looked applied here.
    db.sync_session.autoflush = False
    a, b, x = make_user("a"), make_user("b"), make_user("x")
    fam = make_family(a, b)
    fam.timezone = TZ
    child = Child(id=new_id(), family_file_id=fam.id, first_name="K", last_name="T",
                  date_of_birth=date(2019, 4, 4), status="active")
    ag = Agreement(id=new_id(), family_file_id=fam.id, title="SCA", status="active")
    db.add_all([a, b, x, fam, child, ag])
    await db.commit()
    await feature_flags.set_flag(db, fam.id, "schedule_v2", True, None)

    today = date.today()
    monday = today + timedelta(days=(7 - today.weekday()) % 7 or 7)  # next Monday
    rules = ScheduleRules(pattern="week_on_week_off", anchor_date=monday, timezone=TZ)
    schedule_sync.store_rules(ag, rules)
    await schedule_sync.materialize(db, fam, ag, rules, [child.id], a.id,
                                    start=today, end=today + timedelta(days=84))
    await db.commit()

    api = FastAPI()
    api.include_router(schedule_v2.router, prefix="/s")

    async def _db():
        yield db

    who = {"user": a}
    api.dependency_overrides[get_db] = _db
    api.dependency_overrides[get_current_user] = lambda: who["user"]
    client = AsyncClient(transport=ASGITransport(app=api), base_url="http://t")
    # B's first week starts monday + 7; A asks for the Saturday of that week.
    sat = monday + timedelta(days=12)
    yield {"db": db, "a": a, "b": b, "x": x, "fam": fam, "c": client, "who": who, "sat": sat}
    await client.aclose()
    await db.close()
    await engine.dispose()


async def _scheduled(db):
    rows = (await db.execute(
        select(CustodyExchangeInstance, CustodyExchange)
        .join(CustodyExchange, CustodyExchange.id == CustodyExchangeInstance.exchange_id)
        .where(CustodyExchangeInstance.status == "scheduled")
        .order_by(CustodyExchangeInstance.scheduled_time)
    )).all()
    return rows


def _local(dt):
    return dt.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(TZ)).replace(tzinfo=None)


@pytest.mark.asyncio
async def test_approved_swap_moves_handoffs_and_withdrawal_restores(ctx):
    c, db, sat = ctx["c"], ctx["db"], ctx["sat"]
    before = len(await _scheduled(db))
    body = {"start_local": f"{sat}T10:00:00", "end_local": f"{sat + timedelta(days=1)}T17:00:00",
            "with_parent": "me", "reason": "Grandma's 80th birthday"}
    r = await c.post(f"/s/family-files/{ctx['fam'].id}/change-requests", json=body)
    assert r.status_code == 200, r.text
    req_id = r.json()["id"]

    # The requester can't approve their own request.
    assert (await c.post(f"/s/change-requests/{req_id}/respond", json={"approve": True})).status_code == 403

    ctx["who"]["user"] = ctx["b"]
    r = await c.post(f"/s/change-requests/{req_id}/respond", json={"approve": True, "note": "Of course"})
    assert r.status_code == 200 and r.json()["status"] == "approved"

    rows = await _scheduled(db)
    assert len(rows) == before + 2  # handoff into and out of the swap window
    swap_handoffs = [(i, s) for i, s in rows if _local(i.scheduled_time).date() in (sat, sat + timedelta(days=1))
                     and _local(i.scheduled_time).time() in (time(10), time(17))]
    assert len(swap_handoffs) == 2
    into, out = sorted(swap_handoffs, key=lambda r: r[0].scheduled_time)
    assert (into[1].from_parent_id, into[1].to_parent_id) == (ctx["b"].id, ctx["a"].id)
    assert (out[1].from_parent_id, out[1].to_parent_id) == (ctx["a"].id, ctx["b"].id)

    ivs = (await db.execute(select(CustodyInterval).where(CustodyInterval.source == "swap",
                                                          CustodyInterval.status == "active"))).scalars().all()
    assert len(ivs) == 1 and ivs[0].custodial_parent_id == ctx["a"].id

    # Requester withdraws -> the swap handoffs are cancelled again.
    ctx["who"]["user"] = ctx["a"]
    r = await c.post(f"/s/change-requests/{req_id}/cancel")
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    assert len(await _scheduled(db)) == before


@pytest.mark.asyncio
async def test_declined_and_outsider_and_validation(ctx):
    c, sat = ctx["c"], ctx["sat"]
    bad = {"start_local": f"{sat}T10:00:00", "end_local": f"{sat}T09:00:00", "reason": "x"}
    assert (await c.post(f"/s/family-files/{ctx['fam'].id}/change-requests", json=bad)).status_code == 400

    ok = {"start_local": f"{sat}T10:00:00", "end_local": f"{sat}T18:00:00", "reason": "Recital"}
    req_id = (await c.post(f"/s/family-files/{ctx['fam'].id}/change-requests", json=ok)).json()["id"]
    before = len(await _scheduled(ctx["db"]))

    ctx["who"]["user"] = ctx["x"]
    assert (await c.post(f"/s/change-requests/{req_id}/respond", json={"approve": True})).status_code == 404
    assert (await c.get(f"/s/family-files/{ctx['fam'].id}/change-requests")).status_code == 404

    ctx["who"]["user"] = ctx["b"]
    r = await c.post(f"/s/change-requests/{req_id}/respond", json={"approve": False, "note": "Not that day"})
    assert r.json()["status"] == "declined"
    assert len(await _scheduled(ctx["db"])) == before  # nothing moved
    r = await c.post(f"/s/change-requests/{req_id}/respond", json={"approve": True})
    assert r.status_code == 409


@pytest.mark.asyncio
async def test_legacy_swap_endpoints_check_the_family():
    from app.services.event import EventService

    engine, db = await make_session()
    # Production sessions don't autoflush (app.core.database); with it on, a
    # status change that was never flushed still looked applied here.
    db.sync_session.autoflush = False
    a, b, x = make_user("a"), make_user("b"), make_user("x")
    fam = make_family(a, b)
    db.add_all([a, b, x, fam])
    await db.commit()
    with pytest.raises(PermissionError):
        await EventService.create_swap_request(db, x.id, fam.id, date.today(), [], "mine now")
    ev = await EventService.create_swap_request(db, a.id, fam.id, date.today(), [], "trade weekend")
    await db.commit()
    with pytest.raises(PermissionError):
        await EventService.respond_to_swap_request(db, ev.id, x.id, True)
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_calendar_feed(ctx):
    c = ctx["c"]
    r = await c.get(f"/s/family-files/{ctx['fam'].id}/calendar-feed")
    url = r.json()["url"]
    token = url.rsplit("/", 1)[1]
    r = await c.get(f"/s/ics/{token}")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/calendar")
    body = r.text
    assert body.startswith("BEGIN:VCALENDAR") and body.rstrip().endswith("END:VCALENDAR")
    assert body.count("BEGIN:VEVENT") >= 10 and "Handoff:" in body and "Kids with you" in body

    # Tampered token or a parent no longer in the family -> 404
    assert (await c.get(f"/s/ics/{token[:-1]}x.ics")).status_code == 404
    ctx["fam"].parent_b_id = None
    await ctx["db"].commit()
    other = schedule_v2.make_feed_token(ctx["b"].id, ctx["fam"].id)
    assert (await c.get(f"/s/ics/{other}.ics")).status_code == 404
