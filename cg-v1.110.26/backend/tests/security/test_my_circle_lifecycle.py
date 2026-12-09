"""My Circle, end to end from both sides (regressions found driving the API).

- Invite: the inviting parent's approval is recorded and the other parent is
  asked; the contact can be scoped to chosen children (a sibling is not
  reachable); the same person can be re-invited after removal (was a 500).
- Contact side: nothing (no child's name) until both parents approve; only
  their child; only children with consent.
- A removed contact's session, sign-in and pending invite stop working at once;
  a password reset signs old sessions out; email sign-in ignores case.
- Allowed hours are on the family's clock for chat (was UTC).
- Parents can clear allowed hours; a child/contact id from another family
  doesn't leak that family's permissions; removing a contact frees its room.
- The child's contact list holds only approved contacts that aren't a sibling's.
"""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import select

from tests.security._fixtures import make_family, make_user, new_id
from tests.security.test_kids_chat_moderation import ctx  # noqa: F401  (fixture)

from app.api.v1.endpoints import circle as circle_ep
from app.api.v1.endpoints import circle_messages as cm
from app.api.v1.endpoints import my_circle as mc
from app.core import security
from app.core.security import create_access_token, decode_token
from app.models.child import Child
from app.models.circle import CircleContact
from app.models.kidcoms import CirclePermission, CircleUser, KidComsRoom
from app.models.notification import Notification
from app.schemas.kidcoms import CircleUserCreateAndInviteRequest, CirclePermissionUpdate
from app.services import my_circle as svc


@pytest_asyncio.fixture
async def circle(ctx, monkeypatch):  # noqa: F811
    """ctx plus a second child (Leo), the family on LA time, no email/plan gate."""
    db = ctx["db"]
    ctx["fam"].timezone = "America/Los_Angeles"
    leo = Child(id=new_id(), family_file_id=ctx["fam"].id, first_name="Leo", last_name="Test",
                date_of_birth=date(2020, 1, 1))
    db.add(leo)
    await db.commit()
    ctx["leo"] = leo

    async def noop(*a, **k):
        return None

    from app.services.feature_gate import feature_gate

    monkeypatch.setattr(feature_gate, "enforce_circle_contact_limit", noop)
    monkeypatch.setattr(feature_gate, "ensure_family_feature", noop)
    monkeypatch.setattr(mc.email_service, "send_circle_invitation", noop)
    monkeypatch.setattr(circle_ep.push_service, "send_notification", noop)
    monkeypatch.setattr(circle_ep.notification_service, "notify_circle_contact", noop)
    return ctx


async def _invite(c, email, child_ids=None, user=None):
    return await mc.create_and_invite_circle_user(
        CircleUserCreateAndInviteRequest(
            family_file_id=c["fam"].id, email=email, contact_name="Nana",
            relationship_type="grandparent", child_ids=child_ids,
        ),
        current_user=user or c["a"], db=c["db"],
    )


async def _contact(c, cid) -> CircleContact:
    return (await c["db"].execute(select(CircleContact).where(CircleContact.id == cid))).scalar_one()


@pytest.mark.asyncio
async def test_invite_records_inviter_approval_scopes_child_and_asks_other_parent(circle):
    c, db = circle, circle["db"]
    out = await _invite(c, "Nana@Example.test", child_ids=[c["child"].id])
    contact = await _contact(c, out.circle_contact_id)
    assert contact.approved_by_parent_a_at is not None
    assert contact.approved_by_parent_b_at is None  # parent B still has to approve
    assert contact.child_id == c["child"].id
    assert contact.contact_email == "nana@example.test"
    perms = (await db.execute(select(CirclePermission).where(
        CirclePermission.circle_contact_id == contact.id))).scalars().all()
    assert [p.child_id for p in perms] == [c["child"].id]  # not Leo
    asked = (await db.execute(select(Notification).where(
        Notification.user_id == c["b"].id, Notification.notification_type == "circle_invite"))).scalars().all()
    assert asked and "approve" in asked[0].title.lower()
    # Rooms were created on demand (the family never opened the Circle page).
    assert out.room_number is not None


@pytest.mark.asyncio
async def test_invite_refuses_a_child_from_another_family(circle):
    with pytest.raises(HTTPException) as exc:
        await _invite(circle, "x@example.test", child_ids=[new_id()])
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_same_email_can_be_reinvited_after_removal_but_not_while_active(circle):
    c, db = circle, circle["db"]
    first = await _invite(c, "gran@example.test")
    with pytest.raises(HTTPException) as exc:  # still an active contact: 409, not a 500
        await _invite(c, "GRAN@example.test")
    assert exc.value.status_code == 409
    await circle_ep.delete_circle_contact(first.circle_contact_id, current_user=c["a"], db=db)
    second = await _invite(c, "gran@example.test")
    assert second.circle_contact_id != first.circle_contact_id
    account = (await db.execute(select(CircleUser).where(
        CircleUser.email == "gran@example.test"))).scalar_one()
    assert account.circle_contact_id == second.circle_contact_id
    assert account.password_hash is None and account.invite_accepted_at is None
    assert account.sessions_revoked_at is not None  # the old session can't carry over


@pytest.mark.asyncio
async def test_removing_a_contact_frees_its_room_and_kills_the_invite(circle):
    c, db = circle, circle["db"]
    out = await _invite(c, "pending@example.test")
    await circle_ep.delete_circle_contact(out.circle_contact_id, current_user=c["a"], db=db)
    rooms = (await db.execute(select(KidComsRoom).where(
        KidComsRoom.assigned_to_id == out.circle_contact_id))).scalars().all()
    assert rooms == []
    with pytest.raises(HTTPException) as exc:
        await mc.get_circle_invite_info(out.invite_token, db=db)
    assert exc.value.status_code == 404
    with pytest.raises(ValueError):
        await svc.accept_circle_invite(db, invite_token=out.invite_token, password="Whatever-123")


@pytest.mark.asyncio
async def test_contact_sees_nothing_until_both_parents_approve_and_only_their_child(circle):
    c, db = circle, circle["db"]
    contact = c["contact"]
    contact.child_id = c["child"].id
    contact.approved_by_parent_b_at = None
    db.add(CirclePermission(id=new_id(), circle_contact_id=contact.id, child_id=c["leo"].id,
                            family_file_id=c["fam"].id, can_chat=True))
    await db.commit()
    assert await svc.visible_permissions_for_contact(db, contact) == []
    contact.approved_by_parent_b_at = datetime.utcnow()
    await db.commit()
    visible = await svc.visible_permissions_for_contact(db, contact)
    assert [p.child_id for p in visible] == [c["child"].id]  # not the sibling
    # A child without parental consent is never shown, even if permitted.
    contact.child_id = None
    await db.commit()
    visible = await svc.visible_permissions_for_contact(db, contact)
    assert [p.child_id for p in visible] == [c["child"].id]  # Leo has no consent
    contact.is_active = False
    await db.commit()
    assert await svc.visible_permissions_for_contact(db, contact) == []


@pytest.mark.asyncio
async def test_removed_contact_session_and_sign_in_are_refused(circle):
    c, db = circle, circle["db"]
    cu = c["circle_user"]
    cu.password_hash = svc.hash_password("Secret-pass-1")
    cu.invite_accepted_at = datetime.utcnow()
    await db.commit()
    token = create_access_token({"sub": cu.id, "type": "circle_user", "contact_id": c["contact"].id,
                                 "family_file_id": c["fam"].id})
    payload = decode_token(token)
    await security._refuse_ended_circle_session(db, cu, payload)  # active: fine
    assert await svc.authenticate_circle_user(db, "JO@test.com", "Secret-pass-1") is not None
    c["contact"].is_active = False
    await db.commit()
    with pytest.raises(HTTPException) as exc:
        await security._refuse_ended_circle_session(db, cu, payload)
    assert exc.value.status_code == 403
    assert await svc.authenticate_circle_user(db, "jo@test.com", "Secret-pass-1") is None


@pytest.mark.asyncio
async def test_password_reset_signs_old_sessions_out(circle):
    c, db = circle, circle["db"]
    cu = c["circle_user"]
    cu.invite_accepted_at = datetime.utcnow()
    await db.commit()
    old = decode_token(create_access_token({"sub": cu.id, "type": "circle_user",
                                            "contact_id": c["contact"].id}))
    await svc.create_password_reset_token(db, "jo@test.com")
    await svc.reset_password(db, reset_token=cu.password_reset_token, new_password="New-pass-123")
    await db.commit()
    with pytest.raises(HTTPException) as exc:
        await security._refuse_ended_circle_session(db, cu, old)
    assert exc.value.status_code == 401


def _local_window(tz: str, start_h: int, end_h: int):
    now = datetime.now(ZoneInfo(tz))
    a, b = now + timedelta(hours=start_h), now + timedelta(hours=end_h)
    if a.date() != b.date():
        pytest.skip("window would cross local midnight")
    return a.strftime("%H:%M"), b.strftime("%H:%M")


@pytest.mark.asyncio
async def test_chat_hours_are_on_the_family_clock(circle):
    c, db = circle, circle["db"]
    perm = (await db.execute(select(CirclePermission).where(
        CirclePermission.circle_contact_id == c["contact"].id))).scalar_one()
    perm.allowed_start_time, perm.allowed_end_time = _local_window("America/Los_Angeles", -1, 1)
    await db.commit()
    # Open now in Los Angeles (UTC is 7-8 hours ahead, outside the window).
    await cm._validate_chat_permission(db, c["child"].id, c["contact"].id, c["fam"].id)
    perm.allowed_start_time, perm.allowed_end_time = _local_window("America/Los_Angeles", 2, 3)
    await db.commit()
    with pytest.raises(HTTPException) as exc:
        await cm._validate_chat_permission(db, c["child"].id, c["contact"].id, c["fam"].id)
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_chat_refused_for_a_sibling_when_contact_is_scoped(circle):
    c, db = circle, circle["db"]
    c["contact"].child_id = c["leo"].id  # added for Leo only
    await db.commit()
    with pytest.raises(HTTPException) as exc:
        await cm._validate_chat_permission(db, c["child"].id, c["contact"].id, c["fam"].id)
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_parent_can_clear_allowed_hours(circle, monkeypatch):
    c, db = circle, circle["db"]

    async def noop(*a, **k):
        return None

    monkeypatch.setattr(mc.ActivityService, "create_activity", noop)
    perm = (await db.execute(select(CirclePermission).where(
        CirclePermission.circle_contact_id == c["contact"].id))).scalar_one()
    perm.allowed_start_time, perm.allowed_end_time, perm.allowed_days = "09:00", "17:00", [1, 2]
    await db.commit()
    out = await mc.update_permission(
        perm.id,
        CirclePermissionUpdate.model_validate(
            {"allowed_start_time": None, "allowed_end_time": None, "allowed_days": None, "can_chat": None}),
        current_user=c["a"], db=db,
    )
    assert out.allowed_start_time is None and out.allowed_end_time is None
    assert out.allowed_days is None
    assert out.can_chat is True  # a null switch leaves it as is


@pytest.mark.asyncio
async def test_listing_permissions_never_leaks_another_family(circle):
    c, db = circle, circle["db"]
    o1, o2 = make_user("olive"), make_user("owen")
    other = make_family(o1, o2)
    db.add_all([o1, o2, other])
    await db.commit()
    out = await mc.list_permissions(other.id, child_id=c["child"].id, contact_id=None,
                                    current_user=o1, db=db)
    assert out.total == 0
    out = await mc.list_permissions(other.id, child_id=None, contact_id=c["contact"].id,
                                    current_user=o1, db=db)
    assert out.total == 0


@pytest.mark.asyncio
async def test_child_contact_list_has_only_approved_contacts_not_a_siblings(circle):
    c, db = circle, circle["db"]
    now = datetime.utcnow()

    async def contact(name, **kw):
        row = CircleContact(id=new_id(), family_file_id=c["fam"].id, contact_name=name,
                            contact_email=f"{new_id()[:8]}@t.com", added_by=c["a"].id,
                            approved_by_parent_a_at=now, approved_by_parent_b_at=now,
                            is_active=True, is_verified=True)
        for k, v in kw.items():
            setattr(row, k, v)
        db.add(row)
        await db.commit()
        db.add(CirclePermission(id=new_id(), circle_contact_id=row.id, child_id=c["child"].id,
                                family_file_id=c["fam"].id, can_chat=True))
        await db.commit()

    await contact("Pending Pat", approved_by_parent_b_at=None)
    await contact("Removed Ray", is_active=False)
    await contact("Leo's Uncle", child_id=c["leo"].id)
    names = [x["display_name"] for x in await svc.get_child_contacts(db, c["child"].id, c["fam"].id)
             if x["contact_type"] == "circle"]
    assert names == ["Grandma Jo"]


@pytest.mark.asyncio
async def test_rooms_held_by_blocked_contacts_are_reused(circle):
    """All eight rooms held by blocked (inactive) contacts used to leave the
    family unable to invite anyone ("No available rooms")."""
    c, db = circle, circle["db"]
    await svc.get_family_rooms(db, c["fam"].id)
    rooms = (await db.execute(select(KidComsRoom).where(
        KidComsRoom.family_file_id == c["fam"].id, KidComsRoom.room_number >= 3))).scalars().all()
    for room in rooms:
        blocked = CircleContact(id=new_id(), family_file_id=c["fam"].id, contact_name="Blocked",
                                added_by=c["a"].id, is_active=False)
        db.add(blocked)
        await db.flush()
        room.assigned_to_id = blocked.id
    await db.commit()
    out = await _invite(c, "fresh@example.test")
    assert 3 <= out.room_number <= 10
    # A room held by an active contact is never taken, even when asked for.
    with pytest.raises(HTTPException) as exc:
        await mc.create_and_invite_circle_user(
            CircleUserCreateAndInviteRequest(
                family_file_id=c["fam"].id, email="other@example.test", contact_name="Other",
                room_number=out.room_number,
            ),
            current_user=c["a"], db=db,
        )
    assert exc.value.status_code == 409
