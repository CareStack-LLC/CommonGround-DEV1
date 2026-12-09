"""Co-parent messaging regressions (found by scripts/e2e/messaging_walkthrough.py).

- A block-level message ARIA held for rewording (e.g. the AI cleared a pattern
  block) could still be sent as written with "send anyway", or by skipping the
  202 with aria_accepted_rewrite=True.
- The recipient got no in-app notification or email for a new message.
- The recipient could read the sender's pre-ARIA wording (original_content).
- The other parent could attach files to someone else's message, and files
  could be added to (or deleted from) a message long after it was sent.
- A message could be linked to another family's agreement (500 on a bad id).
- "&", "<" and ">" were stored HTML-escaped ("5 &amp; 6").
"""

import io
import json
from datetime import datetime, timedelta

import pytest
import pytest_asyncio
from fastapi import BackgroundTasks, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user

from app.api.v1.endpoints import messages as ep
from app.core.config import settings
from app.models.message import Message, MessageFlag
from app.models.message_attachment import MessageAttachment
from app.models.notification import Notification
from app.schemas.message import InterventionAction, MessageCreate
from app.services.aria import aria_service
from app.services.notification_service import NotificationService
from app.utils.sanitize import sanitize_plain_text

THREAT = "I will kill you if you take the kids again"  # pattern block; stub AI "clears" it
CALM = "Please don't change the schedule without talking to me first."


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b, c = make_user("a"), make_user("b"), make_user("c")
    fam = make_family(a, b)
    fam.aria_enabled = True
    fam.aria_mode = "standard"
    other = make_family(c, None)
    db.add_all([a, b, c, fam, other])
    await db.commit()

    # ARIA 3 with the test stub: Claude "allows" and confidently clears
    # pattern blocks, so THREAT comes back as REWRITE at block-level severity.
    monkeypatch.setattr(settings, "ARIA3_ENABLED", True, raising=False)
    monkeypatch.setattr(settings, "ARIA3_TEST_STUB", True, raising=False)

    async def _noop(*args, **kwargs):
        return None

    monkeypatch.setattr(aria_service, "log_event", _noop)
    monkeypatch.setattr(aria_service, "generate_contextual_rewrite", _noop)
    emails = []
    monkeypatch.setattr(NotificationService, "_dispatch_email",
                        lambda self, db, nid: emails.append(nid))
    yield {"db": db, "a": a, "b": b, "c": c, "fam": fam, "other": other, "emails": emails}
    await db.close()
    await engine.dispose()


async def _send(ctx, user=None, to=None, **fields):
    data = MessageCreate(family_file_id=ctx["fam"].id, recipient_id=(to or ctx["b"]).id, **fields)
    return await ep.send_message(message_data=data, background_tasks=BackgroundTasks(),
                                 db=ctx["db"], current_user=user or ctx["a"])


async def _unread_notes(ctx, user):
    rows = await ctx["db"].execute(select(Notification).where(
        Notification.user_id == user.id,
        Notification.notification_type == ep.COPARENT_MESSAGE_NOTIFICATION,
        Notification.is_read.is_(False)))
    return rows.scalars().all()


# ---- held for rewording ------------------------------------------------------

@pytest.mark.asyncio
async def test_block_level_message_is_held_not_sendable_as_written(ctx):
    resp = await _send(ctx, content=THREAT)
    assert isinstance(resp, JSONResponse) and resp.status_code == 202
    body = json.loads(resp.body)
    assert body["severity"] == "severe" and body["can_send_anyway"] is False

    with pytest.raises(HTTPException) as e:  # "send anyway"
        await _send(ctx, content=THREAT, aria_accepted_rewrite=True,
                    aria_intervention_token=body["intervention_token"],
                    intervention_action=InterventionAction(action="sent_anyway", final_message=THREAT))
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:  # skipping the 202 entirely
        await _send(ctx, content=THREAT, aria_accepted_rewrite=True)
    assert e.value.status_code == 400
    assert (await ctx["db"].execute(select(Message))).scalars().all() == []

    msg = await _send(ctx, content=CALM, aria_accepted_rewrite=True,
                      aria_intervention_token=body["intervention_token"],
                      intervention_action=InterventionAction(action="modified", final_message=CALM))
    assert msg.content == CALM
    [flag] = (await ctx["db"].execute(
        select(MessageFlag).where(MessageFlag.message_id == msg.id))).scalars().all()
    assert flag.user_action == "modified"


@pytest.mark.asyncio
async def test_ordinary_flag_still_offers_send_anyway(ctx):
    resp = await _send(ctx, content="You are a stupid idiot [aria-test:offline]")
    body = json.loads(resp.body)
    assert resp.status_code == 202 and body["can_send_anyway"] is True
    assert body["analysis_degraded"] is True


# ---- notifications -----------------------------------------------------------

@pytest.mark.asyncio
async def test_recipient_gets_one_notification_until_they_read(ctx):
    await _send(ctx, content="Pickup at 5?")
    await _send(ctx, content="And bring the coat.")
    [note] = await _unread_notes(ctx, ctx["b"])
    assert note.family_file_id == ctx["fam"].id
    assert "Pickup" not in note.body and "coat" not in note.body  # no message text
    assert ctx["emails"] == [note.id]
    assert await _unread_notes(ctx, ctx["a"]) == []

    await ep.mark_messages_as_read(family_file_id=ctx["fam"].id, db=ctx["db"], current_user=ctx["b"])
    assert await _unread_notes(ctx, ctx["b"]) == []
    await _send(ctx, content="Thanks!")
    assert len(await _unread_notes(ctx, ctx["b"])) == 1


# ---- what the recipient sees -------------------------------------------------

@pytest.mark.asyncio
async def test_original_wording_is_only_shown_to_the_sender(ctx):
    msg = Message(family_file_id=ctx["fam"].id, sender_id=ctx["a"].id, recipient_id=ctx["b"].id,
                  content="calm", content_hash="x", original_content="hostile",
                  sent_at=datetime.utcnow())
    ctx["db"].add(msg)
    await ctx["db"].commit()
    as_b = await ep.list_messages_by_family_file(family_file_id=ctx["fam"].id, limit=100, offset=0,
                                                 db=ctx["db"], current_user=ctx["b"])
    as_a = await ep.list_messages_by_family_file(family_file_id=ctx["fam"].id, limit=100, offset=0,
                                                 db=ctx["db"], current_user=ctx["a"])
    assert as_b[0].original_content is None
    assert as_a[0].original_content == "hostile"


@pytest.mark.asyncio
async def test_ampersands_and_angle_brackets_are_stored_as_typed(ctx):
    msg = await _send(ctx, content="Pickup 5 & 6 <3")
    assert msg.content == "Pickup 5 & 6 <3"


def test_sanitize_plain_text_still_strips_tags():
    assert sanitize_plain_text("<script>alert(1)</script>hi & bye") == "alert(1)hi & bye"
    assert "<script" not in sanitize_plain_text("&lt;script&gt;x&lt;/script&gt;")
    assert sanitize_plain_text("a -> b") == "a -> b"


# ---- record integrity --------------------------------------------------------

@pytest.mark.asyncio
async def test_foreign_agreement_id_is_refused(ctx):
    from app.models.agreement import Agreement

    foreign = Agreement(family_file_id=ctx["other"].id, title="Theirs")
    ctx["db"].add(foreign)
    await ctx["db"].commit()
    for agreement_id in (foreign.id, "does-not-exist"):
        with pytest.raises(HTTPException) as e:
            await _send(ctx, content="hi", agreement_id=agreement_id)
        assert e.value.status_code == 400


def _upload():
    return UploadFile(filename="note.txt", file=io.BytesIO(b"hello"),
                      headers={"content-type": "text/plain"})


@pytest.mark.asyncio
async def test_only_sender_attaches_and_only_while_sending(ctx):
    msg = await _send(ctx, content="See attached")
    with pytest.raises(HTTPException) as e:
        await ep.upload_message_attachment(message_id=msg.id, file=_upload(), db=ctx["db"],
                                           current_user=ctx["b"])
    assert e.value.status_code == 403

    row = await ctx["db"].get(Message, msg.id)
    row.sent_at = datetime.utcnow() - timedelta(hours=1)
    await ctx["db"].commit()
    with pytest.raises(HTTPException) as e:
        await ep.upload_message_attachment(message_id=msg.id, file=_upload(), db=ctx["db"],
                                           current_user=ctx["a"])
    assert e.value.status_code == 409


@pytest.mark.asyncio
async def test_sent_attachment_cannot_be_deleted(ctx):
    msg = await _send(ctx, content="See attached")
    att = MessageAttachment(message_id=msg.id, family_file_id=ctx["fam"].id, file_name="a.pdf",
                            file_type="application/pdf", file_size=1, file_category="document",
                            storage_path="p", storage_url="u", sha256_hash="h",
                            uploaded_by=ctx["a"].id,
                            uploaded_at=datetime.utcnow() - timedelta(days=1))
    ctx["db"].add(att)
    await ctx["db"].commit()
    with pytest.raises(HTTPException) as e:
        await ep.delete_message_attachment(attachment_id=att.id, db=ctx["db"], current_user=ctx["a"])
    assert e.value.status_code == 409
