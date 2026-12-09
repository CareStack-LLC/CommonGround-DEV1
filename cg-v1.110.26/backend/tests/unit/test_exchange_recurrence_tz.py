"""Recurring custody exchanges are generated in the family's LOCAL time.

Regression: recurrence used the UTC weekday and a fixed UTC hour, so a
Wednesday 7:30 PM handoff in Los Angeles (03:30 UTC Thursday) was generated on
Tuesdays, and every handoff moved an hour at DST changes.
"""

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from app.services.custody_exchange import recurrence_occurrences

LA = "America/Los_Angeles"
NY = "America/New_York"


def utc(local: datetime, tz: str) -> datetime:
    return local.replace(tzinfo=ZoneInfo(tz)).astimezone(timezone.utc).replace(tzinfo=None)


def local(dt: datetime, tz: str) -> datetime:
    return dt.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(tz)).replace(tzinfo=None)


def test_weekly_evening_handoff_stays_on_local_weekday():
    anchor = utc(datetime(2026, 12, 16, 19, 30), LA)  # Wednesday 7:30 PM PT
    occ = recurrence_occurrences(anchor, "weekly", [3], None, LA, anchor, utc(datetime(2027, 2, 10, 23, 0), LA))
    assert len(occ) == 9
    for at in occ:
        lt = local(at, LA)
        assert lt.weekday() == 2 and (lt.hour, lt.minute) == (19, 30)


def test_dst_start_keeps_wall_clock_time():
    for tz in (LA, NY):
        anchor = utc(datetime(2027, 3, 5, 18, 0), tz)
        occ = recurrence_occurrences(anchor, "weekly", [5], None, tz, anchor, utc(datetime(2027, 3, 27), tz))
        assert [local(a, tz) for a in occ] == [datetime(2027, 3, d, 18, 0) for d in (5, 12, 19, 26)]
        # and the UTC offset really changed across the boundary
        assert occ[1].hour != occ[2].hour


def test_biweekly_and_exceptions_and_monthly():
    anchor = utc(datetime(2026, 12, 11, 18, 0), LA)  # Friday
    end = utc(datetime(2027, 2, 28), LA)
    bi = [local(a, LA).date().isoformat() for a in recurrence_occurrences(anchor, "biweekly", None, ["2027-01-08"], LA, anchor, end)]
    assert bi == ["2026-12-11", "2026-12-25", "2027-01-22", "2027-02-05", "2027-02-19"]
    mo = [local(a, LA).date().isoformat() for a in recurrence_occurrences(anchor, "monthly", None, None, LA, anchor, end)]
    assert mo == ["2026-12-11", "2027-01-11", "2027-02-11"]


def test_nothing_before_anchor_or_window():
    anchor = utc(datetime(2027, 1, 1, 9, 0), NY)
    occ = recurrence_occurrences(anchor, "weekly", [1, 3, 5], None, NY, utc(datetime(2026, 12, 1), NY), utc(datetime(2027, 1, 8, 23), NY))
    assert [local(a, NY).date().isoformat() for a in occ] == ["2027-01-01", "2027-01-04", "2027-01-06", "2027-01-08"]
    assert recurrence_occurrences(anchor, "custom", None, None, NY, anchor, utc(datetime(2027, 2, 1), NY)) == []


# --- DB-level: creation, the nightly roller and legacy agreement activation ---

from datetime import date, timedelta  # noqa: E402

import pytest  # noqa: E402
import pytest_asyncio  # noqa: E402
from sqlalchemy import select  # noqa: E402

from tests.security._fixtures import make_family, make_session, make_user, new_id  # noqa: E402

from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance  # noqa: E402


@pytest_asyncio.fixture
async def db():
    engine, session = await make_session()
    yield session
    await session.close()
    await engine.dispose()


async def _family(db, tz=LA):
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    fam.timezone = tz
    db.add_all([a, b, fam])
    await db.commit()
    return a, b, fam


@pytest.mark.asyncio
async def test_roller_uses_local_time_and_cancels_wrong_day_instances(db):
    from app.services.schedule_roller import _generate_exchange_instances

    a, b, fam = await _family(db)
    now_local = local(datetime.utcnow(), LA)
    first_wed = (now_local + timedelta(days=(2 - now_local.weekday()) % 7 or 7)).date()
    anchor = utc(datetime.combine(first_wed, datetime.min.time()).replace(hour=19, minute=30), LA)
    ex = CustodyExchange(id=new_id(), family_file_id=fam.id, created_by=a.id, exchange_type="both",
                         from_parent_id=a.id, to_parent_id=b.id, scheduled_time=anchor,
                         is_recurring=True, recurrence_pattern="weekly", recurrence_days=[3],
                         status="active", child_ids=[])
    # An instance the old UTC logic produced: the Tuesday before, 7:30 PM PT.
    wrong = CustodyExchangeInstance(id=new_id(), exchange_id=ex.id, status="scheduled",
                                    scheduled_time=anchor + timedelta(days=6))
    db.add_all([ex, wrong])
    await db.commit()

    created = await _generate_exchange_instances(db, ex, datetime.utcnow() + timedelta(days=56))
    await db.commit()
    rows = (await db.execute(select(CustodyExchangeInstance).where(
        CustodyExchangeInstance.exchange_id == ex.id))).scalars().all()
    live = [r for r in rows if r.status == "scheduled"]
    assert created >= 7 and len(live) == created
    assert all(local(r.scheduled_time, LA).weekday() == 2 for r in live)
    assert all(r.window_end is not None for r in live)  # auto-close can see them
    assert next(r for r in rows if r.id == wrong.id).status == "cancelled"
    # idempotent
    assert await _generate_exchange_instances(db, ex, datetime.utcnow() + timedelta(days=56)) == 0


@pytest.mark.asyncio
async def test_create_exchange_generates_local_weekday(db):
    from app.services.custody_exchange import CustodyExchangeService

    a, b, fam = await _family(db, NY)
    anchor = utc(datetime(2030, 1, 4, 20, 0), NY)  # Friday 8 PM ET = Sat 01:00 UTC
    ex = await CustodyExchangeService.create_exchange(
        db=db, case_id=fam.id, created_by=a.id, exchange_type="both", scheduled_time=anchor,
        from_parent_id=a.id, to_parent_id=b.id, is_recurring=True, recurrence_pattern="weekly",
        recurrence_days=[5],
    )
    times = sorted(local(i.scheduled_time, NY) for i in ex.instances)
    assert len(times) == 9
    assert all(t.weekday() == 4 and t.hour == 20 for t in times)


@pytest.mark.asyncio
async def test_legacy_activation_uses_family_local_time(db):
    """flags OFF: '6:00 PM' in the agreement is 6 PM in the family's zone, not 18:00 UTC."""
    from app.models.agreement import Agreement, AgreementSection
    from app.models.child import Child
    from app.services.agreement_activation import AgreementActivationService

    a, b, fam = await _family(db, LA)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="Kid", last_name="T",
                  date_of_birth=date(2017, 3, 1), status="active")
    ag = Agreement(id=new_id(), family_file_id=fam.id, title="SCA", status="active",
                   agreement_version="v2_standard")
    sec = AgreementSection(
        id=new_id(), agreement_id=ag.id, section_number="3", section_title="Parenting Time",
        section_type="parenting_time", content="", display_order=3,
        structured_data={"schedule_pattern": "every_other_weekend", "transition_day": "friday",
                         "transition_time": "6:00 PM", "primary_residence": "parent_a"},
    )
    db.add_all([child, ag, sec])
    await db.commit()
    svc = AgreementActivationService(db)
    parenting = await svc._extract_parenting_time(ag)
    exchanges = await svc._create_custody_exchanges(fam, ag, parenting, None, [child.id], a.id)
    await db.flush()
    by_title = {e.title: e for e in exchanges}
    fri = by_title["Weekend Pickup (Friday)"]
    assert fri.recurrence_days == [5]
    insts = (await db.execute(select(CustodyExchangeInstance).where(
        CustodyExchangeInstance.exchange_id.in_([e.id for e in exchanges])))).scalars().all()
    assert insts
    for i in insts:
        lt = local(i.scheduled_time, LA)
        assert (lt.hour, lt.minute) == (18, 0)
        assert lt.weekday() in (4, 6)
