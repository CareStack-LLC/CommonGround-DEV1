"""Accepting an ARIA rewrite is recorded as an outcome on the intervention.

Regression: the 202 intercept saved nothing, and the resent rewrite is clean,
so no MessageFlag was written and "accepted" was never captured. The 202 now
carries a signed ``intervention_token``; the resend returns it with
``intervention_action`` and the outcome is stored as a MessageFlag.
"""

import hashlib
import json

import pytest
import pytest_asyncio
from fastapi import BackgroundTasks
from fastapi.responses import JSONResponse
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user

from app.api.v1.endpoints import messages as messages_endpoint
from app.core.config import settings
from app.models.message import MessageFlag
from app.schemas.message import InterventionAction, MessageCreate
from app.services.aria import aria_service
from app.services.aria_send_guard import (
    make_intervention_token,
    read_intervention_token,
    token_for_issued_rewrite,
)

MILD = "You never listen to me"  # regex: flagged, not blocked
REWRITE = "I'd like us to talk about pickup times."


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    fam.aria_enabled = True
    fam.aria_provider = "regex"  # deterministic: no LLM calls in tests
    fam.aria_mode = "standard"
    db.add_all([a, b, fam])
    await db.commit()

    monkeypatch.setattr(settings, "ARIA_V2_ENABLED", False, raising=False)

    async def _noop(*args, **kwargs):
        return None

    async def _rewrite(*args, **kwargs):
        return REWRITE

    monkeypatch.setattr(aria_service, "log_event", _noop)
    monkeypatch.setattr(aria_service, "generate_contextual_rewrite", _rewrite)
    yield {"db": db, "a": a, "b": b, "fam": fam}
    await db.close()
    await engine.dispose()


async def _send(ctx, user=None, **fields):
    data = MessageCreate(family_file_id=ctx["fam"].id, recipient_id=ctx["b"].id, **fields)
    return await messages_endpoint.send_message(
        message_data=data, background_tasks=BackgroundTasks(), db=ctx["db"],
        current_user=user or ctx["a"],
    )


async def _intercept(ctx):
    resp = await _send(ctx, content=MILD)
    assert isinstance(resp, JSONResponse) and resp.status_code == 202
    body = json.loads(resp.body)
    assert body["suggested_rewrite"] == REWRITE
    assert body["intervention_token"]
    return body


async def _flags(ctx, message_id):
    rows = await ctx["db"].execute(select(MessageFlag).where(MessageFlag.message_id == message_id))
    return rows.scalars().all()


def _sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


@pytest.mark.asyncio
async def test_accepted_rewrite_records_accepted_outcome(ctx):
    body = await _intercept(ctx)
    msg = await _send(
        ctx, content=REWRITE, aria_accepted_rewrite=True,
        aria_rewrite_token=body["rewrite_token"],
        aria_intervention_token=body["intervention_token"],
        intervention_action=InterventionAction(action="accepted"),
    )
    assert msg.content == REWRITE
    [flag] = await _flags(ctx, msg.id)
    assert flag.user_action == "accepted"
    assert flag.original_content_hash == _sha(MILD)  # the intercepted text, not the rewrite
    assert flag.final_content_hash == _sha(REWRITE)
    assert flag.suggested_content == REWRITE
    assert flag.toxicity_score == body["toxicity_score"]
    assert flag.categories == body["categories"]


@pytest.mark.asyncio
async def test_edited_rewrite_is_recorded_as_modified(ctx):
    body = await _intercept(ctx)
    edited = "Could we talk about pickup times this week?"
    msg = await _send(
        ctx, content=edited, aria_accepted_rewrite=True,
        aria_intervention_token=body["intervention_token"],
        # A client claiming "accepted" without ARIA's exact wording is downgraded.
        intervention_action=InterventionAction(action="accepted"),
    )
    [flag] = await _flags(ctx, msg.id)
    assert flag.user_action == "modified"
    assert flag.final_content_hash == _sha(edited)


@pytest.mark.asyncio
async def test_own_rewrite_after_dismissing_is_rejected(ctx):
    body = await _intercept(ctx)
    msg = await _send(
        ctx, content="Can we find a time to talk?",
        aria_intervention_token=body["intervention_token"],
        intervention_action=InterventionAction(action="rejected"),
    )
    [flag] = await _flags(ctx, msg.id)
    assert flag.user_action == "rejected"


@pytest.mark.asyncio
async def test_sent_anyway_records_against_the_intercept(ctx):
    body = await _intercept(ctx)
    msg = await _send(
        ctx, content=MILD, aria_accepted_rewrite=True,
        aria_intervention_token=body["intervention_token"],
        intervention_action=InterventionAction(action="sent_anyway", final_message=MILD),
    )
    [flag] = await _flags(ctx, msg.id)
    assert flag.user_action == "sent_anyway"
    assert flag.original_content_hash == _sha(MILD)


@pytest.mark.asyncio
async def test_no_token_or_someone_elses_token_records_nothing(ctx):
    body = await _intercept(ctx)
    msg = await _send(
        ctx, content=REWRITE, aria_accepted_rewrite=True,
        intervention_action=InterventionAction(action="accepted"),
    )
    assert await _flags(ctx, msg.id) == []

    # A tampered token is ignored (another sender's token: see the unit test below).
    tampered = body["intervention_token"][:-1] + ("0" if body["intervention_token"][-1] != "0" else "1")
    msg = await _send(
        ctx, content=REWRITE, aria_intervention_token=tampered,
        intervention_action=InterventionAction(action="accepted"),
    )
    assert await _flags(ctx, msg.id) == []


def test_intervention_token_binds_sender_family_and_signature():
    tok = make_intervention_token("u1", "f1", "orig", 0.5, ["hostility"], "why", "rw")
    payload = read_intervention_token(tok, "u1", "f1")
    assert payload["oh"] == _sha("orig") and payload["c"] == ["hostility"] and payload["r"] == "rw"
    assert read_intervention_token(tok, "u2", "f1") is None
    assert read_intervention_token(tok, "u1", "f2") is None
    assert read_intervention_token(tok + "x", "u1", "f1") is None
    assert read_intervention_token(None, "u1", "f1") is None
    assert read_intervention_token("garbage", "u1", "f1") is None


def test_stale_intervention_token_is_ignored(monkeypatch):
    import time as _time

    tok = make_intervention_token("u1", "f1", "orig", 0.5, [], None, None)
    real = _time.time
    monkeypatch.setattr(_time, "time", lambda: real() + 2 * 24 * 3600)
    assert read_intervention_token(tok, "u1", "f1") is None
