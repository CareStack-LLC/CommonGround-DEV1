"""Per-family flags: row overrides default; env overrides default; unknown flags off."""

import pytest
import pytest_asyncio

from tests.security._fixtures import make_family, make_session, make_user

from app.services import feature_flags


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam1, fam2 = make_family(a, b), make_family(b, a)
    db.add_all([a, b, fam1, fam2])
    await db.commit()
    yield {"db": db, "f1": fam1.id, "f2": fam2.id}
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_family_override_only_affects_that_family(ctx):
    db = ctx["db"]
    assert not await feature_flags.is_enabled(db, ctx["f1"], "expense_approval")
    await feature_flags.set_flag(db, ctx["f1"], "expense_approval", True, None)
    assert await feature_flags.is_enabled(db, ctx["f1"], "expense_approval")
    assert not await feature_flags.is_enabled(db, ctx["f2"], "expense_approval")
    await feature_flags.set_flag(db, ctx["f1"], "expense_approval", False, None)
    assert not await feature_flags.is_enabled(db, ctx["f1"], "expense_approval")


@pytest.mark.asyncio
async def test_schedule_engine_on_by_default_and_admin_can_turn_it_off(ctx):
    db = ctx["db"]
    for flag in ("schedule_v2", "custody_tracker_v2"):
        assert await feature_flags.is_enabled(db, ctx["f1"], flag)
        await feature_flags.set_flag(db, ctx["f1"], flag, False, None)
        assert not await feature_flags.is_enabled(db, ctx["f1"], flag)
        assert await feature_flags.is_enabled(db, ctx["f2"], flag)
    for flag in ("checkin_enforcement", "expense_approval"):
        assert not await feature_flags.is_enabled(db, ctx["f2"], flag)


@pytest.mark.asyncio
async def test_env_default_and_unknown_flags(ctx, monkeypatch):
    db = ctx["db"]
    monkeypatch.setenv("FLAG_DEFAULT_SUPERVISED_VISITS", "true")
    assert await feature_flags.is_enabled(db, ctx["f2"], "supervised_visits")
    assert not await feature_flags.is_enabled(db, ctx["f2"], "no_such_flag")
    with pytest.raises(ValueError):
        await feature_flags.set_flag(db, ctx["f2"], "no_such_flag", True, None)


@pytest.mark.asyncio
async def test_flags_for_lists_all_known_flags(ctx):
    flags = await feature_flags.flags_for(ctx["db"], ctx["f1"])
    assert set(flags) == set(feature_flags.DEFAULTS)
