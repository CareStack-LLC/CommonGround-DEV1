"""Custody exchange regressions found in the handoff walkthrough.

- Exchanges made in the web form had no from/to parent, so they could never
  complete (500 from _guard_completion) and nobody got reminders.
- Recurring instances were generated on UTC weekdays at a fixed UTC hour:
  "Friday 5 PM Pacific" became Thursday 5 PM, then 6 PM after DST.
- Children / parents from another family could be put on an exchange, and
  completing it then flipped that family's custody.
- The GPS check-in path never moved the children's current custody.
- A parent could re-check-in (overwriting the court-evidence time/GPS).
- The co-parent's raw GPS coordinates were returned to the other parent.
- Editing an exchange's time left its instance at the old time.
- window-status had no access check; swap-count 500'd (missing imports) and
  had no access check.
- completed_unverified outcomes were missing from compliance "completed".
"""

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.child import Child
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.services.custody_exchange import (
    CheckInNotAllowed,
    CustodyExchangeService,
    ExchangeValidationError,
    _local_occurrences,
)

LAT, LNG = 34.052235, -118.243683
TZ = "America/Los_Angeles"


@pytest_asyncio.fixture
async def fam():
    engine, db = await make_session()
    a, b, x, y = make_user("alex"), make_user("sam"), make_user("olivia"), make_user("pat")
    f = make_family(a, b)
    f.timezone = TZ
    other = make_family(x, y)
    kids = [Child(id=new_id(), family_file_id=f.id, first_name=n, last_name="T",
                  date_of_birth=date(2018, 1, 1), status="active", is_active=True) for n in ("Maya", "Leo")]
    foreign = Child(id=new_id(), family_file_id=other.id, first_name="Zoe", last_name="O",
                    date_of_birth=date(2018, 1, 1), status="active", is_active=True)
    db.add_all([a, b, x, y, f, other, *kids, foreign])
    await db.commit()
    yield SimpleNamespace(db=db, a=a, b=b, x=x, f=f, other=other, kids=kids, foreign=foreign)
    await db.close()
    await engine.dispose()


async def _create(n, **kw):
    args = dict(db=n.db, case_id=n.f.id, created_by=n.a.id, exchange_type="pickup",
                scheduled_time=datetime.utcnow() + timedelta(minutes=5),
                child_ids=[k.id for k in n.kids], location_lat=LAT, location_lng=LNG)
    args.update(kw)
    return await CustodyExchangeService.create_exchange(**args)


async def _instances(n, exchange_id):
    rows = await n.db.execute(
        select(CustodyExchangeInstance).where(CustodyExchangeInstance.exchange_id == exchange_id)
        .order_by(CustodyExchangeInstance.scheduled_time)
    )
    return list(rows.scalars().all())


@pytest.mark.asyncio
async def test_web_form_exchange_gets_parents_and_completes(fam):
    ex = await _create(fam)  # like the web form: no from/to parent
    assert (ex.from_parent_id, ex.to_parent_id) == (fam.b.id, fam.a.id)  # Alex picks up
    (inst,) = await _instances(fam, ex.id)
    await CustodyExchangeService.check_in(fam.db, inst.id, fam.a.id)
    done = await CustodyExchangeService.check_in(fam.db, inst.id, fam.b.id)
    assert done.status == "completed" and done.handoff_outcome == "completed"


@pytest.mark.asyncio
async def test_legacy_exchange_without_parents_is_healed_at_check_in(fam):
    when = datetime.utcnow() + timedelta(minutes=5)
    ex = CustodyExchange(id=new_id(), family_file_id=fam.f.id, created_by=fam.a.id, exchange_type="dropoff",
                         child_ids=[], pickup_child_ids=[], dropoff_child_ids=[], scheduled_time=when,
                         duration_minutes=30, is_recurring=False, status="active",
                         notes_visible_to_coparent=True)
    inst = CustodyExchangeInstance(id=new_id(), exchange_id=ex.id, scheduled_time=when, status="scheduled",
                                   from_parent_checked_in=False, to_parent_checked_in=False)
    fam.db.add_all([ex, inst])
    await fam.db.commit()
    await CustodyExchangeService.check_in(fam.db, inst.id, fam.a.id)
    # The same parent can't fill the other slot too.
    with pytest.raises(CheckInNotAllowed, match="already checked in"):
        await CustodyExchangeService.check_in(fam.db, inst.id, fam.a.id)
    done = await CustodyExchangeService.check_in(fam.db, inst.id, fam.b.id)
    assert done.status == "completed"
    assert (ex.from_parent_id, ex.to_parent_id) == (fam.a.id, fam.b.id)


def test_recurring_follows_family_local_time_across_dst():
    first = datetime(2027, 3, 5, 17, 0, tzinfo=ZoneInfo(TZ)).astimezone(timezone.utc).replace(tzinfo=None)
    ex = SimpleNamespace(scheduled_time=first, recurrence_pattern="weekly", recurrence_days=[5],
                         recurrence_exceptions=None)
    got = _local_occurrences(ex, first, datetime(2027, 3, 31), TZ)
    local = [g.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(TZ)) for g in got]
    assert [(x.month, x.day, x.hour) for x in local] == [(3, 5, 17), (3, 12, 17), (3, 19, 17), (3, 26, 17)]
    assert got[0].hour == 1 and got[2].hour == 0  # PST then PDT in UTC


@pytest.mark.asyncio
async def test_recurring_create_uses_family_timezone(fam):
    first = datetime(2027, 3, 5, 17, 0, tzinfo=ZoneInfo(TZ)).astimezone(timezone.utc)
    ex = await _create(fam, scheduled_time=first, is_recurring=True, recurrence_pattern="weekly",
                       recurrence_days=[5], recurrence_end_date=datetime(2027, 3, 26))
    local = [i.scheduled_time.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(TZ))
             for i in await _instances(fam, ex.id)]
    # Date-only end date (midnight UTC) includes that local day.
    assert [(x.day, x.weekday(), x.hour) for x in local] == [(5, 4, 17), (12, 4, 17), (19, 4, 17), (26, 4, 17)]


@pytest.mark.asyncio
async def test_foreign_child_or_parent_is_refused(fam):
    with pytest.raises(ExchangeValidationError):
        await _create(fam, child_ids=[fam.foreign.id])
    with pytest.raises(ExchangeValidationError):
        await _create(fam, from_parent_id=fam.x.id, to_parent_id=fam.a.id)
    ex = await _create(fam)
    with pytest.raises(ExchangeValidationError):
        await CustodyExchangeService.update_exchange(fam.db, ex.id, fam.a.id, child_ids=[fam.foreign.id])


@pytest.mark.asyncio
async def test_gps_completion_moves_children_and_hides_coparent_coordinates(fam):
    from app.api.v1.endpoints.exchanges import _instance_response

    for k in fam.kids:
        k.current_custody_parent_id = fam.b.id
    await fam.db.commit()
    ex = await _create(fam)
    (inst,) = await _instances(fam, ex.id)
    await CustodyExchangeService.check_in_with_gps(fam.db, inst.id, fam.a.id, LAT, LNG, 5)
    done = await CustodyExchangeService.check_in_with_gps(fam.db, inst.id, fam.b.id, LAT + 0.0045, LNG, 5)
    assert done.status == "completed"
    for k in fam.kids:
        await fam.db.refresh(k)
        assert k.current_custody_parent_id == fam.a.id

    done.exchange = ex
    data = CustodyExchangeService.filter_for_viewer(ex, fam.b.id)
    seen_by_sam = _instance_response(done, fam.b.id, data)
    assert seen_by_sam.to_parent_check_in_lat is None and seen_by_sam.to_parent_check_in_lng is None
    assert seen_by_sam.to_parent_in_geofence is True
    assert seen_by_sam.from_parent_check_in_lat == pytest.approx(LAT + 0.0045)
    assert abs(seen_by_sam.from_parent_distance_meters - 500.4) < 1


@pytest.mark.asyncio
async def test_two_way_exchange_moves_each_child_its_own_way(fam):
    maya, leo = fam.kids
    ex = await _create(fam, exchange_type="both", pickup_child_ids=[maya.id], dropoff_child_ids=[leo.id])
    (inst,) = await _instances(fam, ex.id)
    await CustodyExchangeService.check_in(fam.db, inst.id, fam.a.id)
    await CustodyExchangeService.check_in(fam.db, inst.id, fam.b.id)
    await fam.db.refresh(maya)
    await fam.db.refresh(leo)
    assert maya.current_custody_parent_id == fam.a.id  # Alex picked Maya up
    assert leo.current_custody_parent_id == fam.b.id   # and dropped Leo off


@pytest.mark.asyncio
async def test_completed_handoff_cannot_be_checked_into_again(fam):
    ex = await _create(fam)
    (inst,) = await _instances(fam, ex.id)
    await CustodyExchangeService.check_in(fam.db, inst.id, fam.a.id)
    await CustodyExchangeService.check_in(fam.db, inst.id, fam.b.id)
    with pytest.raises(CheckInNotAllowed, match="completed"):
        await CustodyExchangeService.check_in_with_gps(fam.db, inst.id, fam.a.id, LAT, LNG, 5)


@pytest.mark.asyncio
async def test_editing_the_time_moves_the_open_instance(fam):
    ex = await _create(fam)
    new_time = datetime(2030, 1, 2, 18, 0, tzinfo=timezone.utc)  # aware, like a browser "Z" time
    await CustodyExchangeService.update_exchange(fam.db, ex.id, fam.b.id, scheduled_time=new_time)
    (inst,) = await _instances(fam, ex.id)
    assert inst.scheduled_time == datetime(2030, 1, 2, 18, 0)
    assert inst.window_start == datetime(2030, 1, 2, 17, 30)


@pytest.mark.asyncio
async def test_window_status_and_swap_count_are_family_only(fam):
    from app.api.v1.endpoints.exchanges import get_swap_count, get_window_status

    ex = await _create(fam)
    (inst,) = await _instances(fam, ex.id)
    with pytest.raises(HTTPException) as err:
        await get_window_status(inst.id, current_user=fam.x, db=fam.db)
    assert err.value.status_code == 404
    assert (await get_window_status(inst.id, current_user=fam.a, db=fam.db)).instance_id == inst.id
    with pytest.raises(HTTPException) as err:
        await get_swap_count(fam.f.id, parent_id=None, current_user=fam.x, db=fam.db)
    assert err.value.status_code == 404
    assert (await get_swap_count(fam.f.id, parent_id=None, current_user=fam.a, db=fam.db))["total_swaps"] == 0


@pytest.mark.asyncio
async def test_compliance_counts_unverified_completions(fam):
    from app.services import feature_flags
    from app.services.exchange_compliance import ExchangeComplianceService

    await feature_flags.set_flag(fam.db, fam.f.id, "checkin_enforcement", True, None)
    ex = await _create(fam)
    (inst,) = await _instances(fam, ex.id)
    await CustodyExchangeService.check_in_with_gps(fam.db, inst.id, fam.a.id, LAT, LNG, 5)
    done = await CustodyExchangeService.check_in(fam.db, inst.id, fam.b.id)  # no GPS
    assert done.handoff_outcome == "completed_unverified"
    m = await ExchangeComplianceService.get_exchange_metrics(
        fam.db, None, family_file_id=fam.f.id,
        start_date=datetime.utcnow() - timedelta(days=1), end_date=datetime.utcnow() + timedelta(days=1),
    )
    assert m["completed"] == 1


def test_day_ahead_reminder_says_today_for_a_same_day_handoff():
    from app.services.exchange_reminders import _day_heading

    now = datetime(2026, 12, 9, 17, 0)  # 9 AM Pacific
    assert _day_heading(now, datetime(2026, 12, 9, 23, 0), TZ) == "Handoff today"      # 3 PM
    assert _day_heading(now, datetime(2026, 12, 10, 17, 0), TZ) == "Handoff tomorrow"
