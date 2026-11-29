"""The text that gets SAVED must be moderated, and strict mode can't be skipped by a flag.

Regressions:
- `intervention_action.final_message` replaced the analysed content and was never
  checked, so a mild message could carry a threat in final_message.
- `aria_accepted_rewrite=true` alone skipped strict mode ("send original anyway").
"""

import pytest
import pytest_asyncio
from fastapi import BackgroundTasks, HTTPException

from tests.security._fixtures import make_family, make_session, make_user

from app.api.v1.endpoints import messages as messages_endpoint
from app.core.config import settings
from app.schemas.message import InterventionAction, MessageCreate
from app.services.aria import aria_service
from app.services.aria_send_guard import (
    token_for_issued_rewrite,
    verify_rewrite_token,
)

MILD = "You never listen to me"  # regex: flagged, not blocked
THREAT = "I will kill you if you show up"  # regex: block_send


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

    monkeypatch.setattr(aria_service, "log_event", _noop)
    yield {"db": db, "a": a, "b": b, "fam": fam}
    await db.close()
    await engine.dispose()


async def _send(ctx, **fields):
    data = MessageCreate(
        family_file_id=ctx["fam"].id,
        recipient_id=ctx["b"].id,
        **fields,
    )
    return await messages_endpoint.send_message(
        message_data=data,
        background_tasks=BackgroundTasks(),
        db=ctx["db"],
        current_user=ctx["a"],
    )


@pytest.mark.asyncio
async def test_threat_in_final_message_is_blocked(ctx):
    with pytest.raises(HTTPException) as exc:
        await _send(
            ctx,
            content=MILD,
            aria_accepted_rewrite=True,
            intervention_action=InterventionAction(action="modified", final_message=THREAT),
        )
    assert exc.value.status_code == 400
    assert "blocked" in exc.value.detail.lower()


@pytest.mark.asyncio
async def test_strict_mode_ignores_bare_accepted_flag(ctx):
    ctx["fam"].aria_mode = "strict"
    await ctx["db"].commit()
    with pytest.raises(HTTPException) as exc:
        await _send(ctx, content=MILD, aria_accepted_rewrite=True)
    assert exc.value.status_code == 400
    assert "strict" in exc.value.detail.lower()


@pytest.mark.asyncio
async def test_strict_mode_rejects_flagged_replacement_text(ctx):
    ctx["fam"].aria_mode = "strict"
    await ctx["db"].commit()
    with pytest.raises(HTTPException) as exc:
        await _send(
            ctx,
            content=MILD,
            aria_accepted_rewrite=True,
            aria_rewrite_token=token_for_issued_rewrite(
                ctx["a"].id, ctx["fam"].id, MILD
            ),
            intervention_action=InterventionAction(
                action="rejected", final_message="You are so stupid"
            ),
        )
    assert exc.value.status_code == 400


def test_rewrite_token_binds_user_family_and_text():
    token = token_for_issued_rewrite("u1", "f1", "Can we talk about pickup & dropoff?")
    sanitized = "Can we talk about pickup &amp; dropoff?"  # what MessageCreate stores
    assert verify_rewrite_token(token, "u1", "f1", sanitized)
    assert not verify_rewrite_token(token, "u2", "f1", sanitized)
    assert not verify_rewrite_token(token, "u1", "f2", sanitized)
    assert not verify_rewrite_token(token, "u1", "f1", "Something else")
    assert not verify_rewrite_token(None, "u1", "f1", sanitized)
