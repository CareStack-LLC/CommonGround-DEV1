"""Schedule events: family membership, RSVP access, cancelled events, legacy swaps."""

from datetime import date, datetime, timedelta

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user

from app.models.notification import Notification
from app.models.schedule import ScheduleEvent
from app.schemas.schedule import (
    EventAttendanceUpdate,
    ScheduleEventCreate,
    SwapRequestCreate,
    SwapResponseAction,
)
from app.api.v1.endpoints import events as ep
from app.services.event import EventService


@pytest.fixture(autouse=True)
def _no_background_email(monkeypatch):
    """The notification email runs in a background task with its own session;
    on this in-memory SQLite (one shared connection) it interleaves with the
    test's session. Emails aren't under test here."""
    from app.services import notification_service as ns

    monkeypatch.setattr(ns.NotificationService, "_dispatch_email", lambda self, db, nid: None)


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b, out = make_user("a"), make_user("b"), make_user("out")
    fam = make_family(a, b)
    db.add_all([a, b, out, fam])
    await db.commit()
    yield db, a, b, out, fam
    await db.close()
    await engine.dispose()


def _body(fam_id, **kw):
    start = datetime.utcnow() + timedelta(days=3)
    data = dict(family_file_id=fam_id, title="Dentist", start_time=start,
                end_time=start + timedelta(hours=1), child_ids=[], visibility="co_parent")
    data.update(kw)
    return ScheduleEventCreate(**data)


@pytest.mark.asyncio
async def test_outsider_cannot_create_event_in_another_family(ctx):
    db, a, b, out, fam = ctx
    with pytest.raises(HTTPException) as exc:
        await ep.create_event(_body(fam.id), current_user=out, db=db)
    assert exc.value.status_code == 404
    assert (await db.execute(select(ScheduleEvent))).scalars().all() == []
    # a parent in the family still can
    created = await ep.create_event(_body(fam.id), current_user=a, db=db)
    assert created.title == "Dentist"


@pytest.mark.asyncio
async def test_rsvp_requires_access_to_the_event(ctx):
    db, a, b, out, fam = ctx
    shared = await ep.create_event(_body(fam.id), current_user=a, db=db)
    private = await ep.create_event(_body(fam.id, visibility="private"), current_user=a, db=db)
    for user, event_id in ((out, shared.id), (b, private.id)):
        with pytest.raises(HTTPException) as exc:
            await ep.update_rsvp(event_id, EventAttendanceUpdate(rsvp_status="going"), current_user=user, db=db)
        assert exc.value.status_code == 404
    ok = await ep.update_rsvp(shared.id, EventAttendanceUpdate(rsvp_status="going"), current_user=b, db=db)
    assert ok.rsvp_status == "going"


@pytest.mark.asyncio
async def test_cancelled_events_leave_the_calendar_list(ctx):
    db, a, b, out, fam = ctx
    ev = await ep.create_event(_body(fam.id), current_user=a, db=db)
    assert [e.id for e in await EventService.list_events(db, fam.id, b.id)] == [ev.id]
    await EventService.delete_event(db, ev.id, a.id)
    assert await EventService.list_events(db, fam.id, b.id) == []
    assert len(await EventService.list_events(db, fam.id, b.id, include_cancelled=True)) == 1


@pytest.mark.asyncio
async def test_legacy_swap_notifies_and_cannot_be_answered_twice(ctx):
    db, a, b, out, fam = ctx
    swap = await ep.request_swap(
        SwapRequestCreate(target_date=date.today() + timedelta(days=5), child_ids=[],
                          reason="Work trip", family_file_id=fam.id),
        current_user=b, db=db)
    notes = (await db.execute(select(Notification))).scalars().all()
    assert [n.user_id for n in notes] == [a.id]

    answered = await ep.respond_to_swap(swap.id, SwapResponseAction(approved=True), current_user=a, db=db)
    assert answered.status == "scheduled"
    notes = (await db.execute(select(Notification).where(Notification.user_id == b.id))).scalars().all()
    assert len(notes) == 1 and "approved" in notes[0].title.lower()

    with pytest.raises(HTTPException) as exc:
        await ep.respond_to_swap(swap.id, SwapResponseAction(approved=False), current_user=a, db=db)
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_conflict_check_is_scoped_to_the_family(ctx):
    db, a, b, out, fam = ctx
    start = datetime.utcnow() + timedelta(days=3)
    with pytest.raises(HTTPException) as exc:
        await ep.check_event_conflicts(case_id=fam.id, start_time=start, end_time=start + timedelta(hours=1),
                                       current_user=out, db=db)
    assert exc.value.status_code == 404
    res = await ep.check_event_conflicts(case_id=fam.id, start_time=start, end_time=start + timedelta(hours=1),
                                         current_user=b, db=db)
    assert res.has_conflicts is False


@pytest.mark.asyncio
async def test_event_and_swap_times_reach_the_browser_as_utc(ctx):
    """Naive ISO strings are parsed by JS as local time; responses carry 'Z'."""
    db, a, b, out, fam = ctx
    fam.timezone = "America/Los_Angeles"
    await db.commit()
    ev = await ep.create_event(_body(fam.id), current_user=a, db=db)
    js = ev.model_dump(mode="json")
    assert js["start_time"].endswith("Z") and js["end_time"].endswith("Z")
    swap = await ep.request_swap(
        SwapRequestCreate(target_date=date(2027, 1, 15), child_ids=[], reason="x", family_file_id=fam.id),
        current_user=b, db=db)
    # the LA day 2027-01-15 starts 08:00 UTC
    assert swap.model_dump(mode="json")["start_time"] == "2027-01-15T08:00:00Z"
