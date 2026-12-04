"""KidSpace parent controls: hidden titles and daily screen time."""

from datetime import date, datetime, timedelta

import pytest
import pytest_asyncio
from starlette.requests import Request

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app.api.v1.endpoints import kidspace_media as km
from app.core.security import create_access_token
from app.models.child import Child
from app.models.kidcoms import KidComsSettings, KidSpaceUsage


def _req(token=None):
    headers = [(b"authorization", f"Bearer {token}".encode())] if token else []
    return Request({"type": "http", "method": "GET", "path": "/", "headers": headers})


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="K", last_name="T",
                  date_of_birth=date(2018, 1, 1), status="active")
    settings = KidComsSettings(family_file_id=fam.id, media_daily_minutes=2, blocked_media_ids=["movie-x"])
    db.add_all([a, b, fam, child, settings])
    # COPPA: verified parental consent, so the child-reaching paths open.
    db.add(consent_for(child.id, fam.id, a.id))
    await db.commit()
    token = create_access_token({"sub": new_id(), "type": "child_user", "child_id": child.id,
                                 "family_file_id": fam.id})
    yield {"db": db, "token": token, "child": child}
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_blocked_titles_only_for_that_familys_child(ctx):
    assert await km._child_blocked_ids(_req(ctx["token"]), ctx["db"]) == {"movie-x"}
    assert await km._child_blocked_ids(_req(), ctx["db"]) == set()


@pytest.mark.asyncio
async def test_daily_budget_counts_once_per_minute_and_locks(ctx):
    db = ctx["db"]
    out = await km.usage_heartbeat(_req(ctx["token"]), db)
    assert out.used_minutes == 1 and out.remaining_minutes == 1 and not out.locked
    out = await km.usage_heartbeat(_req(ctx["token"]), db)  # too soon: not counted
    assert out.used_minutes == 1

    from sqlalchemy import select
    row = (await db.execute(select(KidSpaceUsage))).scalar_one()
    row.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=61)
    await db.commit()
    out = await km.usage_heartbeat(_req(ctx["token"]), db)
    assert out.used_minutes == 2 and out.locked

    with pytest.raises(Exception):
        await km.usage_today(_req(), db)  # parents/anonymous have no child budget
