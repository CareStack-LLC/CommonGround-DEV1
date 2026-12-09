"""SAFE-02: messages to children are checked before delivery, and held when
the check can't run, on both channels (parent-child inbox and Circle chat).

With ARIA 3 on (production) and no AI key at all, every adult->child send is
refused with 503 ``message_held_for_check`` and nothing is saved; a child's
own message still goes through. The legacy pipeline (ARIA 3 off) holds too:
tests/security/test_kids_chat_moderation.py::test_ai_down_clean_adult_message_to_a_child_is_held.

ARIA3_TEST_STUB (the proof suite's stand-in for Claude) is refused outside
development/test, so it can't switch the check off in production.
"""

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from tests.security.test_kids_chat_moderation import (  # noqa: F401  (ctx is a fixture)
    CLEAN,
    body,
    child_sends,
    contact_sends,
    ctx,
    parent_sends,
    pcm_child_sends,
    pcm_parent_sends,
    saved,
)

from app.core.config import ARIA3_TEST_OUTAGE_MARKER, Settings, settings
from app.models.circle_message import CircleMessage
from app.models.parent_child_message import ParentChildMessage
from app.services.aria3 import classifier


@pytest.fixture
def aria3_without_key(monkeypatch):
    monkeypatch.setattr(settings, "ARIA3_ENABLED", True)
    monkeypatch.setattr(settings, "ARIA3_TEST_STUB", False)
    monkeypatch.setattr(settings, "ARIA_ANTHROPIC_API_KEY", None)
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", None)

    async def no_network(*a, **k):  # belt and braces: never reach Anthropic
        raise AssertionError("no AI call expected without a key")

    monkeypatch.setattr("app.core.ai_clients.get_aria_anthropic", no_network)


def _assert_held_exc(exc):
    assert exc.value.status_code == 503
    assert exc.value.detail["code"] == "message_held_for_check"
    assert exc.value.headers["Retry-After"] == "60"


@pytest.mark.asyncio
async def test_parent_to_child_inbox_is_held_without_ai(ctx, aria3_without_key):  # noqa: F811
    resp = await pcm_parent_sends(ctx, "Dinner is at six, love you")
    assert resp.status_code == 503
    assert body(resp)["code"] == "message_held_for_check"
    assert resp.headers["retry-after"] == "60"
    assert await saved(ctx, ParentChildMessage) == []


@pytest.mark.asyncio
async def test_circle_chat_to_child_is_held_without_ai(ctx, aria3_without_key):  # noqa: F811
    with pytest.raises(HTTPException) as exc:
        await contact_sends(ctx, CLEAN)
    _assert_held_exc(exc)
    with pytest.raises(HTTPException) as exc:
        await parent_sends(ctx, CLEAN)
    _assert_held_exc(exc)
    assert await saved(ctx, CircleMessage) == []


@pytest.mark.asyncio
async def test_a_childs_message_is_never_held(ctx, aria3_without_key):  # noqa: F811
    msg = await pcm_child_sends(ctx, "can we have pizza")
    assert msg.content == "can we have pizza"
    msg = await child_sends(ctx, "Hi Grandma!")
    assert msg.content == "Hi Grandma!"


@pytest.mark.asyncio
async def test_patterns_still_block_while_the_ai_is_down(ctx, aria3_without_key):  # noqa: F811
    resp = await pcm_parent_sends(ctx, "This is our little secret, don't tell your mom")
    assert resp.status_code == 422
    assert await saved(ctx, ParentChildMessage) == []


# --- the test stub ------------------------------------------------------------


def test_test_stub_cannot_be_switched_on_in_production():
    base = dict(SECRET_KEY="x" * 32, DATABASE_URL="postgresql+asyncpg://u:p@h/d",
                SUPABASE_URL="https://x.supabase.co", SUPABASE_ANON_KEY="x",
                SUPABASE_SERVICE_KEY="x", _env_file=None)
    for env in ("production", "staging"):
        with pytest.raises(ValidationError):
            Settings(ENVIRONMENT=env, ARIA3_TEST_STUB=True, **base)
    assert Settings(ENVIRONMENT="development", ARIA3_TEST_STUB=True, **base).ARIA3_TEST_STUB


@pytest.mark.asyncio
async def test_test_stub_holds_marked_messages_and_is_inert_in_production(ctx, aria3_without_key, monkeypatch):  # noqa: F811
    monkeypatch.setattr(settings, "ARIA3_TEST_STUB", True)
    ok = await pcm_parent_sends(ctx, "Story at seven?")
    assert ok.content == "Story at seven?"
    held = await pcm_parent_sends(ctx, f"Story at seven? {ARIA3_TEST_OUTAGE_MARKER}")
    assert held.status_code == 503 and body(held)["code"] == "message_held_for_check"

    # Even if the flag were somehow set at runtime in production, it gives no verdict.
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    with pytest.raises(classifier.AIUnavailable):
        await classifier.classify("hello", classifier.Direction.PARENT_TO_CHILD)
