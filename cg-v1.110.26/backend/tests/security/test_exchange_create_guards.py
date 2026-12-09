"""Creating handoffs: parents must be the family's, the other parent is told; swap-count works."""

from datetime import datetime, timedelta

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user

from app.api.v1.endpoints import exchanges as ep
from app.models.notification import Notification
from app.schemas.custody_exchange import CustodyExchangeCreate


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b, out = make_user("a"), make_user("b"), make_user("out")
    fam = make_family(a, b)
    fam.timezone = "America/New_York"
    db.add_all([a, b, out, fam])
    await db.commit()
    yield db, a, b, out, fam
    await db.close()
    await engine.dispose()


def _body(fam, frm, to, **kw):
    data = dict(case_id=fam.id, exchange_type="both", from_parent_id=frm, to_parent_id=to,
                scheduled_time=datetime(2030, 1, 4, 23, 0))  # Fri 6 PM ET
    data.update(kw)
    return CustodyExchangeCreate(**data)


@pytest.mark.asyncio
async def test_handoff_parents_must_belong_to_the_family(ctx):
    db, a, b, out, fam = ctx
    with pytest.raises(HTTPException) as exc:
        await ep.create_exchange(_body(fam, a.id, out.id), current_user=a, db=db)
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_other_parent_is_notified_of_a_swap(ctx):
    db, a, b, out, fam = ctx
    await ep.create_exchange(_body(fam, a.id, b.id, is_swap=True, swap_reason="Work trip"), current_user=a, db=db)
    notes = (await db.execute(select(Notification))).scalars().all()
    assert [n.user_id for n in notes] == [b.id]
    assert "Fri Jan 4 at 6:00 PM" in notes[0].body and "Work trip" in notes[0].body


@pytest.mark.asyncio
async def test_swap_count_scoped_and_working(ctx):
    db, a, b, out, fam = ctx
    await ep.create_exchange(_body(fam, a.id, b.id, is_swap=True), current_user=a, db=db)
    res = await ep.get_swap_count(fam.id, parent_id=None, current_user=b, db=db)
    assert res["total_swaps"] == 1
    with pytest.raises(HTTPException) as exc:
        await ep.get_swap_count(fam.id, parent_id=None, current_user=out, db=db)
    assert exc.value.status_code == 404
