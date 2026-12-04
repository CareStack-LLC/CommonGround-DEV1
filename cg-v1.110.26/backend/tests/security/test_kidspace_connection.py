"""KidSpace connection: call windows, Goodnight calls, shared activity
history, the parent oversight composer, and re-signed chat pictures."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import HTTPException
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy import select

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id
# Chat fixtures (a family with an approved contact, fake AI, push capture).
from tests.security.test_kids_chat_moderation import (  # noqa: F401
    GROOMING,
    ctx,
    image_verdict,
    storage,
    upload_file,
)

from app.api.v1.endpoints import activity_history as ah_ep
from app.api.v1.endpoints import call_windows as cw_ep
from app.api.v1.endpoints import circle_messages as cm
from app.api.v1.endpoints import kidcoms as kc
from app.models.audit import AuditLog
from app.models.call_window import (
    OCCASION_CHILD_BIRTHDAY,
    RULE_ACTIVE,
    RULE_DECLINED,
    RULE_PENDING,
    RULE_RETIRED,
    CallWindowRule,
    GoodnightCall,
    KidSpaceCallSettings,
)
from app.models.child import Child
from app.models.circle import CircleContact
from app.models.circle_message import CircleMessage, CircleMessageUpload
from app.models.custody_interval import CustodyInterval
from app.models.kidcoms import ChildUser, KidComsSession
from app.schemas.circle_message import CircleMessageCreate
from app.schemas.kidcoms import ChildSessionCreate, KidComsSessionCreate
from app.services import call_windows as svc
from app.services import child_data


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest_asyncio.fixture
async def fam(monkeypatch):
    """Parent B has the child right now; parent A is the away parent."""
    engine, db = await make_session()
    a, b = make_user("alex"), make_user("blair")
    family = make_family(a, b)
    family.timezone = "UTC"
    child = Child(id=new_id(), family_file_id=family.id, first_name="Robin",
                  last_name="Test", date_of_birth=date(2018, 5, 1))
    cu = ChildUser(id=new_id(), child_id=child.id, family_file_id=family.id,
                   username="robin", is_active=True)
    db.add_all([a, b, family])
    await db.commit()
    now = datetime.utcnow()
    db.add_all([
        child, cu, consent_for(child.id, family.id, a.id),
        CustodyInterval(family_file_id=family.id, child_ids=[], custodial_parent_id=b.id,
                        start_at=now - timedelta(days=3), end_at=now + timedelta(days=3)),
    ])
    await db.commit()

    calls = SimpleNamespace(rooms=[], tokens=[], deleted=[], pushes=[])

    async def create_room(**kw):
        calls.rooms.append(kw)
        return {"url": f"https://x.daily.co/{kw['room_name']}"}

    async def create_meeting_token(**kw):
        calls.tokens.append(kw)
        return "tok"

    async def delete_room(name):
        calls.deleted.append(name)
        return True

    async def push(**kw):
        calls.pushes.append(kw)

    async def noop(*a, **k):
        return None

    monkeypatch.setattr(kc.daily_service, "create_room", create_room)
    monkeypatch.setattr(kc.daily_service, "create_meeting_token", create_meeting_token)
    monkeypatch.setattr(kc.daily_service, "delete_room", delete_room)
    monkeypatch.setattr(kc.push_service, "send_notification", push)
    monkeypatch.setattr(kc.manager, "broadcast_to_case", noop)
    from app.services.feature_gate import feature_gate

    monkeypatch.setattr(feature_gate, "has_feature", lambda user, key: True)

    yield SimpleNamespace(db=db, a=a, b=b, fam=family, child=child, cu=cu, calls=calls)
    await db.close()
    await engine.dispose()


def _hhmm(dt: datetime) -> str:
    return dt.strftime("%H:%M")


async def _active_rule(f, start: datetime, end: datetime) -> CallWindowRule:
    rule = CallWindowRule(family_file_id=f.fam.id, days_of_week=[], start_time=_hhmm(start),
                          end_time=_hhmm(end), status=RULE_ACTIVE, proposed_by=f.a.id,
                          approved_by_parent_a_at=datetime.utcnow(),
                          approved_by_parent_b_at=datetime.utcnow())
    f.db.add(rule)
    await f.db.commit()
    return rule


async def _closed_now(f) -> CallWindowRule:
    """A window that opens in two hours (so it's closed now)."""
    now = datetime.utcnow()
    return await _active_rule(f, now + timedelta(hours=2), now + timedelta(hours=3))


async def _child_calls(f, parent, preset=None, **kw):
    contact_type = "parent_a" if parent is f.a else "parent_b"
    return await kc.create_child_session(
        ChildSessionCreate(contact_type=contact_type, contact_id=parent.id),
        current_child=f.cu, db=f.db, preset=preset,
        goodnight_content=kw.get("content"), goodnight_content_id=kw.get("content_id"),
    )


async def _parent_calls(f, parent, preset=None):
    return await kc.create_session(
        KidComsSessionCreate(family_file_id=f.fam.id, child_id=f.child.id),
        current_user=parent, db=f.db, preset=preset,
        goodnight_content=None, goodnight_content_id=None,
    )


# ---------------------------------------------------------------------------
# 1. Call windows
# ---------------------------------------------------------------------------


def _rule(**kw) -> CallWindowRule:
    base = dict(occasion="daily", days_of_week=[], start_time="18:30", end_time="19:30")
    base.update(kw)
    return CallWindowRule(**base)


def test_window_math_daily_overnight_and_birthday():
    daily = _rule()
    at = datetime(2026, 12, 4, 18, 0)  # Friday
    assert not svc._in_any_window([daily], at, None)
    assert svc._in_any_window([daily], datetime(2026, 12, 4, 18, 45), None)
    nxt = svc.next_window_start([daily], at, None)
    assert nxt == datetime(2026, 12, 4, 18, 30)
    assert svc.format_when(nxt, at) == "6:30 pm"
    assert svc.format_when(svc.next_window_start([daily], datetime(2026, 12, 4, 20, 0), None),
                           datetime(2026, 12, 4, 20, 0)) == "tomorrow 6:30 pm"

    overnight = _rule(start_time="23:00", end_time="01:00")
    assert svc._in_any_window([overnight], datetime(2026, 12, 5, 0, 30), None)

    weekends = _rule(days_of_week=[5, 6])
    assert not svc._in_any_window([weekends], datetime(2026, 12, 4, 18, 45), None)
    assert svc._in_any_window([weekends], datetime(2026, 12, 5, 18, 45), None)

    bday = _rule(occasion=OCCASION_CHILD_BIRTHDAY, start_time=None, end_time=None)
    dob = date(2018, 5, 1)
    assert svc._in_any_window([bday], datetime(2027, 5, 1, 9, 0), dob)
    assert not svc._in_any_window([bday], datetime(2027, 5, 2, 9, 0), dob)
    assert svc.next_window_start([bday], datetime(2026, 12, 4, 9, 0), dob) == datetime(2027, 5, 1, 0, 0)
    assert svc.describe_rule(daily) == "Every day, 6:30 pm - 7:30 pm"


@pytest.mark.asyncio
async def test_no_rules_or_no_schedule_means_no_restriction(fam):
    d = await svc.check_parent_child_call(fam.db, fam.fam, fam.child, fam.a.id)
    assert d.allowed and d.reason == svc.ALLOWED_NO_RULES and d.custodial_parent_id == fam.b.id

    await _closed_now(fam)
    other = Child(id=new_id(), family_file_id=fam.fam.id, first_name="Sam", last_name="T",
                  date_of_birth=date(2019, 1, 1))
    # An interval for a different child only: Sam's custody is unknown.
    iv = (await fam.db.execute(select(CustodyInterval))).scalar_one()
    iv.child_ids = [fam.child.id]
    fam.db.add(other)
    await fam.db.commit()
    d = await svc.check_parent_child_call(fam.db, fam.fam, other, fam.a.id)
    assert d.allowed and d.reason == svc.ALLOWED_NO_SCHEDULE


@pytest.mark.asyncio
async def test_child_calling_the_away_parent_outside_a_window_is_refused_calmly(fam):
    await _closed_now(fam)
    with pytest.raises(HTTPException) as exc:
        await _child_calls(fam, fam.a)
    assert exc.value.status_code == 403
    detail = exc.value.detail
    assert detail["code"] == "outside_call_window"
    assert detail["message"].startswith("It's not call time right now. Next call time: ")
    assert detail["next_window_label"]
    assert fam.calls.rooms == []  # no room, no ring
    assert (await fam.db.execute(select(KidComsSession))).scalars().all() == []


@pytest.mark.asyncio
async def test_away_parent_calling_outside_a_window_sees_the_next_window(fam):
    await _closed_now(fam)
    with pytest.raises(HTTPException) as exc:
        await _parent_calls(fam, fam.a)
    assert exc.value.status_code == 403
    assert "Next call time:" in exc.value.detail["message"]
    assert exc.value.detail["next_window_at"].endswith("Z")


@pytest.mark.asyncio
async def test_inside_the_window_the_away_parent_and_child_can_call(fam):
    now = datetime.utcnow()
    await _active_rule(fam, now - timedelta(minutes=30), now + timedelta(minutes=30))
    out = await _child_calls(fam, fam.a)
    assert out.session_id
    await _parent_calls(fam, fam.a)


@pytest.mark.asyncio
async def test_custodial_parent_is_never_blocked_either_way(fam):
    await _closed_now(fam)
    out = await _child_calls(fam, fam.b)
    assert out.session_id
    resp = await _parent_calls(fam, fam.b)
    assert resp.id


@pytest.mark.asyncio
async def test_child_sos_is_never_blocked_by_call_windows(fam, monkeypatch):
    await _closed_now(fam)
    sent = []

    async def push(**kw):
        sent.append(kw)

    monkeypatch.setattr(cm.push_service, "send_notification", push)
    out = await cm.child_sos(body={"context": "call"}, current_child=fam.cu, db=fam.db)
    assert out["sent"] is True and out["parents_notified"] == 2
    assert {p["user_id"] for p in sent} == {fam.a.id, fam.b.id}


@pytest.mark.asyncio
async def test_a_window_needs_both_parents_to_start_and_to_end(fam):
    body = cw_ep.RuleIn(days_of_week=[], start_time="18:30", end_time="19:30")
    out = await cw_ep.propose_call_window(fam.fam.id, body, current_user=fam.a, db=fam.db)
    assert out.status == RULE_PENDING and out.approved_by_me and not out.waiting_for_me
    # Pending rules are not enforced.
    d = await svc.check_parent_child_call(fam.db, fam.fam, fam.child, fam.a.id)
    assert d.allowed and d.reason == svc.ALLOWED_NO_RULES

    # Approving your own proposal again changes nothing.
    again = await cw_ep.approve_call_window(out.id, current_user=fam.a, db=fam.db)
    assert again.status == RULE_PENDING

    view_b = await cw_ep.get_family_call_windows(fam.fam.id, current_user=fam.b, db=fam.db)
    assert view_b.rules[0].waiting_for_me

    active = await cw_ep.approve_call_window(out.id, current_user=fam.b, db=fam.db)
    assert active.status == RULE_ACTIVE

    # Ending it: one asks, it stays until the other agrees.
    asked = await cw_ep.retire_call_window(out.id, current_user=fam.a, db=fam.db)
    assert asked.status == RULE_ACTIVE and asked.retire_requested_by == fam.a.id
    same = await cw_ep.retire_call_window(out.id, current_user=fam.a, db=fam.db)
    assert same.status == RULE_ACTIVE
    done = await cw_ep.retire_call_window(out.id, current_user=fam.b, db=fam.db)
    assert done.status == RULE_RETIRED

    # Declining a proposal.
    p2 = await cw_ep.propose_call_window(fam.fam.id, body, current_user=fam.b, db=fam.db)
    declined = await cw_ep.decline_call_window(p2.id, current_user=fam.a, db=fam.db)
    assert declined.status == RULE_DECLINED
    with pytest.raises(HTTPException):
        await cw_ep.approve_call_window(p2.id, current_user=fam.a, db=fam.db)

    # Strangers can't touch the family's rules.
    stranger = make_user("x")
    fam.db.add(stranger)
    await fam.db.commit()
    with pytest.raises(HTTPException) as exc:
        await cw_ep.approve_call_window(p2.id, current_user=stranger, db=fam.db)
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_child_status_shows_next_call_time(fam):
    await _closed_now(fam)
    st = await cw_ep.child_call_window_status(current_child=fam.cu, db=fam.db)
    by = {p.parent_id: p for p in st.parents}
    assert by[fam.b.id].can_call_now and by[fam.b.id].has_child_now
    assert not by[fam.a.id].can_call_now and by[fam.a.id].next_window_label


# ---------------------------------------------------------------------------
# 2. Goodnight
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_goodnight_is_short_unrecorded_and_ended_by_the_server(fam):
    fam.db.add(KidSpaceCallSettings(family_file_id=fam.fam.id, goodnight_minutes=5))
    await fam.db.commit()
    out = await _child_calls(fam, fam.b, preset="goodnight", content="game", content_id="drawing-pad")

    # Ringing allowance (3) + timer (5) + goodbye minute (1).
    room = fam.calls.rooms[-1]
    assert room["exp_minutes"] == 9 and room["enable_recording"] is False
    assert fam.calls.tokens[-1]["exp_minutes"] == 9  # the caller's token ejects at the end

    gn = (await fam.db.execute(select(GoodnightCall))).scalar_one()
    assert gn.minutes == 5 and gn.content_kind == "game" and gn.content_id == "drawing-pad"
    assert gn.recording is False

    # While it rings, the timer hasn't started.
    st = await cw_ep.goodnight_status_child(out.session_id, current_child=fam.cu, db=fam.db)
    assert not st.started and st.seconds_left == 5 * 60 and not st.ended

    # The parent answers: the timer starts now, and the parent's token ends with it.
    await kc.join_session(out.session_id, current_user=fam.b, db=fam.db)
    assert fam.calls.tokens[-1]["exp_minutes"] == 6  # ceil(5 min + 60 s)
    session = (await fam.db.execute(select(KidComsSession))).scalar_one()
    assert session.started_at is not None
    st = await cw_ep.goodnight_status_child(out.session_id, current_child=fam.cu, db=fam.db)
    assert st.started and not st.ended and 5 * 60 - 5 <= st.seconds_left <= 5 * 60
    await fam.db.refresh(gn)
    assert gn.ends_at == session.started_at + timedelta(minutes=6)

    # Past the deadline the server ends it, whoever asks (or the sweep).
    session.started_at = datetime.utcnow() - timedelta(minutes=7)
    await fam.db.commit()
    st = await cw_ep.goodnight_status_parent(out.session_id, current_user=fam.b, db=fam.db)
    assert st.ended
    await fam.db.refresh(session)
    assert session.status == "completed" and session.ended_at is not None
    assert session.daily_room_name in fam.calls.deleted


@pytest.mark.asyncio
async def test_goodnight_sweep_and_limits(fam):
    with pytest.raises(ValidationError):
        cw_ep.SettingsIn(goodnight_minutes=30)
    await cw_ep.update_call_settings(fam.fam.id, cw_ep.SettingsIn(goodnight_minutes=15),
                                     current_user=fam.a, db=fam.db)
    resp = await _parent_calls(fam, fam.b, preset="goodnight")
    gn = (await fam.db.execute(select(GoodnightCall))).scalar_one()
    assert gn.minutes == 15 and gn.started_by_type == "parent" and gn.parent_id == fam.b.id
    assert fam.calls.rooms[-1]["exp_minutes"] == 19

    # The child answers: the timer starts when the child joins.
    await kc.child_join_session(resp.id, current_child=fam.cu, db=fam.db)
    assert fam.calls.tokens[-1]["exp_minutes"] == 16  # the child's token ends with the call
    session = (await fam.db.execute(select(KidComsSession).where(KidComsSession.id == resp.id))).scalar_one()
    deadline = session.started_at + timedelta(minutes=16)
    assert await svc.end_due_goodnight_calls(fam.db, now=deadline - timedelta(seconds=5)) == 0
    assert await svc.end_due_goodnight_calls(fam.db, now=deadline + timedelta(seconds=1)) == 1
    await fam.db.refresh(session)
    assert session.ended_at is not None and session.status == "completed"

    # Usage-level retention: Goodnight details go after 90 days.
    assert await svc.purge_old_goodnight_calls(fam.db, now=gn.created_at + timedelta(days=89)) == 0
    assert await svc.purge_old_goodnight_calls(fam.db, now=gn.created_at + timedelta(days=91)) == 1
    assert (await fam.db.execute(select(GoodnightCall))).scalars().all() == []


@pytest.mark.asyncio
async def test_goodnight_purge_runs_in_retention_and_child_create_checks_consent(fam):
    from app.models.parental_consent import ParentalConsent
    from app.services import retention

    await _parent_calls(fam, fam.b, preset="goodnight")
    gn = (await fam.db.execute(select(GoodnightCall))).scalar_one()
    results = await retention.run_all(fam.db, now=gn.created_at + timedelta(days=91))
    assert next(r for r in results if r["name"] == "goodnight_calls")["rows"] == 1
    assert (await fam.db.execute(select(GoodnightCall))).scalars().all() == []

    for c in (await fam.db.execute(select(ParentalConsent))).scalars().all():
        await fam.db.delete(c)
    await fam.db.commit()
    with pytest.raises(HTTPException) as exc:
        await _child_calls(fam, fam.b)
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_goodnight_follows_call_windows_and_is_a_child_data_table(fam):
    await _closed_now(fam)
    with pytest.raises(HTTPException) as exc:
        await _child_calls(fam, fam.a, preset="goodnight")
    assert exc.value.status_code == 403
    assert "kidspace_goodnight_calls" in child_data.CHILD_DATA_TABLES
    assert "kidspace_goodnight_calls" in child_data.DELETE_ORDER


# ---------------------------------------------------------------------------
# 3. Shared activity history
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_activity_history_is_joint_only_and_shown_to_both_parents(fam):
    now = datetime.utcnow()
    contact = CircleContact(id=new_id(), family_file_id=fam.fam.id, contact_name="Jo",
                            added_by=fam.a.id, is_active=True)
    fam.db.add(contact)

    def sess(**kw):
        base = dict(id=new_id(), family_file_id=fam.fam.id, child_id=fam.child.id,
                    initiated_by_id=fam.child.id, initiated_by_type="child",
                    session_type="video_call", status="completed",
                    daily_room_name=f"r-{new_id()[:8]}")
        base.update(kw)
        return KidComsSession(**base)

    p = lambda u: {"id": u.id, "type": "parent", "name": u.first_name}  # noqa: E731
    kid = {"id": fam.child.id, "type": "child", "name": "Robin"}
    call_a = sess(participants=[kid, p(fam.a)], started_at=now - timedelta(days=1),
                  duration_seconds=600)
    game_b = sess(session_type="arcade", participants=[kid, p(fam.b)],
                  started_at=now - timedelta(days=2), duration_seconds=300)
    theater_a = sess(session_type="theater", participants=[kid, p(fam.a)],
                     started_at=now - timedelta(days=3), duration_seconds=900)
    alone = sess(session_type="theater", participants=[kid], status="completed")  # never connected
    with_contact = sess(circle_contact_id=contact.id, participants=[kid],
                        started_at=now - timedelta(days=1), duration_seconds=100)
    unanswered = sess(participants=[kid, p(fam.b)], status="missed")
    too_old = sess(participants=[kid, p(fam.a)], started_at=now - timedelta(days=120),
                   duration_seconds=60)
    fam.db.add_all([call_a, game_b, theater_a, alone, with_contact, unanswered, too_old])
    fam.db.add(AuditLog(user_id=fam.a.id, action="theater.content_selected",
                        resource_type="kidcoms_session", resource_id=theater_a.id,
                        method="POST", status="success",
                        extra_metadata={"content_type": "pdf", "content_title": "Moon Book"}))
    await fam.db.commit()

    for viewer in (fam.a, fam.b):
        out = await ah_ep.get_shared_activity_history(fam.fam.id, child_id=None,
                                                      current_user=viewer, db=fam.db)
        assert out.window_days == 90
        assert out.parents[0].parent_id == viewer.id and out.parents[0].is_me
        by = {h.parent_id: h for h in out.parents}
        a_items = by[fam.a.id].items
        b_items = by[fam.b.id].items
        assert {i.id for i in a_items if ":" not in i.id} == {call_a.id, theater_a.id}
        assert any(i.kind == "book" and "Moon Book" in i.title for i in a_items)
        assert [i.id for i in b_items] == [game_b.id] and b_items[0].kind == "game"
        assert next(i for i in a_items if i.id == call_a.id).duration_seconds == 600
        dumped = out.model_dump()
        assert "total" not in str(dumped.keys()) and all(
            set(h.keys()) == {"parent_id", "first_name", "is_me", "items"} for h in dumped["parents"]
        )

    stranger = make_user("x")
    fam.db.add(stranger)
    await fam.db.commit()
    with pytest.raises(HTTPException) as exc:
        await ah_ep.get_shared_activity_history(fam.fam.id, child_id=None,
                                                current_user=stranger, db=fam.db)
    assert exc.value.status_code == 403


# ---------------------------------------------------------------------------
# 4. Parent oversight composer
# ---------------------------------------------------------------------------


async def _parent_posts_in_thread(c, content, **extra):
    data = CircleMessageCreate(child_id=c["child"].id, recipient_id=c["contact"].id,
                               recipient_type="circle_contact", content=content, **extra)
    return await cm.send_circle_message_as_parent(data=data, current_user=c["a"], db=c["db"])


def test_schema_rejects_the_old_contact_value():
    with pytest.raises(ValidationError):
        CircleMessageCreate(child_id="c", recipient_id="x", recipient_type="contact", content="hi")


@pytest.mark.asyncio
async def test_parent_post_reaches_contact_and_child_labelled_from_parent(ctx, storage):
    msg = await _parent_posts_in_thread(ctx, "Hi both, dinner at six!")
    assert msg.thread_contact_id == ctx["contact"].id
    assert msg.recipient_id == ctx["child"].id and msg.recipient_type == "child"
    assert msg.sender_type == "parent_a" and msg.sender_name.endswith("(parent)")

    child_view = await cm.get_conversation_messages(
        ctx["child"].id, ctx["contact"].id, skip=0, limit=50,
        current_child=ctx["child_user"], db=ctx["db"])
    contact_view = await cm.get_conversation_messages_as_contact(
        ctx["child"].id, skip=0, limit=50, current_circle_user=ctx["circle_user"], db=ctx["db"])
    parent_view = await cm.get_conversation_messages_as_parent(
        ctx["child"].id, ctx["contact"].id, skip=0, limit=50, current_user=ctx["b"], db=ctx["db"])
    for view in (child_view, contact_view, parent_view):
        assert [m.id for m in view.items] == [msg.id]

    # Not mixed into the child <-> parent thread.
    direct = await cm.get_conversation_messages(
        ctx["child"].id, ctx["a"].id, skip=0, limit=50,
        current_child=ctx["child_user"], db=ctx["db"])
    assert direct.items == []

    convs = await cm.get_conversations_as_contact(current_circle_user=ctx["circle_user"], db=ctx["db"])
    assert [c.partner_id for c in convs.items] == [ctx["child"].id]
    kid_convs = await cm.get_conversations_as_child(current_child=ctx["child_user"], db=ctx["db"])
    assert [c.partner_id for c in kid_convs.items] == [ctx["contact"].id]

    # The other parent is told.
    assert any(p["user_id"] == ctx["b"].id for p in ctx["pushes"])


@pytest.mark.asyncio
async def test_parent_post_is_moderated_like_adult_to_child(ctx, storage):
    out = await _parent_posts_in_thread(ctx, GROOMING)
    assert isinstance(out, JSONResponse) and out.status_code == 422
    assert (await ctx["db"].execute(select(CircleMessage))).scalars().all() == []


@pytest.mark.asyncio
async def test_parent_cannot_post_into_another_familys_contact(ctx, storage):
    other = CircleContact(id=new_id(), family_file_id=new_id(), contact_name="Z",
                          added_by=ctx["a"].id, is_active=True)
    ctx["db"].add(other)
    await ctx["db"].commit()
    data = CircleMessageCreate(child_id=ctx["child"].id, recipient_id=other.id,
                               recipient_type="circle_contact", content="hi")
    with pytest.raises(HTTPException) as exc:
        await cm.send_circle_message_as_parent(data=data, current_user=ctx["a"], db=ctx["db"])
    assert exc.value.status_code == 404


# ---------------------------------------------------------------------------
# 5. Pictures: path stored, signed on every read
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_pictures_store_the_path_and_are_signed_on_each_read(ctx, storage, monkeypatch):
    image_verdict(monkeypatch, {"action": "ALLOW", "labels": [], "severity": 0.0})
    up = await cm.upload_circle_attachment_as_contact(
        file=upload_file(), child_id=ctx["child"].id,
        current_circle_user=ctx["circle_user"], db=ctx["db"])
    assert not up["url"].startswith("http")
    row = (await ctx["db"].execute(select(CircleMessageUpload))).scalar_one()
    assert row.url == row.storage_path == up["url"]

    data = CircleMessageCreate(child_id=ctx["child"].id, recipient_id=ctx["child"].id,
                               recipient_type="child", content="Look!", attachment_url=up["url"])
    await cm.send_circle_message_as_contact(data=data, current_circle_user=ctx["circle_user"], db=ctx["db"])
    stored = (await ctx["db"].execute(select(CircleMessage))).scalar_one()
    assert stored.attachment_url == row.storage_path  # no signed URL at rest

    first = await cm.get_conversation_messages(
        ctx["child"].id, ctx["contact"].id, skip=0, limit=50,
        current_child=ctx["child_user"], db=ctx["db"])
    second = await cm.get_conversation_messages_as_contact(
        ctx["child"].id, skip=0, limit=50, current_circle_user=ctx["circle_user"], db=ctx["db"])
    u1, u2 = first.items[0].attachment_url, second.items[0].attachment_url
    assert u1.startswith("https://") and u2.startswith("https://") and u1 != u2
    assert cm.ATTACHMENT_URL_TTL_SECONDS <= 900


@pytest.mark.asyncio
async def test_old_stored_signed_urls_are_never_returned(ctx, storage):
    legacy = CircleMessage(
        id=new_id(), family_file_id=ctx["fam"].id, child_id=ctx["child"].id,
        sender_id=ctx["contact"].id, sender_type="circle_contact", sender_name="Jo",
        recipient_id=ctx["child"].id, recipient_type="child", content="old",
        attachment_url="https://x.supabase.co/storage/v1/object/sign/message-attachments/a.png?token=old",
        attachment_type="image",
    )
    ctx["db"].add(legacy)
    await ctx["db"].commit()
    view = await cm.get_conversation_messages_as_parent(
        ctx["child"].id, ctx["contact"].id, skip=0, limit=50, current_user=ctx["a"], db=ctx["db"])
    assert view.items[0].attachment_url is None
