"""checkin_enforcement flag: window enforced; off-site GPS is recorded but unverified."""

from datetime import datetime, timedelta

import pytest
import pytest_asyncio

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.services import feature_flags
from app.services.custody_exchange import CheckInNotAllowed, CustodyExchangeService

LAT, LNG = 37.7749, -122.4194  # exchange location


async def _setup(minutes_from_now: int, flag: bool = True):
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    when = datetime.utcnow() + timedelta(minutes=minutes_from_now)
    ex = CustodyExchange(
        id=new_id(), family_file_id=fam.id, created_by=a.id, exchange_type="both",
        from_parent_id=a.id, to_parent_id=b.id, child_ids=[], pickup_child_ids=[],
        dropoff_child_ids=[], scheduled_time=when, duration_minutes=30, is_recurring=False,
        status="active", notes_visible_to_coparent=True, location_lat=LAT, location_lng=LNG,
        geofence_radius_meters=150, check_in_window_before_minutes=30, check_in_window_after_minutes=30,
    )
    inst = CustodyExchangeInstance(id=new_id(), exchange_id=ex.id, scheduled_time=when,
                                   status="scheduled", from_parent_checked_in=False,
                                   to_parent_checked_in=False)
    db.add_all([a, b, fam, ex, inst])
    await db.commit()
    if flag:
        await feature_flags.set_flag(db, fam.id, "checkin_enforcement", True, None)
    return engine, db, a, b, inst


@pytest.mark.asyncio
async def test_too_early_is_refused_with_a_clear_message():
    engine, db, a, b, inst = await _setup(minutes_from_now=120)
    with pytest.raises(CheckInNotAllowed, match="opens in"):
        await CustodyExchangeService.check_in(db, inst.id, a.id)
    await engine.dispose()


@pytest.mark.asyncio
async def test_without_flag_early_check_in_still_allowed():
    engine, db, a, b, inst = await _setup(minutes_from_now=120, flag=False)
    assert await CustodyExchangeService.check_in(db, inst.id, a.id) is not None
    await engine.dispose()


@pytest.mark.asyncio
async def test_off_site_gps_completes_as_unverified():
    engine, db, a, b, inst = await _setup(minutes_from_now=5)
    # A is on site, B is ~2 km away.
    await CustodyExchangeService.check_in_with_gps(db, inst.id, a.id, LAT, LNG, 10)
    done = await CustodyExchangeService.check_in_with_gps(db, inst.id, b.id, LAT + 0.02, LNG, 10)
    assert done.status == "completed"
    assert done.to_parent_check_in_source == "gps_unverified"
    assert done.from_parent_check_in_source == "silent_geofence"
    assert done.handoff_outcome == "completed_unverified"
    await engine.dispose()


@pytest.mark.asyncio
async def test_closed_window_is_refused():
    engine, db, a, b, inst = await _setup(minutes_from_now=-90)
    with pytest.raises(CheckInNotAllowed, match="closed"):
        await CustodyExchangeService.check_in(db, inst.id, b.id)
    await engine.dispose()
