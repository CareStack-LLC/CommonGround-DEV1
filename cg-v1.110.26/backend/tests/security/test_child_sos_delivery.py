"""SAFE-01: a child's "I need help" reaches both parents even with push off.

Push is a bonus. Every alert lands in each parent's in-app inbox and goes
out by email (critical: retried from the outbox). The child is only told
"your parents know" when at least one parent was actually told.
"""
from __future__ import annotations

from datetime import date
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import circle_messages as cm
from app.models.child import Child
from app.models.kidcoms import ChildUser
from app.models.notification import Notification, NotificationType
from app.services import notification_service as ns


@pytest_asyncio.fixture
async def sos(monkeypatch):
    engine, db = await make_session()
    a, b = make_user("alex"), make_user("blair")
    family = make_family(a, b)
    child = Child(id=new_id(), family_file_id=family.id, first_name="Robin",
                  last_name="Test", date_of_birth=date(2018, 5, 1))
    cu = ChildUser(id=new_id(), child_id=child.id, family_file_id=family.id,
                   username="robin", is_active=True)
    db.add_all([a, b, family])
    await db.commit()
    db.add_all([child, cu])
    await db.commit()

    sent = SimpleNamespace(push=[], emails=[])

    async def no_push_subscriptions(**kw):
        # Push is off for both parents: nothing is delivered that way.
        sent.push.append(kw["user_id"])
        return 0

    def capture_email(self, _db, notification_id):
        sent.emails.append(notification_id)

    monkeypatch.setattr(cm.push_service, "send_notification", no_push_subscriptions)
    monkeypatch.setattr(ns.NotificationService, "_dispatch_email", capture_email)
    yield SimpleNamespace(db=db, a=a, b=b, family=family, cu=cu, sent=sent)
    await db.close()
    await engine.dispose()


async def _inbox(db, user_id):
    rows = await db.execute(
        select(Notification).where(
            Notification.user_id == user_id,
            Notification.notification_type == NotificationType.CHILD_SOS.value,
        )
    )
    return rows.scalars().all()


@pytest.mark.asyncio
async def test_help_reaches_both_parents_in_app_and_by_email_with_push_off(sos):
    out = await cm.child_sos(
        body={"context": "chat", "note": "someone was mean"}, current_child=sos.cu, db=sos.db
    )
    assert out["sent"] is True and out["parents_notified"] == 2
    assert out["push_sent"] == 0 and out["email_sent"] is True

    for parent in (sos.a, sos.b):
        inbox = await _inbox(sos.db, parent.id)
        assert len(inbox) == 1
        n = inbox[0]
        assert n.title == "Robin needs help"
        assert "from a chat" in n.body and "someone was mean" in n.body
        assert n.family_file_id == sos.family.id
        assert n.metadata_json["priority"] == "high"

    # One email per parent, queued for background delivery.
    assert len(sos.sent.emails) == 2


@pytest.mark.asyncio
async def test_repeat_taps_still_reach_the_inbox_but_do_not_flood_email(sos):
    await cm.child_sos(body={"context": "chat"}, current_child=sos.cu, db=sos.db)
    again = await cm.child_sos(body={}, current_child=sos.cu, db=sos.db)
    assert again["parents_notified"] == 2 and again["email_sent"] is False
    assert len(await _inbox(sos.db, sos.a.id)) == 2
    assert len(sos.sent.emails) == 2  # only the first tap emailed


@pytest.mark.asyncio
async def test_child_is_not_told_parents_know_when_nobody_was_reached(sos, monkeypatch):
    async def inbox_down(self, *a, **k):
        raise RuntimeError("database write failed")

    monkeypatch.setattr(ns.NotificationService, "create", inbox_down)
    with pytest.raises(HTTPException) as exc:
        await cm.child_sos(body={}, current_child=sos.cu, db=sos.db)
    assert exc.value.status_code == 503
    assert "grown-up" in exc.value.detail


@pytest.mark.asyncio
async def test_help_email_is_critical_and_links_to_the_family(monkeypatch):
    """The CHILD_SOS email goes through the outbox-backed critical path."""
    from app.services import email as email_mod

    captured = {}

    async def fake_send(to_email, subject, html_body, **kw):
        captured.update(to=to_email, subject=subject, html=html_body, **kw)
        return "msg-1"

    # A private EmailService with its own fake sender, installed where the
    # notification service looks it up: independent of whatever other tests
    # did to the shared instance or class.
    svc = email_mod.EmailService()
    svc._send_email = fake_send
    monkeypatch.setattr(ns, "email_service", svc)
    service = ns.NotificationService()
    note = Notification(
        id=new_id(), user_id="u1", notification_type=NotificationType.CHILD_SOS.value,
        title="Robin needs help", body="Robin tapped the help button.",
        action_url="/family-files/ff1", metadata_json={"child_name": "Robin"},
    )

    async def user_email(_db, _uid):
        return "alex@test.com", "Alex"

    monkeypatch.setattr(service, "_get_user_email", user_email)
    assert await service._send_email_for(None, note) is True
    assert captured["to"] == "alex@test.com"
    assert captured["subject"] == "Robin needs help"
    assert captured["outbox_category"] == "child_sos"
    assert "/family-files/ff1" in captured["html"] and "http" in captured["html"]
