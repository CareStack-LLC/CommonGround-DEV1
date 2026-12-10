"""scripts/backfill_exchange_parents.py: dry run by default, same fill-in as the app."""

from datetime import datetime

import pytest
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.custody_exchange import CustodyExchange


def _ex(fam, creator, kind, **kw):
    return CustodyExchange(id=new_id(), family_file_id=fam.id, created_by=creator.id, exchange_type=kind,
                           scheduled_time=datetime(2026, 12, 1, 17), **kw)


@pytest.mark.asyncio
async def test_dry_run_then_apply():
    from scripts.backfill_exchange_parents import backfill

    engine, db = await make_session()
    a, b, c = make_user("a"), make_user("b"), make_user("c")
    fam, solo = make_family(a, b), make_family(c, None)
    pickup, drop, half = _ex(fam, a, "pickup"), _ex(fam, b, "dropoff"), _ex(fam, a, "both", from_parent_id=b.id)
    lonely, done = _ex(solo, c, "both"), _ex(fam, a, "both", from_parent_id=a.id, to_parent_id=b.id)
    db.add_all([a, b, c, fam, solo, pickup, drop, half, lonely, done])
    await db.commit()
    fam_id, solo_id, a_id, b_id = fam.id, solo.id, a.id, b.id
    ids = {k: e.id for k, e in (("pickup", pickup), ("drop", drop), ("half", half), ("lonely", lonely))}

    summary = await backfill(db)
    assert summary[fam_id] == {"missing": 3, "filled": 3, "skipped": 0, "reasons": {}}
    assert summary[solo_id]["skipped"] == 1 and summary[solo_id]["reasons"] == {"family has only one parent": 1}
    row = (await db.execute(select(CustodyExchange).where(CustodyExchange.id == ids["pickup"]))).scalar_one()
    assert row.from_parent_id is None  # dry run wrote nothing

    await backfill(db, apply=True)
    got = {e.id: (e.from_parent_id, e.to_parent_id)
           for e in (await db.execute(select(CustodyExchange))).scalars().all()}
    assert got[ids["pickup"]] == (b_id, a_id)   # creator receives
    assert got[ids["drop"]] == (b_id, a_id)     # creator hands over
    assert got[ids["half"]] == (b_id, a_id)     # other side filled
    assert got[ids["lonely"]] == (None, None)
    await engine.dispose()
