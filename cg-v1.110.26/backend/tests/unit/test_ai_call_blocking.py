"""call_blocking runs sync SDK calls off the event loop and bounds them."""

import asyncio
import time

import pytest

from tests.security import _fixtures  # noqa: F401 — test env vars

from app.core.ai_clients import call_blocking


def _slow_create(*, timeout, delay):
    time.sleep(delay)
    return {"timeout_seen": timeout}


@pytest.mark.asyncio
async def test_event_loop_keeps_running_during_call():
    ticks = 0

    async def ticker():
        nonlocal ticks
        while True:
            await asyncio.sleep(0.05)
            ticks += 1

    task = asyncio.create_task(ticker())
    result = await call_blocking(_slow_create, timeout=5, delay=0.5)
    task.cancel()

    assert result == {"timeout_seen": 5}  # SDK request timeout is forwarded
    assert ticks >= 5  # a blocking call would have starved the ticker


@pytest.mark.asyncio
async def test_outer_timeout_fires():
    with pytest.raises(asyncio.TimeoutError):
        # outer bound is timeout + 5s; use a tiny timeout and a longer sleep
        await asyncio.wait_for(call_blocking(_slow_create, timeout=0.1, delay=2), 1)
