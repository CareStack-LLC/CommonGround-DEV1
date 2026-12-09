"""Legal-hold register: super admins place/release holds; retention skips held data.

Inferred holds (per-record legal_hold flags) keep working alongside it.
"""

from datetime import date, datetime, timedelta

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import func, select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.audit import AuditLog
from app.models.circle_message import ChatSafetyEvent
from app.services import retention

NOW = datetime(2026, 12, 4, 12, 0, 0)


@pytest_asyncio.fixture
async def env():
    engine, db = await make_session()
    a, b, admin, plain_admin = make_user("a"), make_user("b"), make_user("root"), make_user("ops")
    admin.is_admin, admin.admin_role = True, "super_admin"
    plain_admin.is_admin, plain_admin.admin_role = True, "support"
    fam, other = make_family(a, b), make_family(b, None)
    db.add_all([a, b, admin, plain_admin, fam, other])
    await db.commit()
    yield db, fam, other, admin, plain_admin, a
    await db.close()
    await engine.dispose()


def _event(fam_id, days_ago=800, hold=False):
    return ChatSafetyEvent(id=new_id(), family_file_id=fam_id, channel="circle", sender_type="child",
                           sender_id=new_id(), sender_name="k", severity="mild", action_taken="flagged",
                           legal_hold=hold, created_at=NOW - timedelta(days=days_ago))


async def _n(db, model, **where):
    q = select(func.count()).select_from(model)
    for k, v in where.items():
        q = q.where(getattr(model, k) == v)
    return (await db.execute(q)).scalar()


@pytest.mark.asyncio
async def test_only_super_admins_manage_holds(env):
    from app.core.security import get_current_super_admin_user

    db, fam, other, admin, plain_admin, parent = env
    for who in (plain_admin,):
        with pytest.raises(HTTPException) as e:
            await get_current_super_admin_user(current_user=who)
        assert e.value.status_code == 403
    assert await get_current_super_admin_user(current_user=admin) is admin


@pytest.mark.asyncio
async def test_place_list_release(env):
    from app.api.v1.endpoints.admin_legal_holds import (
        LegalHoldCreate, LegalHoldRelease, list_legal_holds, place_legal_hold, release_legal_hold,
    )

    db, fam, other, admin, *_ = env
    with pytest.raises(HTTPException) as e:
        await place_legal_hold(LegalHoldCreate(family_file_id=fam.id, record_type="nope", reason="court order"),
                               db=db, admin=admin)
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        await place_legal_hold(LegalHoldCreate(family_file_id="missing", reason="court order"), db=db, admin=admin)
    assert e.value.status_code == 404
    h = await place_legal_hold(LegalHoldCreate(family_file_id=fam.id, reason="Subpoena 24-117",
                                               review_date=date(2027, 3, 1)), db=db, admin=admin)
    assert h["is_active"] and h["placed_by"] == admin.id and h["review_date"] == "2027-03-01"
    items = (await list_legal_holds(family_file_id=None, include_released=False, db=db, admin=admin))["items"]
    assert [i["id"] for i in items] == [h["id"]]
    r = await release_legal_hold(h["id"], LegalHoldRelease(reason="case closed"), db=db, admin=admin)
    assert r["is_active"] is False and r["released_by"] == admin.id
    with pytest.raises(HTTPException) as e:
        await release_legal_hold(h["id"], LegalHoldRelease(reason="again"), db=db, admin=admin)
    assert e.value.status_code == 409
    assert (await list_legal_holds(family_file_id=None, include_released=False, db=db, admin=admin))["items"] == []
    assert len((await list_legal_holds(family_file_id=fam.id, include_released=True, db=db, admin=admin))["items"]) == 1


@pytest.mark.asyncio
async def test_retention_skips_register_holds_and_inferred_holds_still_work(env):
    from app.api.v1.endpoints.admin_legal_holds import (
        LegalHoldCreate, LegalHoldRelease, place_legal_hold, release_legal_hold,
    )

    db, fam, other, admin, *_ = env
    held_ev, other_ev, flagged_ev = _event(fam.id), _event(other.id), _event(other.id, hold=True)
    db.add_all([held_ev, other_ev, flagged_ev])
    await db.commit()
    h = await place_legal_hold(LegalHoldCreate(family_file_id=fam.id, reason="Court order"), db=db, admin=admin)

    res = await retention.chat_safety_events(db, NOW, False)
    await db.commit()
    assert res.rows == 1 and res.held == 2
    assert await _n(db, ChatSafetyEvent, id=held_ev.id) == 1      # register hold
    assert await _n(db, ChatSafetyEvent, id=flagged_ev.id) == 1   # inferred hold
    assert await _n(db, ChatSafetyEvent, id=other_ev.id) == 0

    await release_legal_hold(h["id"], LegalHoldRelease(reason="Released by court"), db=db, admin=admin)
    res = await retention.chat_safety_events(db, NOW, False)
    await db.commit()
    assert await _n(db, ChatSafetyEvent, id=held_ev.id) == 0


@pytest.mark.asyncio
async def test_record_type_hold_only_covers_that_type(env):
    from app.api.v1.endpoints.admin_legal_holds import LegalHoldCreate, place_legal_hold

    db, fam, other, admin, *_ = env
    ev = _event(fam.id)
    old_log = AuditLog(id=new_id(), action="user.login", resource_type="user", method="POST", status="success",
                       case_id=fam.id, created_at=retention.years_before(NOW, 8))
    db.add_all([ev, old_log])
    await db.commit()
    await place_legal_hold(LegalHoldCreate(family_file_id=fam.id, record_type="audit_logs", reason="Audit"),
                           db=db, admin=admin)
    assert fam.id in await retention.held_case_keys(db, "audit_logs")
    assert fam.id not in await retention.held_case_keys(db, "event_logs")
    await retention.audit_logs(db, NOW, False)
    await retention.chat_safety_events(db, NOW, False)
    await db.commit()
    assert await _n(db, AuditLog, id=old_log.id) == 1   # held
    assert await _n(db, ChatSafetyEvent, id=ev.id) == 0  # not covered by an audit_logs hold


@pytest.mark.asyncio
async def test_whole_file_hold_reaches_audit_logs(env):
    from app.api.v1.endpoints.admin_legal_holds import LegalHoldCreate, place_legal_hold

    db, fam, other, admin, *_ = env
    await place_legal_hold(LegalHoldCreate(family_file_id=fam.id, reason="Litigation"), db=db, admin=admin)
    assert fam.id in await retention.held_family_file_ids(db)
    assert fam.id in await retention.held_case_keys(db, "event_logs")


@pytest.mark.asyncio
async def test_account_deletion_waits_while_the_family_is_held(env):
    from app.api.v1.endpoints.admin_legal_holds import LegalHoldCreate, place_legal_hold

    db, fam, other, admin, plain_admin, a = env
    a.deleted_at = NOW - timedelta(days=1)  # grace period over
    await db.commit()
    await place_legal_hold(LegalHoldCreate(family_file_id=fam.id, record_type="chat_messages",
                                           reason="Subpoena"), db=db, admin=admin)
    res = await retention.account_deletions(db, NOW, dry_run=True)
    assert res.held == 1 and res.rows == 0


def test_goodnight_and_activity_can_be_held():
    assert {"goodnight_calls", "kidspace_activity"} <= set(retention.HOLDABLE_RECORD_TYPES)
