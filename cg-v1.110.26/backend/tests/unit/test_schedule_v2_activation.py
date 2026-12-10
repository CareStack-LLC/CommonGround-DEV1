"""Agreement activation with the schedule_v2 flag: rules -> intervals + exchanges."""

from collections import Counter
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
import pytest_asyncio
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.agreement import Agreement, AgreementSection
from app.models.child import Child
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.custody_interval import CustodyInterval
from app.services import feature_flags
from app.services.agreement_activation import AgreementActivationService
from app.services.schedule_engine import sync as schedule_sync

TZ = "America/New_York"


async def _build(db, pattern="2-2-3", flag=True):
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    fam.timezone = TZ
    child = Child(id=new_id(), family_file_id=fam.id, first_name="Kid", last_name="T",
                  date_of_birth=date(2017, 3, 1), status="active")
    ag = Agreement(id=new_id(), family_file_id=fam.id, title="SCA", status="active",
                   agreement_version="v2_standard")
    sec = AgreementSection(
        id=new_id(), agreement_id=ag.id, section_number="3", section_title="Parenting Time",
        section_type="parenting_time", content="", display_order=3,
        structured_data={"schedule_pattern": pattern, "transition_day": "Monday",
                         "transition_time": "6:00 PM", "primary_residence": "equal"},
    )
    db.add_all([a, b, fam, child, ag, sec])
    await db.commit()
    # schedule_v2 is on by default; flag=False is an admin turning it off.
    await feature_flags.set_flag(db, fam.id, "schedule_v2", flag, None)
    return a, b, fam, ag


@pytest_asyncio.fixture
async def db():
    engine, session = await make_session()
    yield session
    await session.close()
    await engine.dispose()


def _local(dt):
    return dt.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(TZ))


@pytest.mark.asyncio
async def test_activation_generates_dated_alternating_exchanges(db):
    a, b, fam, ag = await _build(db)
    result = await AgreementActivationService(db).activate_agreement(ag, a.id)
    assert not result.errors, result.errors

    instances = (await db.execute(select(CustodyExchangeInstance))).scalars().all()
    series = {s.id: s for s in (await db.execute(select(CustodyExchange))).scalars().all()}
    assert result.exchanges_created == len(instances)
    # 2-2-3: 6 handoffs per 14 days over 84 days
    assert 34 <= len(instances) <= 38

    dirs = Counter((series[i.exchange_id].from_parent_id, series[i.exchange_id].to_parent_id) for i in instances)
    assert dirs[(a.id, b.id)] and dirs[(b.id, a.id)]
    assert abs(dirs[(a.id, b.id)] - dirs[(b.id, a.id)]) <= 1  # alternates

    for inst in sorted(instances, key=lambda i: i.scheduled_time):
        assert _local(inst.scheduled_time).time() == time(18, 0)
        assert inst.window_start < inst.scheduled_time < inst.window_end
        assert series[inst.exchange_id].is_recurring is False  # legacy roller ignores

    ivs = (await db.execute(select(CustodyInterval).order_by(CustodyInterval.start_at))).scalars().all()
    assert ivs and all(x.end_at == y.start_at for x, y in zip(ivs, ivs[1:]))
    assert {iv.custodial_parent_id for iv in ivs} == {a.id, b.id}

    await db.refresh(ag)
    assert schedule_sync.load_rules(ag).pattern == "2-2-3"


@pytest.mark.asyncio
async def test_materialize_is_idempotent_and_trims_overlap(db):
    a, b, fam, ag = await _build(db, pattern="week_on_week_off")
    await AgreementActivationService(db).activate_agreement(ag, a.id)
    rules = schedule_sync.load_rules(ag)
    before = len((await db.execute(select(CustodyExchangeInstance))).scalars().all())

    # The roller re-running from "tomorrow" must not duplicate anything.
    start = date.today() + timedelta(days=1)
    summary = await schedule_sync.materialize(
        db, fam, ag, rules, [], a.id, start=start, end=start + timedelta(days=84))
    await db.commit()
    after = len((await db.execute(select(CustodyExchangeInstance))).scalars().all())
    assert summary.exchanges_created == after - before
    assert summary.exchanges_existing >= 5

    active = (await db.execute(
        select(CustodyInterval).where(CustodyInterval.status == "active").order_by(CustodyInterval.start_at)
    )).scalars().all()
    for x, y in zip(active, active[1:]):
        assert x.end_at <= y.start_at, "overlapping active intervals"


@pytest.mark.asyncio
async def test_flag_off_keeps_legacy_path(db):
    a, b, fam, ag = await _build(db, flag=False)
    await AgreementActivationService(db).activate_agreement(ag, a.id)
    assert not (await db.execute(select(CustodyInterval))).scalars().all()
    assert schedule_sync.load_rules(ag) is None


@pytest.mark.asyncio
async def test_unsupported_pattern_warns_instead_of_guessing(db):
    a, b, fam, ag = await _build(db, pattern="custom")
    result = await AgreementActivationService(db).activate_agreement(ag, a.id)
    assert result.exchanges_created == 0
    assert any("can't be generated automatically" in w for w in result.warnings)


@pytest.mark.parametrize("raw,expected", [
    ("6:00 PM", time(18, 0)), ("18:30", time(18, 30)), ("6pm", time(18, 0)),
    ("after school", time(15, 0)), ("9:15 am", time(9, 15)),
])
def test_parse_time(raw, expected):
    assert schedule_sync.parse_time(raw)[0] == expected


@pytest.mark.asyncio
async def test_roller_keeps_engine_families_rolling(db):
    from app.services.schedule_roller import roll_schedule_v2

    a, b, fam, ag = await _build(db, pattern="week_on_week_off")
    await AgreementActivationService(db).activate_agreement(ag, a.id)
    first = await roll_schedule_v2(db)
    assert first.exchanges_scanned == 1 and not first.errors
    assert first.exchange_instances_created == 0  # nothing new on the same day

    # An admin turning schedule_v2 off later must not empty the calendar: the
    # schedule was made by the engine (no legacy series to fall back on).
    await feature_flags.set_flag(db, fam.id, "schedule_v2", False, None)
    second = await roll_schedule_v2(db)
    assert second.exchanges_scanned == 1 and not second.errors


@pytest.mark.asyncio
async def test_roller_leaves_legacy_families_with_the_flag_off_alone(db):
    from app.services.schedule_roller import roll_schedule_v2

    a, b, fam, ag = await _build(db, pattern="week_on_week_off", flag=False)
    await AgreementActivationService(db).activate_agreement(ag, a.id)
    summary = await roll_schedule_v2(db)
    assert summary.exchanges_scanned == 0 and not summary.errors
    assert schedule_sync.load_rules(ag) is None


@pytest.mark.asyncio
async def test_preview_and_intervals_endpoints(db):
    from fastapi import FastAPI
    from httpx import ASGITransport, AsyncClient

    from app.api.v1.endpoints import schedule_v2
    from app.core.database import get_db
    from app.core.security import get_current_user

    a, b, fam, ag = await _build(db, pattern="2-2-3")
    outsider = make_user("x")
    db.add(outsider)
    await db.commit()

    app = FastAPI()
    app.include_router(schedule_v2.router, prefix="/s")

    async def _db():
        yield db

    who = {"user": a}
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_current_user] = lambda: who["user"]
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        r = await c.post(f"/s/agreements/{ag.id}/preview", params={"days": 28})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["rules_origin"] == "agreement_section"
        assert body["parent_a_days"] + body["parent_b_days"] == pytest.approx(28, abs=0.1)
        assert all(h["at_local"].endswith("18:00:00") for h in body["handoffs"])

        # "what if" rules from the review screen
        alt = {"pattern": "week_on_week_off", "anchor_date": str(date.today()), "timezone": TZ}
        r = await c.post(f"/s/agreements/{ag.id}/preview", params={"days": 28}, json=alt)
        assert r.json()["rules_origin"] == "request" and len(r.json()["handoffs"]) <= 4

        who["user"] = outsider
        r = await c.post(f"/s/agreements/{ag.id}/preview")
        assert r.status_code == 404

        who["user"] = a
        await feature_flags.set_flag(db, fam.id, "schedule_v2", True, None)
        await AgreementActivationService(db).activate_agreement(ag, a.id)
        today = date.today()
        r = await c.get(f"/s/family-files/{fam.id}/intervals",
                        params={"start": str(today), "end": str(today + timedelta(days=14))})
        assert r.status_code == 200 and len(r.json()) >= 5

        who["user"] = outsider
        r = await c.get(f"/s/family-files/{fam.id}/intervals",
                        params={"start": str(today), "end": str(today + timedelta(days=14))})
        assert r.status_code == 404
