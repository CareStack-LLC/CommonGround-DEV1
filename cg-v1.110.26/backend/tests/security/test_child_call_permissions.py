"""SAFE-03 / SAFE-05: a child can only call contacts the parents allowed, on
both call paths (KidComs child sessions and Circle calls).

Refused: a contact waiting for the second parent's approval, a blocked
contact, another family's contact, a contact with calls switched off for this
child, a contact who is a sibling's (not this child's), and a contact with no
permission row at all. The approved contact (with calls on) goes through.

Regression: the KidComs path checked approval but not the per-child call
permission, so the last three could be called.
"""

from datetime import date, datetime

import pytest
import pytest_asyncio
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_user, new_id
from tests.security.test_kids_chat_moderation import ctx  # noqa: F401  (fixture)

from app.api.v1.endpoints import circle_calls as cc
from app.api.v1.endpoints import kidcoms as kc
from app.models.child import Child
from app.models.circle import CircleContact
from sqlalchemy import select
from app.models.kidcoms import CirclePermission
from app.schemas.circle_calls import CircleCallCreate
from app.schemas.kidcoms import ChildSessionCreate


@pytest_asyncio.fixture
async def calls(ctx, monkeypatch):  # noqa: F811
    """No Daily, push or websocket; every plan feature on."""
    rooms = []

    async def create_room(**kw):
        rooms.append(kw)
        return {"url": f"https://x.daily.co/{kw['room_name']}", "name": kw["room_name"]}

    async def token(**kw):
        return "tok"

    async def noop(*a, **k):
        return None

    monkeypatch.setattr(kc.daily_service, "create_room", create_room)
    monkeypatch.setattr(kc.daily_service, "create_meeting_token", token)
    monkeypatch.setattr(kc.push_service, "send_notification", noop)
    monkeypatch.setattr(kc.manager, "broadcast_to_case", noop)
    monkeypatch.setattr(cc.manager, "send_personal_message", noop)
    from app.services.feature_gate import feature_gate

    monkeypatch.setattr(feature_gate, "has_feature", lambda user, key: True)
    ctx["rooms"] = rooms
    return ctx


async def _contact(c, name, *, family_id=None, child_id=None, approved_b=True, active=True,
                   calls=True, permission=True, permission_child=None):
    db, now = c["db"], datetime.utcnow()
    family_id = family_id or c["fam"].id
    child_id = child_id or c["child"].id
    contact = CircleContact(
        id=new_id(), family_file_id=family_id, child_id=child_id, contact_name=name,
        contact_email=f"{new_id()[:8]}@test.com", added_by=c["a"].id,
        approved_by_parent_a_at=now, approved_by_parent_b_at=now if approved_b else None,
        is_active=active, is_verified=True,
    )
    db.add(contact)
    await db.commit()
    if permission:
        db.add(CirclePermission(
            id=new_id(), circle_contact_id=contact.id, child_id=permission_child or child_id,
            family_file_id=family_id, can_video_call=calls, can_voice_call=calls, can_chat=True,
        ))
        await db.commit()
    return contact


async def _kidcoms_call(c, contact, session_type="video_call"):
    return await kc.create_child_session(
        ChildSessionCreate(contact_type="circle", contact_id=contact.id, session_type=session_type),
        current_child=c["child_user"], db=c["db"], preset=None,
        goodnight_content=None, goodnight_content_id=None,
    )


async def _circle_call(c, contact, call_type="video"):
    return await cc.initiate_circle_call(
        CircleCallCreate(circle_contact_id=contact.id, child_id=c["child"].id, call_type=call_type),
        c["db"], {"type": "child", "user": c["child_user"]},
    )


async def _refused_on_both_paths(c, contact, kidcoms_status=403):
    with pytest.raises(HTTPException) as exc:
        await _kidcoms_call(c, contact)
    assert exc.value.status_code == kidcoms_status, exc.value.detail
    with pytest.raises(HTTPException) as exc:
        await _circle_call(c, contact)
    assert exc.value.status_code == 403, exc.value.detail
    assert c["rooms"] == []  # no room was made for a refused call


@pytest.mark.asyncio
async def test_approved_contact_with_calls_on_can_be_called(calls):
    out = await _kidcoms_call(calls, calls["contact"])
    assert out.token == "tok"
    allowed, reason, _ = await cc.circle_call_service.validate_call_permission(
        calls["db"], calls["contact"].id, calls["child"].id, "video")
    assert allowed, reason


@pytest.mark.asyncio
async def test_contact_waiting_for_second_parent_is_refused(calls):
    pending = await _contact(calls, "Pending Pat", approved_b=False)
    await _refused_on_both_paths(calls, pending)


@pytest.mark.asyncio
async def test_blocked_contact_is_refused(calls):
    blocked = await _contact(calls, "Blocked Bo", active=False)
    await _refused_on_both_paths(calls, blocked, kidcoms_status=404)


@pytest.mark.asyncio
async def test_another_familys_contact_is_refused(calls):
    db = calls["db"]
    x = make_user("other")
    other = make_family(x, None)
    db.add_all([x, other])
    await db.commit()
    otto = Child(id=new_id(), family_file_id=other.id, first_name="Otto", last_name="O",
                 date_of_birth=date(2017, 1, 1))
    db.add(otto)
    await db.commit()
    uncle = await _contact(calls, "Uncle", family_id=other.id, child_id=otto.id)
    await _refused_on_both_paths(calls, uncle, kidcoms_status=404)


@pytest.mark.asyncio
async def test_contact_with_calls_switched_off_is_refused(calls):
    chat_only = await _contact(calls, "Chat-only Cleo", calls=False)
    await _refused_on_both_paths(calls, chat_only)
    with pytest.raises(HTTPException) as exc:
        await _kidcoms_call(calls, chat_only, session_type="voice_call")
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_siblings_contact_is_refused(calls):
    db = calls["db"]
    sib = Child(id=new_id(), family_file_id=calls["fam"].id, first_name="Leo", last_name="T",
                date_of_birth=date(2016, 1, 1))
    db.add(sib)
    await db.commit()
    coach = await _contact(calls, "Leo's coach", child_id=sib.id)
    await _refused_on_both_paths(calls, coach)


@pytest.mark.asyncio
async def test_contact_without_a_permission_for_this_child_is_refused(calls):
    nobody_set = await _contact(calls, "No rules yet", child_id=None, permission=False)
    nobody_set.child_id = None
    await calls["db"].commit()
    await _refused_on_both_paths(calls, nobody_set)


@pytest.mark.asyncio
async def test_allowed_hours_on_a_contact_are_honoured(calls):
    """Regression: "HH:MM" strings were compared with a time object, so any
    allowed hours on a contact refused every Circle call."""
    db = calls["db"]
    contact = await _contact(calls, "Uncle Hours")
    perm = (await db.execute(
        select(CirclePermission).where(CirclePermission.circle_contact_id == contact.id)
    )).scalar_one()
    perm.allowed_start_time, perm.allowed_end_time = "00:00", "23:59"
    perm.allowed_days = [0, 1, 2, 3, 4, 5, 6]
    await db.commit()
    allowed, reason, _ = await cc.circle_call_service.validate_call_permission(
        db, contact.id, calls["child"].id, "video")
    assert allowed, reason

    perm.allowed_days = []  # no day allowed
    await db.commit()
    allowed, reason, _ = await cc.circle_call_service.validate_call_permission(
        db, contact.id, calls["child"].id, "video")
    assert not allowed and "only allowed between" in reason
