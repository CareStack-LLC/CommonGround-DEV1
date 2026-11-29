"""Private calendar feed reset, and the per-child view of custody days."""

from datetime import date, timedelta

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import schedule_v2
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.agreement import Agreement
from app.models.child import Child
from app.models.custody_day_record import CustodyDayRecord, DeterminationMethod
from app.services.schedule_engine import ScheduleRules
from app.services.schedule_engine import sync as schedule_sync

TZ = "America/New_York"


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b, x = make_user("a"), make_user("b"), make_user("x")
    fam = make_family(a, b)
    fam.timezone = TZ
    k1 = Child(id=new_id(), family_file_id=fam.id, first_name="K", last_name="T",
               date_of_birth=date(2018, 1, 1), status="active")
    k2 = Child(id=new_id(), family_file_id=fam.id, first_name="L", last_name="T",
               date_of_birth=date(2020, 1, 1), status="active")
    ag = Agreement(id=new_id(), family_file_id=fam.id, title="SCA", status="active")
    db.add_all([a, b, x, fam, k1, k2, ag])
    await db.commit()

    today = date.today()
    anchor = today - timedelta(days=28 + today.weekday())
    rules = ScheduleRules(pattern="week_on_week_off", anchor_date=anchor, timezone=TZ)
    await schedule_sync.materialize(db, fam, ag, rules, [k1.id, k2.id], a.id,
                                    start=anchor, end=today + timedelta(days=28))
    await db.commit()

    api = FastAPI()
    api.include_router(schedule_v2.router, prefix="/s")

    async def _db():
        yield db

    who = {"user": a}
    api.dependency_overrides[get_db] = _db
    api.dependency_overrides[get_current_user] = lambda: who["user"]
    client = AsyncClient(transport=ASGITransport(app=api), base_url="http://t")
    yield {"db": db, "a": a, "b": b, "x": x, "fam": fam, "k1": k1, "k2": k2,
           "anchor": anchor, "c": client, "who": who}
    await client.aclose()
    await db.close()
    await engine.dispose()


def _token(url: str) -> str:
    return url.rsplit("/", 1)[1]


@pytest.mark.asyncio
async def test_rotate_calendar_feed_invalidates_old_link(ctx):
    c, fam = ctx["c"], ctx["fam"]
    r = await c.get(f"/s/family-files/{fam.id}/calendar-feed")
    assert r.status_code == 200 and r.json()["rotated_at"] is None
    old = _token(r.json()["url"])
    # Links issued before rotation existed are generation 0 and still work.
    assert old == schedule_v2.make_feed_token(ctx["a"].id, fam.id) + ".ics"
    assert (await c.get(f"/s/ics/{old}")).status_code == 200

    b_link = schedule_v2.make_feed_token(ctx["b"].id, fam.id) + ".ics"

    r = await c.post(f"/s/family-files/{fam.id}/calendar-feed/rotate")
    assert r.status_code == 200 and r.json()["rotated_at"]
    new = _token(r.json()["url"])
    assert new != old
    assert (await c.get(f"/s/ics/{old}")).status_code == 404
    assert (await c.get(f"/s/ics/{new}")).status_code == 200
    # The GET now hands out the new link.
    assert _token((await c.get(f"/s/family-files/{fam.id}/calendar-feed")).json()["url"]) == new

    # Rotating again retires the second link too.
    newer = _token((await c.post(f"/s/family-files/{fam.id}/calendar-feed/rotate")).json()["url"])
    assert newer not in (old, new)
    assert (await c.get(f"/s/ics/{new}")).status_code == 404
    assert (await c.get(f"/s/ics/{newer}")).status_code == 200

    # The other parent's link is untouched.
    assert (await c.get(f"/s/ics/{b_link}")).status_code == 200


@pytest.mark.asyncio
async def test_rotate_calendar_feed_requires_family_parent(ctx):
    ctx["who"]["user"] = ctx["x"]
    r = await ctx["c"].post(f"/s/family-files/{ctx['fam'].id}/calendar-feed/rotate")
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_custody_days_per_child_applies_manual_overrides(ctx):
    c, db, fam, anchor = ctx["c"], ctx["db"], ctx["fam"], ctx["anchor"]
    params = {"start": str(anchor), "end": str(anchor + timedelta(days=14))}
    base = (await c.get(f"/s/family-files/{fam.id}/custody-days", params=params)).json()
    day = anchor + timedelta(days=2)
    planned = next(d for d in base["days"] if d["day"] == str(day))["planned_parent_id"]
    other = ctx["b"].id if planned == ctx["a"].id else ctx["a"].id
    db.add(CustodyDayRecord(family_file_id=fam.id, child_id=ctx["k1"].id, record_date=day,
                            custodial_parent_id=other,
                            determination_method=DeterminationMethod.MANUAL_OVERRIDE.value))
    await db.commit()

    r = await c.get(f"/s/family-files/{fam.id}/custody-days", params={**params, "child_id": ctx["k1"].id})
    assert r.status_code == 200, r.text
    d = next(d for d in r.json()["days"] if d["day"] == str(day))
    assert d["actual_parent_id"] == other and d["method"] == "manual_override"
    assert d["planned_parent_id"] == planned

    # The sibling's days are unaffected.
    r = await c.get(f"/s/family-files/{fam.id}/custody-days", params={**params, "child_id": ctx["k2"].id})
    d = next(d for d in r.json()["days"] if d["day"] == str(day))
    assert d["actual_parent_id"] == planned

    # A child from another family is refused.
    r = await c.get(f"/s/family-files/{fam.id}/custody-days", params={**params, "child_id": new_id()})
    assert r.status_code == 404
