"""Only the family's parents may check in to (or cancel) an exchange.

Regression: check_in / check_in_with_gps never verified family membership. Any
signed-in parent account that knew an instance id could fill a check-in slot via
the "participant but not from/to" fallback branch — forging court evidence.
"""

from datetime import datetime, timedelta

import pytest
import pytest_asyncio

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.services.custody_exchange import CustodyExchangeService


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b, outsider = make_user("a"), make_user("b"), make_user("outsider")
    fam = make_family(a, b)
    when = datetime.utcnow() + timedelta(minutes=5)
    exchange = CustodyExchange(
        id=new_id(),
        family_file_id=fam.id,
        created_by=a.id,
        from_parent_id=a.id,
        to_parent_id=b.id,
        exchange_type="pickup",
        child_ids=[],
        pickup_child_ids=[],
        dropoff_child_ids=[],
        scheduled_time=when,
        duration_minutes=30,
        is_recurring=False,
        status="active",
        notes_visible_to_coparent=True,
        location_lat=37.0,
        location_lng=-122.0,
    )
    instance = CustodyExchangeInstance(
        id=new_id(),
        exchange_id=exchange.id,
        scheduled_time=when,
        status="scheduled",
        from_parent_checked_in=False,
        to_parent_checked_in=False,
    )
    db.add_all([a, b, outsider, fam, exchange, instance])
    await db.commit()
    yield {"db": db, "a": a, "b": b, "outsider": outsider, "instance": instance}
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_outsider_cannot_check_in(ctx):
    result = await CustodyExchangeService.check_in(
        ctx["db"], ctx["instance"].id, ctx["outsider"].id
    )
    assert result is None
    await ctx["db"].refresh(ctx["instance"])
    assert not ctx["instance"].from_parent_checked_in
    assert not ctx["instance"].to_parent_checked_in


@pytest.mark.asyncio
async def test_outsider_cannot_gps_check_in(ctx):
    result = await CustodyExchangeService.check_in_with_gps(
        ctx["db"], ctx["instance"].id, ctx["outsider"].id,
        latitude=37.0, longitude=-122.0, device_accuracy=5.0,
    )
    assert result is None
    await ctx["db"].refresh(ctx["instance"])
    assert not ctx["instance"].from_parent_checked_in
    assert not ctx["instance"].to_parent_checked_in


@pytest.mark.asyncio
async def test_outsider_cannot_cancel(ctx):
    result = await CustodyExchangeService.cancel_instance(
        ctx["db"], ctx["instance"].id, ctx["outsider"].id
    )
    assert result is None
    await ctx["db"].refresh(ctx["instance"])
    assert ctx["instance"].status == "scheduled"


@pytest.mark.asyncio
async def test_family_parent_can_check_in(ctx):
    result = await CustodyExchangeService.check_in(
        ctx["db"], ctx["instance"].id, ctx["a"].id
    )
    assert result is not None
    assert result.from_parent_checked_in
    assert result.from_parent_check_in_source == "manual"
