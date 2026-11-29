"""Notifications return immediately; the email goes out in the background."""

import asyncio
import time

import pytest
import pytest_asyncio

from tests.security._fixtures import make_session, make_user

from app.models.notification import Notification
from app.services import notification_service as ns


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    user = make_user("a")
    db.add(user)
    await db.commit()
    yield {"db": db, "user": user}
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_slow_email_does_not_block_create(ctx, monkeypatch):
    calls = []

    async def slow_send(self, session, notification):
        await asyncio.sleep(1.0)
        calls.append(notification.id)
        return True

    monkeypatch.setattr(ns.NotificationService, "_send_email_for", slow_send)
    svc = ns.NotificationService()

    started = time.perf_counter()
    n = await svc.create(ctx["db"], user_id=ctx["user"].id, notification_type="other",
                         title="Swap request", body="Sam asked to swap")
    assert time.perf_counter() - started < 0.5
    assert calls == []

    await asyncio.gather(*list(ns._EMAIL_TASKS))
    assert calls == [n.id]
    await ctx["db"].refresh(n)
    assert n.email_sent is True


@pytest.mark.asyncio
async def test_email_failure_is_swallowed(ctx, monkeypatch):
    async def boom(self, session, notification):
        raise RuntimeError("provider down")

    monkeypatch.setattr(ns.NotificationService, "_send_email_for", boom)
    n = await ns.NotificationService().create(
        ctx["db"], user_id=ctx["user"].id, notification_type="other", title="t", body="b")
    await asyncio.gather(*list(ns._EMAIL_TASKS))
    await ctx["db"].refresh(n)
    assert not n.email_sent
