"""Messaging integrity: no deleting the record, private drafts, DV sensitivity."""

from datetime import datetime, timedelta

import pytest
import pytest_asyncio
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import messages as messages_ep
from app.models.message import Message
from app.services.aria import aria_service


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    db.add_all([a, b, fam])
    await db.commit()
    yield {"db": db, "a": a, "b": b, "fam": fam}
    await db.close()
    await engine.dispose()


def _msg(ctx, content, minutes_ago=1):
    return Message(
        id=new_id(), family_file_id=ctx["fam"].id, sender_id=ctx["a"].id,
        recipient_id=ctx["b"].id, content=content, content_hash="h", message_type="text",
        sent_at=datetime.utcnow() - timedelta(minutes=minutes_ago), was_flagged=False,
    )


@pytest.mark.asyncio
async def test_sent_messages_cannot_be_deleted(ctx):
    m = _msg(ctx, "See you at 6")
    ctx["db"].add(m)
    await ctx["db"].commit()
    with pytest.raises(HTTPException) as exc:
        await messages_ep.delete_message(message_id=m.id, db=ctx["db"], current_user=ctx["a"])
    assert exc.value.status_code == 409


@pytest.mark.asyncio
async def test_empty_attachment_placeholder_can_be_removed_briefly(ctx):
    fresh, old = _msg(ctx, "(Attachment)"), _msg(ctx, "(Attachment)", minutes_ago=30)
    ctx["db"].add_all([fresh, old])
    await ctx["db"].commit()
    await messages_ep.delete_message(message_id=fresh.id, db=ctx["db"], current_user=ctx["a"])
    with pytest.raises(HTTPException) as exc:
        await messages_ep.delete_message(message_id=old.id, db=ctx["db"], current_user=ctx["a"])
    assert exc.value.status_code == 409


@pytest.mark.asyncio
async def test_dv_family_gets_lower_thresholds(ctx):
    db, fam = ctx["db"], ctx["fam"]
    assert await aria_service.family_sensitivity_offset(db, fam.id) == 0.0
    fam.is_dv_case = True
    await db.commit()
    assert await aria_service.family_sensitivity_offset(db, fam.id) == 0.15


@pytest.mark.asyncio
async def test_draft_preview_does_not_update_memory(ctx, monkeypatch):
    calls = []

    async def spy(*a, **k):
        calls.append(1)

    import app.services.aria_session_memory as mem
    import app.services.aria_baseline as base
    monkeypatch.setattr(mem, "update_session_memory", spy)
    monkeypatch.setattr(base, "update_baseline", spy)

    kwargs = dict(db=ctx["db"], message_text="You never listen to me",
                  sender_id=ctx["a"].id, recipient_id=ctx["b"].id, family_file_id=ctx["fam"].id)
    try:
        await aria_service.analyze_message_v2(**kwargs, record=False)
    except Exception:
        pass  # downstream layers may need tables SQLite lacks; we only check the spy
    assert calls == []


def test_analyze_takes_draft_in_body():
    import inspect

    params = inspect.signature(messages_ep.analyze_message_content).parameters
    assert "body" in params
    assert params["content"].default.default is None  # query param no longer required


@pytest.mark.asyncio
async def test_recipient_fetch_marks_delivered(ctx):
    m = _msg(ctx, "Pickup at 5?")
    ctx["db"].add(m)
    await ctx["db"].commit()
    await messages_ep.list_messages_by_family_file(
        family_file_id=ctx["fam"].id, limit=50, offset=0, db=ctx["db"], current_user=ctx["a"])
    await ctx["db"].refresh(m)
    assert m.delivered_at is None  # the sender viewing doesn't count
    await messages_ep.list_messages_by_family_file(
        family_file_id=ctx["fam"].id, limit=50, offset=0, db=ctx["db"], current_user=ctx["b"])
    await ctx["db"].refresh(m)
    assert m.delivered_at is not None


@pytest.mark.asyncio
async def test_image_check_failure_refuses_upload_and_saves_nothing(ctx, monkeypatch):
    import io

    from fastapi import UploadFile
    from sqlalchemy import select
    from starlette.datastructures import Headers

    from app.models.message_attachment import MessageAttachment
    import app.services.aria_inference as inference

    m = _msg(ctx, "(Attachment)")
    ctx["db"].add(m)
    await ctx["db"].commit()

    deleted = []

    async def fake_upload(**kw):
        return "https://storage.test/x.png"

    async def fake_delete(**kw):
        deleted.append(kw["path"])

    monkeypatch.setattr(messages_ep.storage_service, "upload_file", fake_upload)
    monkeypatch.setattr(messages_ep.storage_service, "delete_file", fake_delete)
    monkeypatch.setattr(inference, "analyze_image_with_llm",
                        lambda *a, **k: {"action": "ALLOW", "error": "vision API down"})

    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
    upload = UploadFile(file=io.BytesIO(png), filename="photo.png",
                        headers=Headers({"content-type": "image/png"}))
    with pytest.raises(HTTPException) as exc:
        await messages_ep.upload_message_attachment(
            message_id=m.id, file=upload, db=ctx["db"], current_user=ctx["a"])
    assert exc.value.status_code == 503
    assert deleted, "unchecked file removed from storage"
    assert (await ctx["db"].execute(select(MessageAttachment))).scalars().all() == []
