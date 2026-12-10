"""Parents can read their family's feature flags; others can't."""

import pytest
import pytest_asyncio
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_session, make_user

from app.api.v1.endpoints import family_files as ep
from app.services import feature_flags


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b, x = make_user("a"), make_user("b"), make_user("x")
    fam = make_family(a, b)
    db.add_all([a, b, x, fam])
    await db.commit()
    yield {"db": db, "a": a, "x": x, "fam": fam}
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_parent_sees_flags(ctx):
    await feature_flags.set_flag(ctx["db"], ctx["fam"].id, "expense_approval", True, None)
    out = await ep.get_family_features(ctx["fam"].id, current_user=ctx["a"], db=ctx["db"])
    assert out["features"]["expense_approval"] is True
    assert out["features"]["schedule_v2"] is True  # on by default since the closed beta
    assert out["features"]["checkin_enforcement"] is False


@pytest.mark.asyncio
async def test_outsider_gets_404(ctx):
    with pytest.raises(HTTPException) as exc:
        await ep.get_family_features(ctx["fam"].id, current_user=ctx["x"], db=ctx["db"])
    assert exc.value.status_code == 404
