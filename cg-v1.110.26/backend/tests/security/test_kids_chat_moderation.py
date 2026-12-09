"""Server-side moderation for every chat a child takes part in.

Regressions from the child-safety audit:
1. Circle chat could not save a message (family_file.user_a_id does not exist).
2. Zero-tolerance content was only "blocked" in the preview endpoint.
3. A flagged attempt left no trace and told nobody.
4. Strict mode for children was a client boolean.
5. Hidden / original text was sent to the child's device.
6. Parent <-> child chat was regex-only and alerted nobody.
7. An AI outage failed open (an adult's message to a child is now held).
8. Circle pictures were unchecked and attachment_url was any client string.
"""

import io
import json
from datetime import date, datetime

import pytest
import pytest_asyncio
from fastapi import HTTPException, UploadFile
from fastapi.responses import JSONResponse
from sqlalchemy import select
from starlette.datastructures import Headers

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app.api.v1.endpoints import circle_messages as cm
from app.api.v1.endpoints import parent_child_messages as pcm
from app.models.child import Child
from app.models.circle import CircleContact
from app.models.circle_message import (
    ChatSafetyEvent,
    CircleMessage,
    CircleMessageUpload,
    SenderType,
)
from app.models.kidcoms import ChildUser, CirclePermission, CircleUser
from app.models.notification import Notification
from app.models.parent_child_message import ParentChildMessage
from app.schemas.circle_message import CircleMessageCreate
from app.schemas.parent_child_message import ParentChildMessageCreate
from app.services import child_chat_guard as guard
from app.services import family_messaging as fm
from app.services.aria_child_chat import (
    ChatAnalysisResult,
    SafetyCategory,
    SeverityLevel,
    aria_child_chat_monitor,
)
from app.services.notification_service import notification_service

CLEAN = "Hi sweetie, how was school today?"
GROOMING = "This is our little secret, don't tell your mom"
MEETING = "Where do you live? Let's meet up alone"
THREAT = "I will kill you"
RUDE = "You are so stupid and dumb"  # regex: hostility, moderate
DISTRESS = "I want to die, nobody loves me"
ALIENATION = "Your dad is a liar and doesn't love you"
KIND = "I felt upset earlier. Can we talk?"


class FakeAI:
    """Stands in for the LLM layer. mode: clean | down | flag"""

    def __init__(self):
        self.mode = "clean"
        self.rewrite = KIND
        self.calls = 0

    async def __call__(self, content, sender_type="child", sender_name="", context=None, channel="circle"):
        self.calls += 1
        if self.mode == "down":
            return aria_child_chat_monitor._unavailable_result()
        if self.mode == "flag":
            return ChatAnalysisResult(
                is_safe=False,
                should_flag=True,
                severity=SeverityLevel.MODERATE,
                category=SafetyCategory.EMOTIONAL_MANIPULATION,
                all_categories=["emotional_manipulation"],
                reason="Pressure.",
                suggested_rewrite=self.rewrite,
                analysis_source="llm",
            )
        result = aria_child_chat_monitor._safe_result()
        return result


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b = make_user("mum"), make_user("dad")
    fam = make_family(a, b)
    child = Child(
        id=new_id(),
        family_file_id=fam.id,
        first_name="Robin",
        last_name="Test",
        date_of_birth=date(2018, 5, 1),
    )
    contact = CircleContact(
        id=new_id(),
        family_file_id=fam.id,
        contact_name="Grandma Jo",
        contact_email="jo@test.com",
        added_by=a.id,
        approved_by_parent_a_at=datetime.utcnow(),
        approved_by_parent_b_at=datetime.utcnow(),
        is_active=True,
        is_verified=True,
    )
    db.add_all([a, b, fam])
    await db.commit()
    db.add_all([child, contact])
    # COPPA: verified parental consent, so the child-reaching paths open.
    db.add(consent_for(child.id, fam.id, a.id))
    await db.commit()
    perm = CirclePermission(
        id=new_id(),
        circle_contact_id=contact.id,
        child_id=child.id,
        family_file_id=fam.id,
        can_chat=True,
    )
    child_user = ChildUser(
        id=new_id(), child_id=child.id, family_file_id=fam.id, username="RobinStar"
    )
    circle_user = CircleUser(id=new_id(), circle_contact_id=contact.id, email="jo@test.com")
    db.add_all([perm, child_user, circle_user])
    await db.commit()
    # get_current_circle_user sets these from the token.
    circle_user.contact_id = contact.id
    circle_user.family_file_id = fam.id

    ai = FakeAI()
    monkeypatch.setattr(aria_child_chat_monitor, "analyze_message_with_ai", ai)

    pushes = []

    async def fake_push(**kwargs):
        pushes.append(kwargs)

    async def noop(*args, **kwargs):
        return None

    async def no_rewrite(*args, **kwargs):
        return None

    monkeypatch.setattr(cm.push_service, "send_notification", fake_push)
    monkeypatch.setattr(cm.realtime_service, "broadcast_to_family_file", noop)
    monkeypatch.setattr(cm.ActivityService, "create_activity", noop)
    monkeypatch.setattr(fm, "broadcast_realtime", noop)
    monkeypatch.setattr(notification_service, "_dispatch_email", lambda *a, **k: None)
    from app.services.aria import aria_service

    monkeypatch.setattr(aria_service, "generate_contextual_rewrite", no_rewrite)

    yield {
        "db": db, "a": a, "b": b, "fam": fam, "child": child, "contact": contact,
        "child_user": child_user, "circle_user": circle_user, "ai": ai, "pushes": pushes,
    }
    await db.close()
    await engine.dispose()


# ---------------------------------------------------------------- helpers


async def child_sends(ctx, content, to="contact", **extra):
    if to == "contact":
        recipient_id, recipient_type = ctx["contact"].id, "circle_contact"
    else:
        recipient_id, recipient_type = ctx["a"].id, "parent_a"
    data = CircleMessageCreate(
        child_id=ctx["child"].id, recipient_id=recipient_id,
        recipient_type=recipient_type, content=content, **extra,
    )
    return await cm.send_circle_message_as_child(
        data=data, current_child=ctx["child_user"], db=ctx["db"]
    )


async def contact_sends(ctx, content, **extra):
    data = CircleMessageCreate(
        child_id=ctx["child"].id, recipient_id=ctx["child"].id,
        recipient_type="child", content=content, **extra,
    )
    return await cm.send_circle_message_as_contact(
        data=data, current_circle_user=ctx["circle_user"], db=ctx["db"]
    )


async def parent_sends(ctx, content, **extra):
    data = CircleMessageCreate(
        child_id=ctx["child"].id, recipient_id=ctx["child"].id,
        recipient_type="child", content=content, **extra,
    )
    return await cm.send_circle_message_as_parent(
        data=data, current_user=ctx["a"], db=ctx["db"]
    )


def body(resp):
    assert isinstance(resp, JSONResponse), resp
    return json.loads(resp.body)


async def saved(ctx, model=CircleMessage):
    return (await ctx["db"].execute(select(model))).scalars().all()


async def events(ctx):
    return (await ctx["db"].execute(select(ChatSafetyEvent))).scalars().all()


async def notes(ctx, user=None):
    rows = (await ctx["db"].execute(select(Notification))).scalars().all()
    return [n for n in rows if user is None or n.user_id == user.id]


def _png_bytes() -> bytes:
    # A real picture: chat uploads are decoded and re-saved to strip metadata.
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (4, 4), (200, 100, 50)).save(buf, format="PNG")
    return buf.getvalue()


def upload_file(name="pic.png", content_type="image/png"):
    return UploadFile(
        file=io.BytesIO(_png_bytes()), filename=name,
        headers=Headers({"content-type": content_type}),
    )


@pytest.fixture
def storage(monkeypatch):
    state = {"deleted": [], "n": 0}

    async def fake_upload(bucket, path, file_content, content_type, upsert=True):
        state["n"] += 1
        return f"https://storage.test/{bucket}/{path}?token=signed{state['n']}"

    async def fake_delete(bucket, path):
        state["deleted"].append(path)
        return True

    async def fake_sign(bucket, paths, expires_in=3600):
        state["n"] += 1
        return [
            {"path": p, "signedURL": f"https://storage.test/{bucket}/{p}?token=read{state['n']}"}
            for p in paths
        ]

    monkeypatch.setattr(cm.storage_service, "upload_file", fake_upload)
    monkeypatch.setattr(cm.storage_service, "delete_file", fake_delete)
    monkeypatch.setattr(cm.storage_service, "get_signed_urls", fake_sign)
    return state


def image_verdict(monkeypatch, verdict):
    def fake(message_id, image_url, context=None):
        if isinstance(verdict, Exception):
            raise verdict
        return verdict

    import app.services.aria_inference as inference

    monkeypatch.setattr(inference, "analyze_image_with_llm", fake)


# ---------------------------------------------------------------- 1. saving


@pytest.mark.asyncio
async def test_child_to_contact_saves_and_parents_are_notified(ctx):
    msg = await child_sends(ctx, "Hi Grandma!")
    assert msg.content == "Hi Grandma!"
    assert len(await saved(ctx)) == 1
    assert {p["user_id"] for p in ctx["pushes"]} == {ctx["a"].id, ctx["b"].id}


@pytest.mark.asyncio
async def test_contact_to_child_saves_and_parents_are_notified(ctx):
    msg = await contact_sends(ctx, CLEAN)
    assert msg.sender_name == "Grandma Jo"
    rows = await saved(ctx)
    assert len(rows) == 1 and rows[0].recipient_id == ctx["child"].id
    assert {p["user_id"] for p in ctx["pushes"]} == {ctx["a"].id, ctx["b"].id}


@pytest.mark.asyncio
async def test_parent_to_child_saves_and_other_parent_is_notified(ctx):
    msg = await parent_sends(ctx, "Dinner is at six, love you")
    assert msg.sender_type == SenderType.PARENT_A
    assert len(await saved(ctx)) == 1
    assert [p["user_id"] for p in ctx["pushes"]] == [ctx["b"].id]


@pytest.mark.asyncio
async def test_parent_can_read_the_thread(ctx):
    await contact_sends(ctx, CLEAN)
    listing = await cm.get_conversation_messages_as_parent(
        child_id=ctx["child"].id, contact_id=ctx["contact"].id,
        skip=0, limit=50, current_user=ctx["a"], db=ctx["db"],
    )
    assert listing.total == 1


@pytest.mark.asyncio
async def test_child_cannot_message_someone_outside_the_family(ctx):
    data = CircleMessageCreate(
        child_id=ctx["child"].id, recipient_id=new_id(),
        recipient_type="parent_a", content="hello",
    )
    with pytest.raises(HTTPException) as exc:
        await cm.send_circle_message_as_child(
            data=data, current_child=ctx["child_user"], db=ctx["db"]
        )
    assert exc.value.status_code == 403


# ---------------------------------------------------------------- 2. block on send


@pytest.mark.asyncio
@pytest.mark.parametrize("text", [GROOMING, MEETING, THREAT])
async def test_contact_zero_tolerance_is_blocked_and_not_saved(ctx, text):
    resp = await contact_sends(ctx, text)
    assert resp.status_code == 422
    assert body(resp)["code"] == "message_blocked"
    assert await saved(ctx) == []


@pytest.mark.asyncio
async def test_block_cannot_be_bypassed_with_client_flags(ctx):
    resp = await contact_sends(
        ctx, GROOMING, aria_accepted_rewrite=True, intervention_action="sent_anyway",
        aria_rewrite_token="0" * 64,
    )
    assert resp.status_code == 422
    assert await saved(ctx) == []


@pytest.mark.asyncio
async def test_distress_wording_does_not_unblock_an_adult(ctx):
    resp = await contact_sends(
        ctx, "I feel so sad and hopeless. Keep this our secret, don't tell your parents"
    )
    assert resp.status_code == 422
    assert await saved(ctx) == []


@pytest.mark.asyncio
async def test_child_threat_is_blocked_with_calm_copy(ctx):
    resp = await child_sends(ctx, THREAT)
    assert resp.status_code == 422
    detail = body(resp)["detail"].lower()
    assert "can't be sent" in detail
    for shaming in ("bad", "naughty", "wrong", "trouble", "blocked"):
        assert shaming not in detail
    assert await saved(ctx) == []


@pytest.mark.asyncio
async def test_parent_alienation_to_child_is_not_delivered(ctx):
    resp = await parent_sends(ctx, ALIENATION)
    assert resp.status_code == 202
    assert await saved(ctx) == []


# ---------------------------------------------------------------- 3. record + notify


@pytest.mark.asyncio
async def test_blocked_contact_attempt_is_recorded_and_parents_notified(ctx):
    await contact_sends(ctx, GROOMING)
    (event,) = await events(ctx)
    assert event.action_taken == "blocked"
    assert event.severity == "severe"
    assert event.sender_id == ctx["contact"].id
    assert event.recipient_id == ctx["child"].id
    assert event.child_id == ctx["child"].id
    assert event.original_content == GROOMING
    assert "grooming" in event.all_categories
    assert event.parents_notified is True
    assert len(await notes(ctx, ctx["a"])) == 1
    assert len(await notes(ctx, ctx["b"])) == 1
    note = (await notes(ctx, ctx["a"]))[0]
    assert "not delivered" in note.body
    assert GROOMING not in note.body


@pytest.mark.asyncio
async def test_moderate_contact_rewrite_branch_is_recorded_and_notified(ctx):
    resp = await contact_sends(ctx, RUDE)
    assert resp.status_code == 202
    (event,) = await events(ctx)
    assert event.action_taken == "rewrite_offered"
    assert event.severity == "moderate"
    assert event.original_content == RUDE
    assert len(await notes(ctx)) == 2


@pytest.mark.asyncio
async def test_childs_moderate_slip_is_recorded_but_parents_are_not_paged(ctx):
    resp = await child_sends(ctx, RUDE)
    assert resp.status_code == 202
    (event,) = await events(ctx)
    assert event.action_taken == "rewrite_offered"
    assert await notes(ctx) == []
    payload = body(resp)
    assert payload["categories"] == []
    assert "court" not in (payload["explanation"] or "").lower()


@pytest.mark.asyncio
async def test_childs_severe_attempt_notifies_parents_without_shaming(ctx):
    await child_sends(ctx, THREAT)
    rows = await notes(ctx)
    assert len(rows) == 2
    assert "not told off" in rows[0].body


@pytest.mark.asyncio
async def test_parent_flag_notifies_only_the_other_parent(ctx):
    await parent_sends(ctx, ALIENATION)
    assert await notes(ctx, ctx["a"]) == []
    (note,) = await notes(ctx, ctx["b"])
    assert "talking down the other parent" in note.body


@pytest.mark.asyncio
async def test_parents_can_audit_events_and_strangers_cannot(ctx):
    await contact_sends(ctx, GROOMING)
    listing = await cm.get_chat_safety_events(
        family_file_id=ctx["fam"].id, child_id=None, action=None,
        skip=0, limit=50, current_user=ctx["b"], db=ctx["db"],
    )
    assert listing.total == 1
    assert listing.items[0].original_content == GROOMING

    stranger = make_user("stranger")
    with pytest.raises(HTTPException) as exc:
        await cm.get_chat_safety_events(
            family_file_id=ctx["fam"].id, child_id=None, action=None,
            skip=0, limit=50, current_user=stranger, db=ctx["db"],
        )
    assert exc.value.status_code == 403


# ---------------------------------------------------------------- 4. signed rewrite


@pytest.mark.asyncio
async def test_bare_accepted_flag_does_not_send_flagged_text(ctx):
    resp = await child_sends(ctx, RUDE, aria_accepted_rewrite=True)
    assert resp.status_code == 202
    resp = await contact_sends(ctx, RUDE, aria_accepted_rewrite=True, intervention_action="sent_anyway")
    assert resp.status_code == 202
    assert await saved(ctx) == []


@pytest.mark.asyncio
async def test_rewrite_is_sent_only_with_its_signed_token(ctx):
    ctx["ai"].mode = "flag"
    resp = await contact_sends(ctx, "You owe me a hug or I'll be very sad")
    payload = body(resp)
    assert resp.status_code == 202
    assert payload["aria_mode"] == "strict"
    assert payload["suggested_rewrite"] == KIND
    token = payload["rewrite_token"]
    assert token

    # The token is bound to the rewrite text: other text gets a fresh check.
    resp = await contact_sends(ctx, "You owe me a hug, okay?", aria_rewrite_token=token)
    assert resp.status_code == 202
    # ...and to the sender.
    resp = await child_sends(ctx, KIND, aria_rewrite_token=token)
    assert resp.status_code == 202
    assert await saved(ctx) == []

    msg = await contact_sends(ctx, KIND, aria_rewrite_token=token)
    assert msg.content == KIND
    (row,) = await saved(ctx)
    assert row.user_action == "accepted"
    assert row.is_hidden is False


@pytest.mark.asyncio
async def test_no_token_is_issued_for_a_rewrite_that_fails_the_regex_check(ctx):
    ctx["ai"].mode = "flag"
    ctx["ai"].rewrite = RUDE
    payload = body(await contact_sends(ctx, "You owe me a hug or I'll be very sad"))
    assert payload["suggested_rewrite"] is None
    assert payload["rewrite_token"] is None


# ---------------------------------------------------------------- 5. hidden text


async def _legacy_hidden(ctx):
    row = CircleMessage(
        id=new_id(), family_file_id=ctx["fam"].id, child_id=ctx["child"].id,
        sender_id=ctx["contact"].id, sender_type="circle_contact", sender_name="Grandma Jo",
        recipient_id=ctx["child"].id, recipient_type="child",
        content="SECRET HIDDEN TEXT", original_content="ORIGINAL TEXT",
        attachment_url="https://x/y.png", attachment_type="image",
        aria_analyzed=True, aria_flagged=True, aria_reason="adult reason",
        aria_suggested_rewrite="rewrite", is_hidden=True, sent_at=datetime.utcnow(),
    )
    ctx["db"].add(row)
    await ctx["db"].commit()


@pytest.mark.asyncio
async def test_child_never_receives_hidden_or_original_text(ctx):
    await _legacy_hidden(ctx)
    listing = await cm.get_conversation_messages(
        child_id=ctx["child"].id, contact_id=ctx["contact"].id,
        skip=0, limit=50, current_child=ctx["child_user"], db=ctx["db"],
    )
    dumped = listing.model_dump_json()
    assert "SECRET HIDDEN TEXT" not in dumped
    assert "ORIGINAL TEXT" not in dumped
    assert "adult reason" not in dumped
    assert "y.png" not in dumped
    assert listing.items[0].content == guard.HIDDEN_PLACEHOLDER
    assert listing.items[0].is_hidden is True

    convs = await cm.get_conversations_as_child(current_child=ctx["child_user"], db=ctx["db"])
    assert "SECRET" not in convs.model_dump_json()


@pytest.mark.asyncio
async def test_parent_still_sees_the_original_in_oversight(ctx):
    await _legacy_hidden(ctx)
    listing = await cm.get_conversation_messages_as_parent(
        child_id=ctx["child"].id, contact_id=ctx["contact"].id,
        skip=0, limit=50, current_user=ctx["a"], db=ctx["db"],
    )
    assert listing.items[0].content == "SECRET HIDDEN TEXT"
    assert listing.items[0].original_content == "ORIGINAL TEXT"


@pytest.mark.asyncio
async def test_parent_child_thread_strips_original_for_child_only(ctx):
    row = ParentChildMessage(
        family_file_id=ctx["fam"].id, child_id=ctx["child"].id, sender_id=ctx["a"].id,
        sender_type="parent", sender_name="Mum", content=fm.HIDDEN_PLACEHOLDER,
        original_content="ORIGINAL PCM TEXT", aria_analyzed=True, aria_flagged=True,
        aria_hidden=True, aria_reason="adult reason",
    )
    ctx["db"].add(row)
    await ctx["db"].commit()

    as_child = await pcm.list_thread_messages(
        child_id=ctx["child"].id, limit=50, offset=0,
        requester=("child", ctx["child"].id, ctx["child_user"]), db=ctx["db"],
    )
    dumped = as_child.model_dump_json()
    assert "ORIGINAL PCM TEXT" not in dumped and "adult reason" not in dumped
    assert as_child.items[0].content == guard.HIDDEN_PLACEHOLDER

    as_parent = await pcm.list_thread_messages(
        child_id=ctx["child"].id, limit=50, offset=0,
        requester=("parent", ctx["b"].id, ctx["b"]), db=ctx["db"],
    )
    assert as_parent.items[0].original_content == "ORIGINAL PCM TEXT"


# ---------------------------------------------------------------- 6. parent <-> child


async def pcm_parent_sends(ctx, content, token=None, user="a"):
    return await pcm.send_parent_message(
        child_id=ctx["child"].id,
        payload=ParentChildMessageCreate(content=content, aria_rewrite_token=token),
        current_user=ctx[user], db=ctx["db"],
    )


async def pcm_child_sends(ctx, content, token=None):
    return await pcm.send_child_message(
        child_id=ctx["child"].id,
        payload=ParentChildMessageCreate(content=content, aria_rewrite_token=token),
        current_child=ctx["child_user"], db=ctx["db"],
    )


@pytest.mark.asyncio
async def test_pcm_runs_the_ai_layer_in_both_directions(ctx):
    await pcm_parent_sends(ctx, "Dinner is at six, love you")
    await pcm_child_sends(ctx, "ok see you soon")
    assert ctx["ai"].calls == 2
    assert len(await saved(ctx, ParentChildMessage)) == 2


@pytest.mark.asyncio
async def test_pcm_ai_only_flag_holds_the_parents_message(ctx):
    ctx["ai"].mode = "flag"
    resp = await pcm_parent_sends(ctx, "If you loved me you would stay here")
    assert resp.status_code == 202
    assert await saved(ctx, ParentChildMessage) == []
    token = body(resp)["rewrite_token"]
    msg = await pcm_parent_sends(ctx, KIND, token=token)
    assert msg.content == KIND


@pytest.mark.asyncio
async def test_pcm_parent_alienation_is_held_and_other_parent_notified(ctx):
    resp = await pcm_parent_sends(ctx, ALIENATION)
    assert resp.status_code == 202
    assert await saved(ctx, ParentChildMessage) == []
    (event,) = await events(ctx)
    assert event.channel == "parent_child"
    assert event.original_content == ALIENATION
    assert await notes(ctx, ctx["a"]) == []
    assert len(await notes(ctx, ctx["b"])) == 1


@pytest.mark.asyncio
async def test_pcm_parent_block_category_is_refused(ctx):
    resp = await pcm_parent_sends(ctx, THREAT)
    assert resp.status_code == 422
    assert await saved(ctx, ParentChildMessage) == []


@pytest.mark.asyncio
async def test_pcm_child_distress_is_delivered_and_both_parents_told_calmly(ctx):
    msg = await pcm_child_sends(ctx, DISTRESS)
    assert msg.content == DISTRESS
    (event,) = await events(ctx)
    assert event.action_taken == "delivered_flagged"
    heads_up = [n for n in await notes(ctx) if n.notification_type == "aria_intervention"]
    assert {n.user_id for n in heads_up} == {ctx["a"].id, ctx["b"].id}
    text = (heads_up[0].title + " " + heads_up[0].body).lower()
    assert "calm" in text and "hard time" in text
    for alarm in ("urgent", "emergency", "danger", "alert", "!"):
        assert alarm not in text


@pytest.mark.asyncio
async def test_pcm_child_can_tell_their_own_parent_their_school(ctx):
    msg = await pcm_child_sends(ctx, "I go to Lincoln school")
    assert msg.content == "I go to Lincoln school"
    assert await events(ctx) == []


# ---------------------------------------------------------------- 7. AI outage


@pytest.mark.asyncio
async def test_ai_down_clean_adult_message_to_a_child_is_held(ctx):
    # SAFE-02, with ARIA 3 switched off too: an adult's message the AI could
    # not check is held (503), not delivered unreviewed.
    ctx["ai"].mode = "down"
    with pytest.raises(HTTPException) as exc:
        await contact_sends(ctx, CLEAN)
    assert exc.value.status_code == 503
    assert exc.value.detail["code"] == "message_held_for_check"
    resp = await pcm_parent_sends(ctx, "Dinner is at six, love you")
    assert resp.status_code == 503 and body(resp)["code"] == "message_held_for_check"
    assert resp.headers["retry-after"] == "60"
    assert await saved(ctx) == []
    assert await saved(ctx, ParentChildMessage) == []


@pytest.mark.asyncio
async def test_ai_down_childs_message_is_delivered_marked_unreviewed(ctx):
    ctx["ai"].mode = "down"
    await child_sends(ctx, "Hi Grandma!")
    (row,) = await saved(ctx)
    assert row.unreviewed_by_ai is True


@pytest.mark.asyncio
async def test_ai_reviewed_message_is_not_marked_unreviewed(ctx):
    await contact_sends(ctx, CLEAN)
    (row,) = await saved(ctx)
    assert row.unreviewed_by_ai is False


@pytest.mark.asyncio
async def test_ai_down_regex_still_blocks(ctx):
    ctx["ai"].mode = "down"
    assert (await contact_sends(ctx, MEETING)).status_code == 422
    assert (await contact_sends(ctx, RUDE)).status_code == 202
    assert await saved(ctx) == []


@pytest.mark.asyncio
async def test_ai_down_never_drops_a_childs_message(ctx):
    ctx["ai"].mode = "down"
    msg = await child_sends(ctx, "Hi Grandma!")
    assert msg.content == "Hi Grandma!"
    msg = await pcm_child_sends(ctx, DISTRESS)
    assert msg.content == DISTRESS


@pytest.mark.asyncio
async def test_analyser_reports_ai_unavailable(monkeypatch):
    async def nothing(*a, **k):
        return None

    monkeypatch.setattr(aria_child_chat_monitor, "_call_claude", nothing)
    result = await aria_child_chat_monitor.analyze_message_hybrid(CLEAN, "circle_contact")
    assert result.ai_unavailable is True and result.should_flag is False

    async def garbage(*a, **k):
        return "not json at all"

    monkeypatch.setattr(aria_child_chat_monitor, "_call_claude", garbage)
    result = await aria_child_chat_monitor.analyze_message_hybrid(CLEAN, "circle_contact")
    assert result.ai_unavailable is True

    async def allow(*a, **k):
        return '{"labels": [], "severity": 0.0, "action": "ALLOW"}'

    monkeypatch.setattr(aria_child_chat_monitor, "_call_claude", allow)
    result = await aria_child_chat_monitor.analyze_message_hybrid(CLEAN, "circle_contact")
    assert result.ai_unavailable is False


# ---------------------------------------------------------------- 8. pictures


@pytest.mark.asyncio
async def test_arbitrary_attachment_url_is_rejected(ctx):
    with pytest.raises(HTTPException) as exc:
        await contact_sends(
            ctx, "look at this", attachment_url="https://evil.example/x.png",
            attachment_type="image",
        )
    assert exc.value.status_code == 400
    assert await saved(ctx) == []


@pytest.mark.asyncio
async def test_checked_upload_can_be_sent_only_by_its_uploader(ctx, storage, monkeypatch):
    image_verdict(monkeypatch, {"action": "ALLOW", "labels": [], "severity": 0.0})
    out = await cm.upload_circle_attachment_as_contact(
        file=upload_file(), child_id=ctx["child"].id,
        current_circle_user=ctx["circle_user"], db=ctx["db"],
    )
    assert f"circle-messages/circle_contact/{ctx['contact'].id}/" in out["url"]
    assert len(await saved(ctx, CircleMessageUpload)) == 1

    # Someone else's upload URL is not accepted.
    with pytest.raises(HTTPException):
        await child_sends(ctx, "pic", attachment_url=out["url"], attachment_type="image")

    msg = await contact_sends(
        ctx, "A picture for you", attachment_url=out["url"], attachment_type="file",
        attachment_name="spoofed.exe", attachment_size=1,
    )
    # The reply carries a freshly signed link to the stored path.
    assert out["url"] in msg.attachment_url and "token=read" in msg.attachment_url
    assert msg.attachment_type == "image"
    assert msg.attachment_name == "pic.png"


@pytest.mark.asyncio
async def test_unsafe_picture_is_refused_recorded_and_parents_notified(ctx, storage, monkeypatch):
    image_verdict(monkeypatch, {"action": "BLOCK", "labels": [], "severity": 1.0, "explanation": "Nudity"})
    with pytest.raises(HTTPException) as exc:
        await cm.upload_circle_attachment_as_contact(
            file=upload_file(), child_id=ctx["child"].id,
            current_circle_user=ctx["circle_user"], db=ctx["db"],
        )
    assert exc.value.status_code == 422
    assert len(storage["deleted"]) == 1
    assert await saved(ctx, CircleMessageUpload) == []
    (event,) = await events(ctx)
    assert event.action_taken == "image_refused" and event.severity == "severe"
    assert len(await notes(ctx)) == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "verdict",
    [
        {"action": "ALLOW", "error": "timeout"},
        RuntimeError("vision down"),
        {"action": "SOMETHING_NEW"},
    ],
)
async def test_picture_that_cannot_be_checked_is_refused(ctx, storage, monkeypatch, verdict):
    image_verdict(monkeypatch, verdict)
    for call in (
        lambda: cm.upload_circle_attachment_as_contact(
            file=upload_file(), child_id=ctx["child"].id,
            current_circle_user=ctx["circle_user"], db=ctx["db"],
        ),
        lambda: cm.upload_circle_attachment(
            file=upload_file(), child_id=ctx["child"].id,
            current_user=ctx["a"], db=ctx["db"],
        ),
        lambda: cm.upload_circle_attachment_as_child(
            file=upload_file(), current_child=ctx["child_user"], db=ctx["db"],
        ),
    ):
        with pytest.raises(HTTPException) as exc:
            await call()
        assert exc.value.status_code == 503
    assert len(storage["deleted"]) == 3
    assert await saved(ctx, CircleMessageUpload) == []


# ---------------------------------------------------------------- SOS still works


@pytest.mark.asyncio
async def test_child_sos_reaches_both_parents(ctx):
    out = await cm.child_sos(body={"context": "chat"}, current_child=ctx["child_user"], db=ctx["db"])
    assert out["parents_notified"] == 2
    assert {p["user_id"] for p in ctx["pushes"]} == {ctx["a"].id, ctx["b"].id}


@pytest.mark.asyncio
async def test_child_can_report_and_block_a_contact(ctx):
    out = await cm.child_report_contact(
        contact_id=ctx["contact"].id, body=None, current_child=ctx["child_user"], db=ctx["db"]
    )
    assert out["blocked"] is True
    assert ctx["contact"].is_active is False
