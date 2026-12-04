"""Circle contacts must agree to recording before they get a call token."""

from datetime import date, datetime
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import select
from starlette.requests import Request

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app.api.v1.endpoints import circle_calls, kidcoms
from app.models.child import Child
from app.models.circle import CircleContact
from app.models.circle_call import CircleCallRoom, CircleCallSession, CircleCallStatus
from app.models.circle_call_consent import CircleCallConsent
from app.models.kidcoms import KidComsSession
from app.schemas.circle_calls import CircleCallCreate, CircleCallJoin
from app.services import circle_call_consent as consent_service


def _req():
    return Request({
        "type": "http", "method": "POST", "path": "/",
        "headers": [(b"user-agent", b"pytest")], "client": ("127.0.0.1", 1234),
    })


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="K", last_name="T",
                  date_of_birth=date(2018, 1, 1), status="active")
    contact = CircleContact(id=new_id(), family_file_id=fam.id, child_id=child.id,
                            contact_name="Grandma", added_by=a.id,
                            is_active=True, is_verified=True,
                            # Approved by both parents: join re-checks approval.
                            approved_by_parent_a_at=datetime.utcnow(),
                            approved_by_parent_b_at=datetime.utcnow())
    room = CircleCallRoom(id=new_id(), family_file_id=fam.id, child_id=child.id,
                          circle_contact_id=contact.id, daily_room_name="cg-circle-test",
                          daily_room_url="https://example.daily.co/cg-circle-test")
    session = CircleCallSession(
        id=new_id(), family_file_id=fam.id, room_id=room.id, child_id=child.id,
        circle_contact_id=contact.id, call_type="video",
        status=CircleCallStatus.RINGING.value, initiated_by_id=child.id,
        initiated_by_type="child", daily_room_name=room.daily_room_name,
        daily_room_url=room.daily_room_url, permission_snapshot={},
    )
    db.add_all([a, b, fam, child, contact, room, session])
    # COPPA: verified parental consent, so the child-reaching paths open.
    db.add(consent_for(child.id, fam.id, a.id))
    await db.commit()

    calls = {"join": 0, "record": 0, "transcribe": 0}

    async def fake_join_call(db, session_id, user_id, user_name, user_type, **kw):
        calls["join"] += 1
        s = (await db.execute(
            select(CircleCallSession).where(CircleCallSession.id == session_id)
        )).scalar_one()
        s.status = CircleCallStatus.ACTIVE.value
        await db.commit()
        return {"session_id": session_id, "room_url": s.daily_room_url,
                "token": "tok", "call_type": s.call_type, "status": s.status}

    async def fake_record(**kw):
        calls["record"] += 1

    async def fake_transcribe(**kw):
        calls["transcribe"] += 1

    async def no_ws(*a, **kw):
        return None

    monkeypatch.setattr(circle_calls.circle_call_service, "join_call", fake_join_call)
    monkeypatch.setattr(circle_calls.daily_service, "start_recording", fake_record)
    monkeypatch.setattr(circle_calls.daily_service, "start_transcription", fake_transcribe)
    monkeypatch.setattr(circle_calls.manager, "send_personal_message", no_ws)

    circle_user = SimpleNamespace(id=new_id(), circle_contact_id=contact.id)
    yield {
        "db": db, "child": child, "contact": contact, "session": session,
        "calls": calls, "circle_user": circle_user,
        "as_contact": {"type": "circle_contact", "user": circle_user},
        "as_child": {"type": "child", "user": SimpleNamespace(id=new_id(), child_id=child.id)},
    }
    await db.close()
    await engine.dispose()


async def _consent(ctx):
    await circle_calls.give_circle_call_consent(
        circle_calls.CircleCallConsentIn(
            agreed=True, text_version=consent_service.CURRENT_CONSENT_VERSION),
        _req(), ctx["db"], ctx["circle_user"],
    )


@pytest.mark.asyncio
async def test_join_without_consent_is_409(ctx):
    with pytest.raises(HTTPException) as exc:
        await circle_calls.join_circle_call(
            ctx["session"].id, CircleCallJoin(user_name="Grandma"), ctx["db"], ctx["as_contact"])
    assert exc.value.status_code == 409
    assert exc.value.detail == "consent_required"
    assert ctx["calls"] == {"join": 0, "record": 0, "transcribe": 0}


@pytest.mark.asyncio
async def test_initiate_by_contact_without_consent_is_409(ctx):
    body = CircleCallCreate(circle_contact_id=ctx["contact"].id, child_id=ctx["child"].id,
                            call_type="video")
    with pytest.raises(HTTPException) as exc:
        await circle_calls.initiate_circle_call(body, ctx["db"], ctx["as_contact"])
    assert exc.value.status_code == 409
    assert exc.value.detail == "consent_required"


@pytest.mark.asyncio
async def test_join_with_consent_ok_and_nothing_recorded_by_default(ctx):
    await _consent(ctx)
    out = await circle_calls.join_circle_call(
        ctx["session"].id, CircleCallJoin(user_name="Grandma"), ctx["db"], ctx["as_contact"])
    assert out["token"] == "tok"
    # No recording and no Daily transcription unless a safety flag (or a court
    # order) calls for one.
    assert ctx["calls"] == {"join": 1, "record": 0, "transcribe": 0}


@pytest.mark.asyncio
async def test_no_recording_when_contact_has_not_agreed(ctx):
    # The child's join can't be blocked, but recording must not start.
    await circle_calls.join_circle_call(
        ctx["session"].id, CircleCallJoin(user_name="K"), ctx["db"], ctx["as_child"])
    assert ctx["calls"]["join"] == 1
    assert ctx["calls"]["record"] == 0 and ctx["calls"]["transcribe"] == 0


@pytest.mark.asyncio
async def test_consent_stored_with_version_and_timestamp(ctx):
    db = ctx["db"]
    status = await circle_calls.get_my_circle_call_consent(db, ctx["circle_user"])
    assert status.consented is False
    assert status.current_version == consent_service.CURRENT_CONSENT_VERSION

    await _consent(ctx)
    await _consent(ctx)  # idempotent

    rows = (await db.execute(select(CircleCallConsent))).scalars().all()
    assert len(rows) == 1
    row = rows[0]
    assert row.circle_contact_id == ctx["contact"].id
    assert row.circle_user_id == ctx["circle_user"].id
    assert row.text_version == consent_service.CURRENT_CONSENT_VERSION
    assert row.consented_at is not None
    assert row.user_agent == "pytest"

    status = await circle_calls.get_my_circle_call_consent(db, ctx["circle_user"])
    assert status.consented is True and status.text_version == row.text_version


@pytest.mark.asyncio
async def test_consent_rejects_old_version_and_unticked_box(ctx):
    with pytest.raises(HTTPException) as exc:
        await circle_calls.give_circle_call_consent(
            circle_calls.CircleCallConsentIn(agreed=True, text_version="old"),
            _req(), ctx["db"], ctx["circle_user"])
    assert exc.value.status_code == 409

    with pytest.raises(HTTPException) as exc:
        await circle_calls.give_circle_call_consent(
            circle_calls.CircleCallConsentIn(
                agreed=False, text_version=consent_service.CURRENT_CONSENT_VERSION),
            _req(), ctx["db"], ctx["circle_user"])
    assert exc.value.status_code == 400
    assert not await consent_service.has_consent(ctx["db"], ctx["contact"].id)


def test_client_recording_upload_endpoint_is_gone():
    # Calls with a child are recorded server-side only, after a safety flag.
    assert not hasattr(circle_calls, "upload_circle_call_recording")
    assert not [r for r in circle_calls.router.routes
                if "upload-recording" in getattr(r, "path", "")]


@pytest.mark.asyncio
async def test_kidcoms_accept_as_circle_requires_consent(ctx):
    db, contact = ctx["db"], ctx["contact"]
    ks = KidComsSession(
        id=new_id(), family_file_id=contact.family_file_id, child_id=ctx["child"].id,
        status="ringing", initiated_by_id=ctx["child"].id, initiated_by_type="child",
        daily_room_name="kc-room", daily_room_url="https://example.daily.co/kc-room",
        participants=[{"id": contact.id, "type": "circle_contact", "name": "Grandma"}],
    )
    db.add(ks)
    await db.commit()
    circle_user = SimpleNamespace(id=new_id(), circle_contact_id=contact.id)
    with pytest.raises(HTTPException) as exc:
        await kidcoms.accept_incoming_call_as_circle(ks.id, circle_user, db)
    assert exc.value.status_code == 409
    await db.refresh(ks)
    assert ks.status == "ringing"  # not started
