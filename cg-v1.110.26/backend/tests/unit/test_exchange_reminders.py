"""Handoff reminders: 24h and 2h, once each, in the family's local time."""

from datetime import datetime, timedelta

import pytest
import pytest_asyncio

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.services import exchange_reminders as er


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    fam.timezone = "America/Los_Angeles"
    # 6 PM Pacific on a winter day = 02:00 UTC next day
    when = datetime(2027, 1, 13, 2, 0)
    ex = CustodyExchange(id=new_id(), family_file_id=fam.id, created_by=a.id, exchange_type="both",
                         from_parent_id=a.id, to_parent_id=b.id, child_ids=[], pickup_child_ids=[],
                         dropoff_child_ids=[], scheduled_time=when, duration_minutes=30,
                         is_recurring=False, status="active", notes_visible_to_coparent=True,
                         location="Library")
    inst = CustodyExchangeInstance(id=new_id(), exchange_id=ex.id, scheduled_time=when, status="scheduled",
                                   from_parent_checked_in=False, to_parent_checked_in=False)
    db.add_all([a, b, fam, ex, inst])
    await db.commit()

    sent = []

    class FakeNotify:
        async def create(self, **kw):
            sent.append(("note", kw["user_id"], kw["title"], kw["body"]))

    class FakePush:
        async def send_notification(self, **kw):
            sent.append(("push", kw["user_id"]))

    import app.services.notification_service as ns
    import app.services.push as push
    monkeypatch.setattr(ns, "notification_service", FakeNotify())
    monkeypatch.setattr(push, "push_service", FakePush())
    yield {"db": db, "inst": inst, "when": when, "sent": sent, "a": a, "b": b}
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_24h_then_2h_once_each_in_local_time(ctx):
    db, when, sent = ctx["db"], ctx["when"], ctx["sent"]
    assert await er.send_due_reminders(db, now=when - timedelta(hours=30)) == 0  # too early

    assert await er.send_due_reminders(db, now=when - timedelta(hours=23)) == 2
    notes = [s for s in sent if s[0] == "note"]
    assert notes[0][2] == "Handoff tomorrow"
    assert "6:00 PM" in notes[0][3] and "Library" in notes[0][3]  # local, not 02:00 AM
    assert len([s for s in sent if s[0] == "push"]) == 2
    assert await er.send_due_reminders(db, now=when - timedelta(hours=22)) == 0  # not twice

    assert await er.send_due_reminders(db, now=when - timedelta(minutes=90)) == 2
    assert [s for s in sent if s[0] == "note"][-1][2] == "Handoff in 2 hours"
    assert await er.send_due_reminders(db, now=when - timedelta(minutes=30)) == 0
