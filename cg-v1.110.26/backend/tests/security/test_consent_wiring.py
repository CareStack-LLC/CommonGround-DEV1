"""COPPA wiring: every path that reaches a child checks parental consent.

The shared child-auth dependencies already check consent. These tests cover
the paths that don't go through them: adult-side endpoints that start or join
a call/chat with a child, webhooks, and the child-token decoders that read the
token themselves. Each is hit with a child who has NO consent and must answer
403 ``parental_consent_required``.

Also here:
- joining a Circle call re-checks contact approval (revoked mid-call -> 403);
- court-ordered supervised visits start a recording;
- the global HTTPException handler keeps dict-detail codes;
- profile/cubbie photos have their metadata stripped.
"""

from __future__ import annotations

import io
import json
from datetime import date, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from starlette.requests import Request

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.core.security import create_access_token
from app.models.child import Child
from app.models.circle import CircleContact
from app.models.circle_call import CircleCallRoom, CircleCallSession
from app.models.kidcoms import ChildUser, CircleUser, KidComsSession
from app.models.parental_consent import ParentalConsent

CODE = "parental_consent_required"


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="Maya",
                  last_name="Test", date_of_birth=date(2018, 1, 1))
    cu = ChildUser(id=new_id(), child_id=child.id, family_file_id=fam.id,
                   username="maya", is_active=True)
    now = datetime.utcnow()
    contact = CircleContact(id=new_id(), family_file_id=fam.id, contact_name="Grandma Jo",
                            added_by=a.id, is_active=True, is_verified=True,
                            approved_by_parent_a_at=now, approved_by_parent_b_at=now)
    circle_user = CircleUser(id=new_id(), circle_contact_id=contact.id, email=f"{new_id()}@t.com")
    room = CircleCallRoom(id=new_id(), family_file_id=fam.id, child_id=child.id,
                          circle_contact_id=contact.id, daily_room_name="cg-room",
                          daily_room_url="https://x.daily.co/cg-room")
    call = CircleCallSession(
        id=new_id(), family_file_id=fam.id, room_id=room.id, child_id=child.id,
        circle_contact_id=contact.id, call_type="video", status="ringing",
        initiated_by_id=child.id, initiated_by_type="child", daily_room_name="cg-room",
        daily_room_url="https://x.daily.co/cg-room", permission_snapshot={},
    )
    ks = KidComsSession(id=new_id(), family_file_id=fam.id, child_id=child.id,
                        initiated_by_id=child.id, initiated_by_type="child", status="active",
                        daily_room_name="room-k", daily_room_url="https://x.daily.co/room-k",
                        circle_contact_id=contact.id,
                        participants=[{"id": contact.id, "type": "circle_contact", "name": "Jo"}])
    db.add_all([a, b, fam, child, cu, contact, circle_user, room, call, ks])
    await db.commit()
    # As get_current_circle_user hydrates them from the token.
    circle_user.contact_id = contact.id
    circle_user.family_file_id = fam.id
    with patch("app.core.redis_client.get_redis", AsyncMock(return_value=None)):
        yield SimpleNamespace(db=db, a=a, b=b, fam=fam, child=child, cu=cu, contact=contact,
                              circle_user=circle_user, call=call, ks=ks)
    await db.close()
    await engine.dispose()


async def _grant(c) -> None:
    c.db.add(ParentalConsent(child_id=c.child.id, family_file_id=c.fam.id, status="active",
                             method="card_transaction", notice_version="t", notice_text="t",
                             granted_by=c.a.id, granted_at=datetime.utcnow()))
    await c.db.commit()


def _child_jwt(cu: ChildUser) -> str:
    return create_access_token({"sub": cu.id, "type": "child_user", "child_id": cu.child_id,
                                "family_file_id": cu.family_file_id},
                               expires_delta=timedelta(hours=1))


def _request(token: str | None = None, body: bytes = b"{}") -> Request:
    headers = [(b"authorization", f"Bearer {token}".encode())] if token else []

    async def receive():
        return {"type": "http.request", "body": body, "more_body": False}

    return Request({"type": "http", "method": "POST", "path": "/", "headers": headers,
                    "client": ("127.0.0.1", 1)}, receive)


# ---------------------------------------------------------------------------
# Each child-reaching path, called with a child who has no consent
# ---------------------------------------------------------------------------

async def _initiate_circle_call(c):
    from app.api.v1.endpoints import circle_calls as ep
    from app.schemas.circle_calls import CircleCallCreate

    await ep.initiate_circle_call(
        CircleCallCreate(circle_contact_id=c.contact.id, child_id=c.child.id),
        db=c.db, participant={"type": "circle_contact", "user": c.circle_user})


async def _join_circle_call(c):
    from app.api.v1.endpoints import circle_calls as ep
    from app.schemas.circle_calls import CircleCallJoin

    await ep.join_circle_call(c.call.id, CircleCallJoin(user_name="Jo"), db=c.db,
                              participant={"type": "circle_contact", "user": c.circle_user})


async def _circle_transcript_chunk(c):
    from app.api.v1.endpoints import circle_calls as ep

    with patch.object(ep.recording_service, "verify_daily_webhook_signature", return_value=True):
        await ep.process_circle_call_transcript_chunk(c.call.id, SimpleNamespace(), _request(), db=c.db)


async def _circle_monitor_audio(c):
    from app.api.v1.endpoints import circle_calls as ep

    with patch.object(ep.call_monitor, "monitor_for_party", AsyncMock(return_value=object())), \
         patch.object(ep.call_monitor, "ingest_upload", AsyncMock(return_value={})):
        await ep.relay_circle_call_audio(c.call.id, state="silent", audio=None, db=c.db,
                                         circle_user=c.circle_user)


async def _chat_permission(c):
    from app.api.v1.endpoints import circle_messages as ep

    await ep._validate_chat_permission(c.db, c.child.id, c.contact.id, c.fam.id)


async def _contact_upload(c):
    from app.api.v1.endpoints import circle_messages as ep

    await ep.upload_circle_attachment_as_contact(file=None, child_id=c.child.id,
                                                 current_circle_user=c.circle_user, db=c.db)


async def _contact_reads_messages(c):
    from app.api.v1.endpoints import circle_messages as ep

    await ep.get_conversation_messages_as_contact(c.child.id, skip=0, limit=50,
                                                  current_circle_user=c.circle_user, db=c.db)


async def _kidspace_viewer(c):
    from app.services import kidspace_access

    await kidspace_access.authenticate_viewer(_request(_child_jwt(c.cu)), c.db)


async def _kidspace_media_claims(c):
    from app.api.v1.endpoints import kidspace_media

    await kidspace_media._child_claims(_request(_child_jwt(c.cu)), c.db)


async def _kidspace_media_grant(c):
    from app.services import kidspace_access

    await kidspace_access.policies_from_claims(
        c.db, {"vk": "child", "cids": [[c.child.id, c.fam.id]]})


async def _parent_child_messages_requester(c):
    from app.api.v1.endpoints import parent_child_messages as ep

    await ep._get_requester(HTTPAuthorizationCredentials(scheme="Bearer", credentials=_child_jwt(c.cu)),
                            db=c.db)


async def _legacy_child_pin_login(c):
    from app.api.v1.endpoints import children as ep
    from app.services.my_circle import hash_pin

    c.cu.pin_hash = hash_pin("123456")
    await c.db.commit()
    await ep.child_pin_login(_request(), ep.ChildPinLoginRequest(pin="123456", username="maya"), db=c.db)


async def _reactivate_child_login(c):
    from app.api.v1.endpoints import my_circle as ep
    from app.schemas.kidcoms import ChildUserUpdateRequest

    await ep.update_child_user(c.cu.id, ChildUserUpdateRequest(is_active=True), current_user=c.a, db=c.db)


async def _kidcoms_parent_join(c):
    from app.api.v1.endpoints import kidcoms as ep

    await ep.join_session(c.ks.id, current_user=c.a, db=c.db)


async def _kidcoms_circle_accept(c):
    from app.api.v1.endpoints import kidcoms as ep

    c.ks.status = "waiting"
    await c.db.commit()
    await ep.accept_incoming_call_as_circle(c.ks.id, current_circle_user=c.circle_user, db=c.db)


async def _kidcoms_monitor_audio(c):
    from app.api.v1.endpoints import kidcoms as ep

    await ep.relay_monitor_audio(c.ks.id, state="silent", audio=None, db=c.db,
                                 participant={"type": "parent", "user": c.a})


async def _kidcoms_send_message(c):
    from app.api.v1.endpoints import kidcoms as ep
    from app.schemas.kidcoms import KidComsMessageCreate

    await ep.send_message(c.ks.id, KidComsMessageCreate(content="hi"), current_user=c.a, db=c.db)


async def _kidcoms_transcript_chunk(c):
    from app.api.v1.endpoints import kidcoms as ep

    await ep.process_transcript_chunk(c.ks.id, SimpleNamespace(), db=c.db, current_user=c.a)


CHILD_PATHS = [
    _initiate_circle_call, _join_circle_call, _circle_transcript_chunk, _circle_monitor_audio,
    _chat_permission, _contact_upload, _contact_reads_messages,
    _kidspace_viewer, _kidspace_media_claims, _kidspace_media_grant,
    _parent_child_messages_requester, _legacy_child_pin_login, _reactivate_child_login,
    _kidcoms_parent_join, _kidcoms_circle_accept, _kidcoms_monitor_audio,
    _kidcoms_send_message, _kidcoms_transcript_chunk,
]


@pytest.mark.asyncio
@pytest.mark.parametrize("call", CHILD_PATHS, ids=lambda f: f.__name__.lstrip("_"))
async def test_child_path_refuses_without_parental_consent(ctx, call):
    with pytest.raises(HTTPException) as exc:
        await call(ctx)
    assert exc.value.status_code == 403
    assert exc.value.detail == CODE


@pytest.mark.asyncio
async def test_child_readers_pass_the_gate_with_consent(ctx):
    """With consent, the decoders return the child (the gate isn't a blanket 403)."""
    from app.api.v1.endpoints import kidspace_media
    from app.api.v1.endpoints import parent_child_messages as pcm
    from app.services import kidspace_access

    await _grant(ctx)
    viewer = await kidspace_access.authenticate_viewer(_request(_child_jwt(ctx.cu)), ctx.db)
    assert viewer.kind == "child" and viewer.child_id == ctx.child.id
    claims = await kidspace_media._child_claims(_request(_child_jwt(ctx.cu)), ctx.db)
    assert claims["child_id"] == ctx.child.id
    kind, cid, _ = await pcm._get_requester(
        HTTPAuthorizationCredentials(scheme="Bearer", credentials=_child_jwt(ctx.cu)), db=ctx.db)
    assert (kind, cid) == ("child", ctx.child.id)


@pytest.mark.asyncio
async def test_reactivating_a_login_is_allowed_with_consent_and_deactivating_never_needs_it(ctx):
    from app.api.v1.endpoints import my_circle as ep
    from app.schemas.kidcoms import ChildUserUpdateRequest

    # Switching a login OFF never needs consent.
    await ep.update_child_user(ctx.cu.id, ChildUserUpdateRequest(is_active=False), current_user=ctx.a, db=ctx.db)
    await ctx.db.refresh(ctx.cu)
    assert ctx.cu.is_active is False
    await _grant(ctx)
    await ep.update_child_user(ctx.cu.id, ChildUserUpdateRequest(is_active=True), current_user=ctx.a, db=ctx.db)
    await ctx.db.refresh(ctx.cu)
    assert ctx.cu.is_active is True


# ---------------------------------------------------------------------------
# Circle call join re-checks contact approval
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_join_circle_call_refused_when_approval_revoked_mid_call(ctx):
    from app.api.v1.endpoints import circle_calls as ep
    from app.schemas.circle_calls import CircleCallJoin

    await _grant(ctx)
    # One parent withdraws approval after the call was placed (both-parents mode).
    ctx.contact.approved_by_parent_b_at = None
    await ctx.db.commit()
    join = AsyncMock()
    with patch.object(ep.circle_call_service, "join_call", join):
        with pytest.raises(HTTPException) as exc:
            await ep.join_circle_call(ctx.call.id, CircleCallJoin(user_name="Jo"), db=ctx.db,
                                      participant={"type": "circle_contact", "user": ctx.circle_user})
    assert exc.value.status_code == 403
    assert "Both parents" in exc.value.detail
    join.assert_not_called()


# ---------------------------------------------------------------------------
# Court-ordered supervised visits are recorded
# ---------------------------------------------------------------------------

async def _join_supervised(ctx, source: str):
    from app.api.v1.endpoints import kidcoms as ep

    await _grant(ctx)
    ctx.ks.status = "waiting"
    await ctx.db.commit()
    sup = SimpleNamespace(id=new_id(), status="active", assurance="client_relay")
    profile = SimpleNamespace(source=source, prohibited_topics=[], max_duration_minutes=60)
    start = AsyncMock(return_value={"started": True})
    with patch("app.services.supervision.prepare_join", AsyncMock(return_value=(sup, profile))), \
         patch("app.services.recording.start_safety_recording", start), \
         patch.object(ep.daily_service, "create_meeting_token", AsyncMock(return_value="tok")):
        out = await ep.join_session(ctx.ks.id, current_user=ctx.a, db=ctx.db)
    return out, start


@pytest.mark.asyncio
async def test_court_ordered_supervised_visit_starts_recording(ctx):
    out, start = await _join_supervised(ctx, "court_order")
    start.assert_awaited_once()
    assert start.await_args.kwargs == {"reason": "court_order", "kidcoms_session_id": ctx.ks.id}
    assert out.supervision is not None


@pytest.mark.asyncio
async def test_parent_agreed_supervision_is_not_recorded(ctx):
    _out, start = await _join_supervised(ctx, "parents_agreed")
    start.assert_not_called()


# ---------------------------------------------------------------------------
# Error codes survive the global HTTPException handler
# ---------------------------------------------------------------------------

async def _handled(detail):
    from app.main import http_exception_handler

    resp = await http_exception_handler(_request(), HTTPException(status_code=403, detail=detail))
    return json.loads(resp.body)


@pytest.mark.asyncio
async def test_handler_keeps_dict_detail_code_and_message():
    from app.services.kidspace_access import refuse

    exc = refuse(403, "time_up", "Time's up for today")
    body = await _handled(exc.detail)
    assert body["code"] == "time_up"
    assert body["detail"] == "Time's up for today"
    assert body["error"]["type"] == "forbidden"


@pytest.mark.asyncio
async def test_handler_dict_without_message_uses_code_and_passes_extra_keys():
    body = await _handled({"error": "tier_insufficient", "upgrade_url": "/x"})
    assert body["code"] == "tier_insufficient" and body["detail"] == "tier_insufficient"
    assert body["upgrade_url"] == "/x"
    assert body["error"]["status"] == 403  # the envelope is never overwritten


@pytest.mark.asyncio
async def test_handler_string_detail_shape_unchanged():
    body = await _handled(CODE)
    assert body["detail"] == CODE
    assert "code" not in body
    assert set(body) == {"detail", "error"}


# ---------------------------------------------------------------------------
# Photo metadata
# ---------------------------------------------------------------------------

def _jpeg_with_gps_exif() -> bytes:
    from PIL import Image

    img = Image.new("RGB", (8, 8), "red")
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"
    exif[0x8825] = {1: "N", 2: (37.0, 46.0, 30.0)}  # GPSInfo
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


def test_photo_upload_strips_exif():
    from PIL import Image

    from app.utils.image_metadata import clean_photo_or_400

    raw = _jpeg_with_gps_exif()
    assert Image.open(io.BytesIO(raw)).getexif()
    cleaned = clean_photo_or_400(raw, "image/jpeg")
    assert not Image.open(io.BytesIO(cleaned)).getexif()


def test_photo_that_cannot_be_cleaned_is_refused():
    from app.utils.image_metadata import clean_photo_or_400

    with pytest.raises(HTTPException) as exc:
        clean_photo_or_400(b"not an image", "image/jpeg")
    assert exc.value.status_code == 400


def test_profile_and_cubbie_uploads_use_the_cleaner():
    import inspect

    from app.api.v1.endpoints import children, cubbie

    assert "clean_photo_or_400(" in inspect.getsource(children.upload_photo)
    assert "clean_photo_or_400(" in inspect.getsource(cubbie.upload_item_photo)
