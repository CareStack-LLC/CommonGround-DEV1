"""Live speech monitoring on calls with a child (Whisper, the policy LLM and Daily mocked).

Circle calls fail closed (warn -> mute -> end, watchdog pause/end); ordinary
parent-child calls fail soft (the gap is recorded and nothing claims the call
was monitored). A failed transcription is never treated as silence.
"""

from datetime import date, datetime, timedelta
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import select

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app.api.v1.endpoints import circle_calls as circle_ep
from app.api.v1.endpoints import kidcoms as kidcoms_ep
from app.api.v1.endpoints import recording_webhooks as webhooks_ep
from app.models.call_monitor import CallMonitorEvent, CallMonitorSession
from app.models.child import Child
from app.models.circle import CircleContact
from app.models.circle_call import CircleCallFlag, CircleCallRoom, CircleCallSession
from app.models.kidcoms import ChildUser, CircleUser, KidComsSession, KidComsSettings
from app.schemas.kidcoms import ChildSessionCreate
from app.services import call_monitor as cm
from app.services import feature_flags
from app.services.circle_call import circle_call_service
from app.services.transcription import TranscriptionResult

ROOM = "cg-circle-room"


class FakeDaily:
    """Stands in for Daily's REST API and remembers what was asked of it."""

    domain = "x.daily.co"

    def __init__(self):
        self.calls = []
        self.present = {}            # token user_id -> Daily session id
        self.recording_fails = False
        self.transcription_fails = False
        self.audio_on = None         # what Daily "reports" for a muted heartbeat

    async def create_meeting_token(self, **kw):
        self.calls.append(("token", kw))
        return "tok"

    async def create_room(self, **kw):
        return {"url": f"https://x.daily.co/{kw.get('room_name')}"}

    async def delete_room(self, room):
        return True

    async def present_session_ids(self, room):
        return dict(self.present)

    async def presence_user_ids(self, room):
        return set(self.present)

    async def participant_audio_on(self, room, user_id):
        return self.audio_on

    async def set_can_send(self, room, sid, can_send):
        self.calls.append(("can_send", sid, can_send))
        return True

    async def send_app_message(self, room, data, recipient="*"):
        self.calls.append(("msg", data, recipient))
        return True

    async def end_session(self, room):
        self.calls.append(("end", room))
        return True

    async def start_recording(self, room_name, webhook_url=None):
        self.calls.append(("start_recording", room_name))
        if self.recording_fails:
            raise RuntimeError("recording not available")
        return {"id": "rec"}

    async def start_transcription(self, room_name, webhook_url=None):
        self.calls.append(("start_transcription", room_name, webhook_url))
        if self.transcription_fails:
            raise RuntimeError("transcription not available")
        return {}

    async def stop_recording(self, room):
        return True

    async def stop_transcription(self, room):
        return True

    def kinds(self, kind):
        return [c for c in self.calls if c[0] == kind]


class FakeWhisper:
    def __init__(self):
        self.results = []
        self.seen = 0

    async def transcribe_checked(self, data, audio_format="webm", **kw):
        self.seen += 1
        return self.results.pop(0) if self.results else TranscriptionResult(ok=True, text="hello there")


class FakeUpload:
    content_type = "audio/webm"

    def __init__(self, data=b"x" * 4000):
        self.data = data

    async def read(self, n=-1):
        return self.data


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="Maya", last_name="T",
                  date_of_birth=date(2017, 1, 1), status="active")
    contact = CircleContact(id=new_id(), family_file_id=fam.id, contact_name="Grandma Jo",
                            added_by=a.id, is_active=True, is_verified=True)
    circle_user = CircleUser(id=new_id(), circle_contact_id=contact.id, email=f"{new_id()}@t.com")
    child_user = ChildUser(id=new_id(), child_id=child.id, family_file_id=fam.id, username="maya")
    room = CircleCallRoom(id=new_id(), family_file_id=fam.id, child_id=child.id,
                          circle_contact_id=contact.id, daily_room_name=ROOM,
                          daily_room_url=f"https://x.daily.co/{ROOM}")
    call = CircleCallSession(
        id=new_id(), family_file_id=fam.id, room_id=room.id, child_id=child.id,
        circle_contact_id=contact.id, call_type="video", status="ringing",
        initiated_by_id=child.id, initiated_by_type="child", daily_room_name=ROOM,
        daily_room_url=f"https://x.daily.co/{ROOM}", permission_snapshot={"max_call_duration_minutes": 30},
    )
    ks = KidComsSession(id=new_id(), family_file_id=fam.id, child_id=child.id,
                        initiated_by_id=child.id, initiated_by_type="child", status="waiting",
                        daily_room_name="room-k", daily_room_url="https://x.daily.co/room-k")
    db.add_all([a, b, fam, child, contact, circle_user, child_user, room, call, ks])
    # COPPA: verified parental consent, so the child-reaching paths open.
    db.add(consent_for(child.id, fam.id, a.id))
    await db.commit()

    daily = FakeDaily()
    daily.present = {circle_user.id: "sid-contact", child_user.id: "sid-child",
                     a.id: "sid-a", contact.id: "sid-contact-k"}
    whisper = FakeWhisper()
    import app.services.aria_circle_monitor as acm
    import app.services.daily_video as dv
    import app.services.transcription as wt

    monkeypatch.setattr(dv, "daily_service", daily)
    monkeypatch.setattr(acm, "daily_service", daily)
    monkeypatch.setattr(kidcoms_ep, "daily_service", daily)
    monkeypatch.setattr(circle_call_service, "daily_service", daily)
    monkeypatch.setattr(wt, "transcription_service", whisper)

    notes = []

    async def fake_notify(db_, mon, user_id, title, body):
        notes.append({"user_id": user_id, "title": title, "body": body})

    monkeypatch.setattr(cm, "_create_notification", fake_notify)

    yield SimpleNamespace(db=db, a=a, b=b, fam=fam, child=child, contact=contact,
                          circle_user=circle_user, child_user=child_user, call=call, ks=ks,
                          daily=daily, whisper=whisper, notes=notes)
    await db.close()
    await engine.dispose()


def _verdicts(monkeypatch, verdicts):
    it = iter(verdicts)

    async def fake_eval(text, policy):
        return next(it)

    monkeypatch.setattr(cm, "evaluate", fake_eval)


OK = cm.Verdict(True)
FAILED = cm.Verdict(False)


def bad(category, severe=False):
    return cm.Verdict(True, True, severe, category)


async def _contact_joins(ctx) -> CallMonitorSession:
    await circle_call_service.join_call(
        db=ctx.db, session_id=ctx.call.id, user_id=ctx.circle_user.id,
        user_name="Grandma Jo", user_type="circle_contact",
    )
    return await cm.monitor_for_party(ctx.db, ctx.contact.id, circle_call_session_id=ctx.call.id)


# --- feature flags -----------------------------------------------------------

@pytest.mark.asyncio
async def test_kill_switch_defaults_on_and_can_be_turned_off(ctx, monkeypatch):
    assert await feature_flags.is_enabled(ctx.db, ctx.fam.id, "kidcoms_calls_enabled") is True
    assert await feature_flags.is_enabled(ctx.db, None, "kidcoms_calls_enabled") is True
    assert await feature_flags.is_enabled(ctx.db, ctx.fam.id, "call_monitoring") is True

    monkeypatch.setenv("FLAG_DEFAULT_KIDCOMS_CALLS_ENABLED", "false")
    assert await feature_flags.is_enabled(ctx.db, ctx.fam.id, "kidcoms_calls_enabled") is False
    monkeypatch.delenv("FLAG_DEFAULT_KIDCOMS_CALLS_ENABLED")

    # An admin turns it off for everyone (the shape admin_platform.py calls), then back on.
    await feature_flags.set_flag(ctx.db, "kidcoms_calls_enabled", False)
    await ctx.db.commit()
    assert await feature_flags.is_enabled(ctx.db, ctx.fam.id, "kidcoms_calls_enabled") is False
    assert await feature_flags.is_enabled(ctx.db, None, "kidcoms_calls_enabled") is False
    flags = {f["key"]: f for f in await feature_flags.all_flags(ctx.db)}
    assert flags["kidcoms_calls_enabled"]["value"] is False and flags["kidcoms_calls_enabled"]["is_set"]
    assert flags["maintenance_mode"]["value"] is False

    await feature_flags.set_flag(ctx.db, "kidcoms_calls_enabled", True)
    await ctx.db.commit()
    assert await feature_flags.is_enabled(ctx.db, ctx.fam.id, "kidcoms_calls_enabled") is True

    with pytest.raises(ValueError):
        await feature_flags.set_flag(ctx.db, "not_a_flag", True)
    with pytest.raises(ValueError):
        await feature_flags.set_flag(ctx.db, ctx.fam.id, "not_a_flag", True, None)


@pytest.mark.asyncio
async def test_is_enabled_rejects_the_old_wrong_call_shape(ctx):
    with pytest.raises(TypeError):
        await feature_flags.is_enabled(ctx.db, "kidcoms_calls_enabled", default=True)
    with pytest.raises(TypeError):
        await feature_flags.is_enabled(ctx.db, "kidcoms_calls_enabled", "x")


# --- 1. child-started calls ---------------------------------------------------

@pytest.mark.asyncio
async def test_child_can_start_a_call_and_kill_switch_stops_it(ctx, monkeypatch):
    ctx.db.add(KidComsSettings(family_file_id=ctx.fam.id, enforce_availability=False))
    await ctx.db.commit()
    body = ChildSessionCreate(contact_type="parent_a", contact_id=ctx.a.id, session_type="video_call")

    resp = await kidcoms_ep.create_child_session(body, current_child=ctx.child_user, db=ctx.db)
    assert resp.token == "tok" and resp.participant_type == "child"

    await feature_flags.set_flag(ctx.db, "kidcoms_calls_enabled", False)
    await ctx.db.commit()
    with pytest.raises(HTTPException) as exc:
        await kidcoms_ep.create_child_session(body, current_child=ctx.child_user, db=ctx.db)
    assert exc.value.status_code == 503


# --- 4. circle call tokens ----------------------------------------------------

@pytest.mark.asyncio
async def test_circle_call_tokens_are_not_owner_tokens(ctx):
    await _contact_joins(ctx)
    await circle_call_service.join_call(db=ctx.db, session_id=ctx.call.id, user_id=ctx.child_user.id,
                                        user_name="Maya", user_type="child")
    tokens = [kw for _, kw in ctx.daily.kinds("token")]
    assert len(tokens) == 2
    for kw in tokens:
        assert kw["is_owner"] is False
        assert kw["permissions"]["canAdmin"] == []
    # Only the contact is monitored; the monitor exists before their token does.
    mons = await cm.monitors_for_call(ctx.db, circle_call_session_id=ctx.call.id)
    assert [m.monitored_party_id for m in mons] == [ctx.contact.id]
    assert mons[0].policy == "circle" and mons[0].daily_user_id == ctx.circle_user.id


@pytest.mark.asyncio
async def test_contact_gets_no_token_when_the_monitor_cannot_start(ctx, monkeypatch):
    async def boom(*a, **kw):
        raise RuntimeError("db down")

    monkeypatch.setattr(cm, "start", boom)
    with pytest.raises(RuntimeError):
        await circle_call_service.join_call(db=ctx.db, session_id=ctx.call.id, user_id=ctx.circle_user.id,
                                            user_name="Jo", user_type="circle_contact")
    assert ctx.daily.kinds("token") == []


# --- 2. circle escalation ladder ---------------------------------------------

@pytest.mark.asyncio
async def test_circle_ladder_warn_then_mute_then_end(ctx, monkeypatch):
    mon = await _contact_joins(ctx)
    _verdicts(monkeypatch, [OK, bad("secrecy"), bad("disparaging_parent"), bad("adult_topics")])

    assert (await cm.process_text(ctx.db, mon, "How was school?"))["action"] == "none"
    assert cm.status_payload(mon)["protected"] is True

    out = await cm.process_text(ctx.db, mon, "Don't tell your mom about this")
    assert out["action"] == "warn" and out["strike"] == 1
    warn = [c for c in ctx.daily.kinds("msg") if c[1].get("action") == "warn"]
    assert warn and all(c[2] == "sid-contact" for c in warn)  # private to the contact
    assert ctx.daily.kinds("can_send") == []

    out = await cm.process_text(ctx.db, mon, "Your dad is useless")
    assert out["action"] == "pause" and mon.status == "paused" and mon.pause_kind == "violation"
    assert ("can_send", "sid-contact", False) in ctx.daily.calls  # a real Daily mute
    pause_msgs = [c for c in ctx.daily.kinds("msg") if c[1].get("action") == "pause"]
    assert pause_msgs[-1][1]["child_text"] == cm.CHILD_BREAK_TEXT
    status = cm.status_payload(mon)
    assert status["state"] == "paused" and status["protected"] is False

    # Nothing is checked or resumed until the contact acknowledges.
    assert (await cm.ingest(ctx.db, mon, state="silent"))["action"] == "paused"
    assert mon.status == "paused"
    await cm.acknowledge(ctx.db, mon)
    assert mon.status == "active" and ("can_send", "sid-contact", True) in ctx.daily.calls

    out = await cm.process_text(ctx.db, mon, "The judge will decide where you live")
    assert out["action"] == "end" and mon.status == "ended" and mon.outcome == "ended_for_violation"
    assert ("end", ROOM) in ctx.daily.calls
    await ctx.db.refresh(ctx.call)
    assert ctx.call.status == "terminated" and ctx.call.aria_intervention_count == 3

    # Nothing that goes to everyone in the room carries the words or the reason.
    for _, data, recipient in ctx.daily.kinds("msg"):
        if recipient == "*":
            assert set(data) <= {"type", "action", "kind", "child_text", "for_user_id"}

    # Both parents are told, and the record holds the flagged words and a valid chain.
    assert {n["user_id"] for n in ctx.notes} == {ctx.a.id, ctx.b.id}
    assert "3 moments were flagged" in ctx.notes[0]["body"]
    report = await cm.build_report(ctx.db, mon)
    assert [f["category"] for f in report["flags"]] == ["secrecy", "disparaging_parent", "adult_topics"]
    assert report["integrity"]["chain_valid"] is True
    flags = (await ctx.db.execute(select(CircleCallFlag))).scalars().all()
    assert [f.intervention_type for f in flags] == ["warning", "mute", "terminate"]


@pytest.mark.asyncio
async def test_circle_severe_content_ends_the_call_at_once(ctx, monkeypatch):
    mon = await _contact_joins(ctx)
    _verdicts(monkeypatch, [bad("personal_info", severe=True)])
    out = await cm.process_text(ctx.db, mon, "What's your address? I'll come when mum is out")
    assert out["action"] == "end" and mon.outcome == "ended_for_violation"
    assert ("end", ROOM) in ctx.daily.calls


@pytest.mark.asyncio
async def test_circle_call_ends_when_the_mute_cannot_be_applied(ctx, monkeypatch):
    mon = await _contact_joins(ctx)
    ctx.daily.present = {}  # Daily can't find the contact
    _verdicts(monkeypatch, [bad("secrecy"), bad("secrecy")])
    await cm.process_text(ctx.db, mon, "x")
    out = await cm.process_text(ctx.db, mon, "y")
    assert out["action"] == "end" and mon.outcome == "ended_no_enforcement"


@pytest.mark.asyncio
async def test_clean_call_sends_no_notification_and_stores_no_speech(ctx, monkeypatch):
    mon = await _contact_joins(ctx)
    _verdicts(monkeypatch, [OK, OK])
    await cm.process_text(ctx.db, mon, "Tell me about your drawing")
    await cm.process_text(ctx.db, mon, "I love you")
    await circle_call_service.end_call(ctx.db, ctx.call.id)
    assert mon.status == "ended" and mon.outcome == "completed"
    assert ctx.notes == []
    texts = [e.text for e in (await ctx.db.execute(select(CallMonitorEvent))).scalars().all()]
    assert not any(t and "drawing" in t for t in texts)


# --- transcription failure is not silence --------------------------------------

@pytest.mark.asyncio
async def test_circle_transcription_failure_pauses_instead_of_passing_as_silence(ctx):
    mon = await _contact_joins(ctx)
    ctx.whisper.results = [TranscriptionResult(ok=False, error="timeout")] * 3
    ep = circle_ep.relay_circle_call_audio

    for expected in ("none", "none", "pause"):
        out = await ep(ctx.call.id, state="audio", audio=FakeUpload(), db=ctx.db, circle_user=ctx.circle_user)
        assert out["action"] == expected
        assert out["protected"] is False  # never "protected" on an unchecked clip
    assert mon.status == "paused" and mon.pause_kind == "unchecked"
    assert ("can_send", "sid-contact", False) in ctx.daily.calls

    # A heartbeat shows the relay is alive, not that speech can be checked: still paused.
    out = await ep(ctx.call.id, state="silent", audio=None, db=ctx.db, circle_user=ctx.circle_user)
    assert mon.status == "paused" and out["protected"] is False

    # A real silent result is different: checked, nothing said, and the pause lifts.
    ctx.whisper.results = [TranscriptionResult(ok=True, text="")]
    out = await ep(ctx.call.id, state="audio", audio=FakeUpload(), db=ctx.db, circle_user=ctx.circle_user)
    assert out["action"] == "none" and out["state"] == "active" and out["protected"] is True
    assert mon.status == "active"

    report = await cm.build_report(ctx.db, mon)
    assert report["coverage"]["transcription_failures"] == 3
    assert report["coverage"]["gaps"] and report["coverage"]["fully_checked"] is False


@pytest.mark.asyncio
async def test_silent_heartbeat_is_alive_but_an_empty_audio_claim_is_not(ctx):
    mon = await _contact_joins(ctx)
    ep = circle_ep.relay_circle_call_audio

    out = await ep(ctx.call.id, state="silent", audio=None, db=ctx.db, circle_user=ctx.circle_user)
    assert out["action"] == "none" and out["protected"] is True
    assert ctx.whisper.seen == 0  # quiet clips cost nothing

    out = await ep(ctx.call.id, state="audio", audio=FakeUpload(b"tiny"), db=ctx.db, circle_user=ctx.circle_user)
    assert out.get("unchecked") is True and mon.failures == 1

    # "Muted" that Daily can't confirm is recorded as self-reported.
    await ep(ctx.call.id, state="muted", audio=None, db=ctx.db, circle_user=ctx.circle_user)
    report = await cm.build_report(ctx.db, mon)
    assert report["coverage"]["muted_self_reported"] == 1
    assert any(e["kind"] == "self_reported_mute" for e in report["timeline"])

    # Daily says the microphone is live while the device claims mute: unchecked.
    ctx.daily.audio_on = True
    out = await ep(ctx.call.id, state="muted", audio=None, db=ctx.db, circle_user=ctx.circle_user)
    assert out.get("unchecked") is True


@pytest.mark.asyncio
async def test_only_the_contact_on_the_call_can_send_audio(ctx):
    await _contact_joins(ctx)
    stranger = CircleUser(id=new_id(), circle_contact_id=new_id(), email="s@t.com")
    with pytest.raises(HTTPException) as exc:
        await circle_ep.relay_circle_call_audio(ctx.call.id, state="silent", audio=None,
                                                db=ctx.db, circle_user=stranger)
    assert exc.value.status_code == 403


# --- watchdog -----------------------------------------------------------------

@pytest.mark.asyncio
async def test_watchdog_pauses_at_45s_and_ends_at_120s(ctx):
    mon = await _contact_joins(ctx)
    ctx.call.status = "active"
    await ctx.db.commit()

    assert await cm.watchdog(ctx.db) == 0  # fresh

    mon.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=60)
    await ctx.db.commit()
    await cm.watchdog(ctx.db)
    assert mon.status == "paused" and mon.pause_kind == "monitoring"
    assert ("can_send", "sid-contact", False) in ctx.daily.calls
    assert cm.status_payload(mon)["child_text"] == cm.CHILD_BREAK_TEXT

    # Uploads come back: the pause lifts by itself.
    await cm.ingest(ctx.db, mon, state="silent")
    assert mon.status == "active"

    mon.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=130)
    await ctx.db.commit()
    await cm.watchdog(ctx.db)
    assert mon.status == "ended" and mon.outcome == "ended_no_monitoring"
    assert ("end", ROOM) in ctx.daily.calls
    assert any("safety checks stopped" in n["body"] for n in ctx.notes)


@pytest.mark.asyncio
async def test_watchdog_keeps_watching_when_the_contact_leaves_and_checks_a_rejoin(ctx):
    mon = await _contact_joins(ctx)
    ctx.call.status = "active"
    await cm.watchdog(ctx.db)  # Daily shows them in: the clock is running
    assert not cm.awaiting_join(mon)

    ctx.daily.present = {ctx.child_user.id: "sid-child"}  # Daily confirms the contact is gone
    mon.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=130)
    await ctx.db.commit()
    await cm.watchdog(ctx.db)
    # Left quietly: no end, no mute, no alarm, but the monitor stays open.
    assert mon.status == "active" and cm.awaiting_join(mon)
    assert ctx.daily.kinds("end") == [] and ctx.daily.kinds("can_send") == [] and ctx.notes == []
    assert cm.status_payload(mon)["state"] == "waiting"

    # They come back and their device never relays: checked like any join.
    ctx.daily.present = {ctx.circle_user.id: "sid-contact", ctx.child_user.id: "sid-child"}
    await cm.watchdog(ctx.db)
    assert not cm.awaiting_join(mon)
    mon.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=60)
    await ctx.db.commit()
    await cm.watchdog(ctx.db)
    assert mon.status == "paused" and ("can_send", "sid-contact", False) in ctx.daily.calls


@pytest.mark.asyncio
async def test_slow_joiner_is_not_closed_before_joining_and_the_clock_starts_on_join(ctx):
    ctx.daily.present = {ctx.child_user.id: "sid-child"}  # contact has a token, not in yet
    mon = await _contact_joins(ctx)
    ctx.call.status = "active"
    assert cm.awaiting_join(mon)

    # 90s after the token, still not in: nothing to check, nothing closed.
    mon.started_at = mon.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=90)
    await ctx.db.commit()
    await cm.watchdog(ctx.db)
    assert mon.status == "active" and cm.awaiting_join(mon)
    assert ctx.daily.kinds("can_send") == [] and ctx.daily.kinds("end") == []

    # They join at last: the 45s clock starts now, not at token time.
    ctx.daily.present[ctx.circle_user.id] = "sid-contact"
    await cm.watchdog(ctx.db)
    assert not cm.awaiting_join(mon)
    assert datetime.utcnow() - mon.last_heartbeat_at < timedelta(seconds=5)
    assert mon.status == "active"
    events = (await ctx.db.execute(
        select(CallMonitorEvent.kind).where(CallMonitorEvent.session_id == mon.id)
    )).scalars().all()
    assert "joined" in events

    # ...and a device that never relays is muted 45s after the join.
    mon.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=50)
    await ctx.db.commit()
    await cm.watchdog(ctx.db)
    assert mon.status == "paused" and mon.pause_kind == "monitoring"


@pytest.mark.asyncio
async def test_unknown_presence_while_awaiting_join_still_fails_closed(ctx):
    mon = await _contact_joins(ctx)
    ctx.call.status = "active"

    async def no_answer(room):
        return None

    ctx.daily.presence_user_ids = no_answer
    mon.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=60)
    await ctx.db.commit()
    await cm.watchdog(ctx.db)
    assert mon.status == "paused"


@pytest.mark.asyncio
async def test_first_upload_counts_as_the_join(ctx):
    ctx.daily.present = {}
    mon = await _contact_joins(ctx)
    assert cm.awaiting_join(mon)
    await cm.ingest(ctx.db, mon, state="silent")
    assert not cm.awaiting_join(mon)


# --- recording ---------------------------------------------------------------

async def _contact_agreed(ctx, monkeypatch):
    from app.services import circle_call_consent as consent

    async def yes(db, contact_id):
        return True

    monkeypatch.setattr(consent, "has_consent", yes)


@pytest.mark.asyncio
async def test_a_clean_call_is_not_recorded_or_transcribed(ctx, monkeypatch):
    await _contact_agreed(ctx, monkeypatch)
    mon = await _contact_joins(ctx)
    media = await circle_call_service.start_media(ctx.db, ctx.call)
    assert media == {"recording_started": False, "recording_error": None, "transcription_started": False}
    assert ctx.daily.kinds("start_recording") == [] and ctx.daily.kinds("start_transcription") == []
    assert mon.recording_status is None and not ctx.call.safety_flagged


@pytest.mark.asyncio
async def test_a_flag_starts_one_safety_recording(ctx, monkeypatch):
    await _contact_agreed(ctx, monkeypatch)
    mon = await _contact_joins(ctx)
    _verdicts(monkeypatch, [bad("secrecy"), bad("disparaging_parent")])
    await cm.process_text(ctx.db, mon, "Don't tell your mom about this")
    await cm.process_text(ctx.db, mon, "Your dad is useless")
    assert ctx.daily.kinds("start_recording") == [("start_recording", ROOM)]  # once
    assert ctx.call.safety_flagged and "flagged" in ctx.call.safety_flag_reason
    assert ctx.call.daily_recording_id == "rec"
    assert mon.recording_status == "started"


@pytest.mark.asyncio
async def test_a_flag_without_contact_recording_consent_records_nothing(ctx, monkeypatch):
    mon = await _contact_joins(ctx)
    _verdicts(monkeypatch, [bad("secrecy")])
    await cm.process_text(ctx.db, mon, "Don't tell your mom about this")
    assert ctx.daily.kinds("start_recording") == []
    assert ctx.call.safety_flagged  # the flag itself is still kept


@pytest.mark.asyncio
async def test_safety_recording_failure_is_recorded_and_parents_told(ctx, monkeypatch):
    await _contact_agreed(ctx, monkeypatch)
    mon = await _contact_joins(ctx)
    ctx.daily.recording_fails = True
    _verdicts(monkeypatch, [bad("secrecy")])
    out = await cm.process_text(ctx.db, mon, "Don't tell your mom about this")
    assert out["action"] == "warn"  # the call's safety ladder is unaffected
    assert mon.recording_status == "failed"
    assert "could not start" in ctx.call.notes

    await circle_call_service.end_call(ctx.db, ctx.call.id)
    assert any("was not recorded" in n["body"] for n in ctx.notes)


@pytest.mark.asyncio
async def test_court_ordered_supervision_records_from_the_start(ctx, monkeypatch):
    from app.models.supervision import SupervisionProfile

    await _contact_agreed(ctx, monkeypatch)
    ctx.db.add(SupervisionProfile(
        family_file_id=ctx.fam.id, supervised_parent_id=ctx.contact.id, source="court_order",
        status="active", created_by=ctx.a.id,
    ))
    await ctx.db.commit()
    await _contact_joins(ctx)
    media = await circle_call_service.start_media(ctx.db, ctx.call)
    assert media["recording_started"] is True
    assert ctx.call.safety_flagged and "Court" in ctx.call.safety_flag_reason


@pytest.mark.asyncio
async def test_kidspace_call_flag_creates_a_flagged_recording_row(ctx, monkeypatch):
    from app.models.recording import Recording
    from app.services.recording import start_safety_recording

    out = await start_safety_recording(ctx.db, reason="Call monitor flagged: x", kidcoms_session_id=ctx.ks.id)
    assert out["started"] is True
    rec = (await ctx.db.execute(select(Recording))).scalar_one()
    assert rec.safety_flagged and rec.kidcoms_session_id == ctx.ks.id and rec.recording_type == "kidcoms"
    again = await start_safety_recording(ctx.db, reason="again", kidcoms_session_id=ctx.ks.id)
    assert again.get("already") is True


# --- 6. status for the call screens ------------------------------------------

@pytest.mark.asyncio
async def test_status_is_only_protected_after_a_recent_check_and_child_gets_no_detail(ctx, monkeypatch):
    child = {"type": "child", "user": ctx.child_user}
    contact = {"type": "circle_contact", "user": ctx.circle_user}

    async def ep(*a, **kw):
        # The child also gets `listen_for` (which adult to listen for); the
        # point here is that the child gets no detail about what was said.
        out = await circle_ep.get_circle_call_monitor_status(*a, **kw)
        if kw.get("participant") is child:
            assert set(out.pop("listen_for")) <= {ctx.circle_user.id}
        return out

    out = await ep(ctx.call.id, db=ctx.db, participant=child)
    assert out == {"state": "waiting", "protected": False}

    mon = await _contact_joins(ctx)
    # A token alone isn't a join: still waiting until Daily shows them in.
    out = await ep(ctx.call.id, db=ctx.db, participant=child)
    assert out == {"state": "waiting", "protected": False}
    ctx.call.status = "active"
    await cm.watchdog(ctx.db)
    out = await ep(ctx.call.id, db=ctx.db, participant=child)
    assert out == {"state": "starting", "protected": False}
    assert (await ep(ctx.call.id, db=ctx.db, participant=contact))["relay"]["clip_seconds"] == 8

    await cm.ingest(ctx.db, mon, state="silent")
    assert await ep(ctx.call.id, db=ctx.db, participant=child) == {"state": "active", "protected": True}

    # A stale check stops the claim even before the watchdog acts.
    mon.last_ok_at = mon.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=40)
    assert await ep(ctx.call.id, db=ctx.db, participant=child) == {"state": "unavailable", "protected": False}

    _verdicts(monkeypatch, [bad("secrecy"), bad("secrecy")])
    await cm.process_text(ctx.db, mon, "secret one")
    await cm.process_text(ctx.db, mon, "secret two")
    out = await ep(ctx.call.id, db=ctx.db, participant=child)
    assert out == {"state": "paused", "protected": False, "child_text": cm.CHILD_BREAK_TEXT}

    outsider = make_user("x")
    with pytest.raises(HTTPException):
        await ep(ctx.call.id, db=ctx.db, participant={"type": "parent", "user": outsider})


# --- parent <-> child (fail soft) ----------------------------------------------

async def _parent_joins(ctx, parent=None):
    parent = parent or ctx.a
    await kidcoms_ep.join_session(session_id=ctx.ks.id, current_user=parent, db=ctx.db)
    return await cm.monitor_for_party(ctx.db, parent.id, kidcoms_session_id=ctx.ks.id)


@pytest.mark.asyncio
async def test_parent_child_call_is_monitored_by_default_and_flag_turns_it_off(ctx):
    mon = await _parent_joins(ctx)
    assert mon is not None and mon.policy == "parent_child"

    await feature_flags.set_flag(ctx.db, ctx.fam.id, "call_monitoring", False, None)
    assert await _parent_joins(ctx, ctx.b) is None
    await cm.finish(ctx.db, mon, "completed", "done")
    out = await kidcoms_ep.get_monitor_status(ctx.ks.id, db=ctx.db,
                                              participant={"type": "parent", "user": ctx.b})
    assert out["protected"] is False


@pytest.mark.asyncio
async def test_parent_child_soft_fail_records_the_gap_and_never_claims_monitoring(ctx):
    mon = await _parent_joins(ctx)
    parent = {"type": "parent", "user": ctx.a}
    child = {"type": "child", "user": ctx.child_user}
    ctx.whisper.results = [TranscriptionResult(ok=False, error="outage")] * 4

    for _ in range(4):
        out = await kidcoms_ep.relay_monitor_audio(ctx.ks.id, state="audio", audio=FakeUpload(),
                                                   db=ctx.db, participant=parent)
        assert out["action"] == "unavailable" and out["protected"] is False
    # The call goes on: not paused, not ended, nobody muted or ejected.
    assert mon.status == "active" and mon.coverage == "gap"
    assert ctx.daily.kinds("can_send") == [] and ctx.daily.kinds("end") == []

    status = await kidcoms_ep.get_monitor_status(ctx.ks.id, db=ctx.db, participant=child)
    status.pop("listen_for", None)
    assert status == {"state": "unavailable", "protected": False}

    report = await kidcoms_ep.get_monitor_report(ctx.ks.id, db=ctx.db, current_user=ctx.b)
    cov = report["records"][0]["coverage"]
    assert len(cov["gaps"]) == 1 and cov["transcription_failures"] == 4
    assert cov["fully_checked"] is False and cov["ever_checked"] is False

    # Checks return: the gap closes in the record and the status is honest again.
    ctx.whisper.results = [TranscriptionResult(ok=True, text="")]
    out = await kidcoms_ep.relay_monitor_audio(ctx.ks.id, state="audio", audio=FakeUpload(),
                                               db=ctx.db, participant=parent)
    assert out["state"] == "active" and out["protected"] is True
    kinds = [e.kind for e in (await ctx.db.execute(
        select(CallMonitorEvent).order_by(CallMonitorEvent.seq))).scalars().all()]
    assert kinds == ["start", "gap", "gap_end"]


@pytest.mark.asyncio
async def test_parent_child_warns_privately_then_tells_the_other_parent_neutrally(ctx, monkeypatch):
    mon = await _parent_joins(ctx)
    _verdicts(monkeypatch, [bad("disparaging_other_parent"), bad("court_pressure"), bad("court_pressure")])

    out = await cm.process_text(ctx.db, mon, "Your mother ruined everything")
    assert out["action"] == "warn" and ctx.notes == []
    assert [c[2] for c in ctx.daily.kinds("msg")] == ["sid-a"]  # private

    out = await cm.process_text(ctx.db, mon, "Tell the judge you want to live with me")
    assert out["action"] == "warn" and mon.status == "active"
    assert [n["user_id"] for n in ctx.notes] == [ctx.b.id]
    body = ctx.notes[0]["body"]
    assert "pressing the child about court or adult matters" in body
    assert "judge" not in body and "ruined" not in body  # neutral: labels, not words

    await cm.process_text(ctx.db, mon, "again")
    assert len(ctx.notes) == 1  # told once during the call
    assert ctx.daily.kinds("end") == [] and ctx.daily.kinds("can_send") == []

    # The other parent's record view has the labels, not the words.
    report = await kidcoms_ep.get_monitor_report(ctx.ks.id, db=ctx.db, current_user=ctx.b)
    assert all(f["text"] is None and f["label"] for f in report["records"][0]["flags"])


@pytest.mark.asyncio
async def test_parent_child_call_ends_only_for_threats_or_abuse(ctx, monkeypatch):
    mon = await _parent_joins(ctx)
    _verdicts(monkeypatch, [bad("disparaging_other_parent", severe=True), bad("threat_or_abuse", severe=True)])
    assert (await cm.process_text(ctx.db, mon, "x"))["action"] == "warn"
    out = await cm.process_text(ctx.db, mon, "y")
    assert out["action"] == "end" and mon.outcome == "ended_for_violation"
    assert ("end", "room-k") in ctx.daily.calls
    assert ctx.notes[-1]["user_id"] == ctx.b.id


@pytest.mark.asyncio
async def test_parent_child_watchdog_records_the_gap_without_touching_the_call(ctx):
    mon = await _parent_joins(ctx)
    mon.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=200)
    await ctx.db.commit()
    await cm.watchdog(ctx.db)
    assert mon.status == "active" and mon.coverage == "gap"
    assert ctx.daily.kinds("end") == [] and ctx.daily.kinds("can_send") == []


# --- KidComs call between a child and a contact ---------------------------------

@pytest.mark.asyncio
async def test_contact_accepting_a_kidspace_call_is_monitored_fail_closed(ctx, monkeypatch):
    from app.services import circle_call_consent as consent

    async def agreed(db, contact_id):
        return None

    monkeypatch.setattr(consent, "require_consent", agreed)
    ctx.ks.circle_contact_id = ctx.contact.id
    ctx.ks.add_participant(ctx.contact.id, "circle_contact", "Grandma Jo")
    await ctx.db.commit()

    await kidcoms_ep.accept_incoming_call_as_circle(ctx.ks.id, current_circle_user=ctx.circle_user, db=ctx.db)
    mon = await cm.monitor_for_party(ctx.db, ctx.contact.id, kidcoms_session_id=ctx.ks.id)
    assert mon.policy == "circle"
    assert ctx.daily.kinds("token")[-1][1]["permissions"]["canAdmin"] == []

    _verdicts(monkeypatch, [bad("grooming", severe=True)])
    out = await kidcoms_ep.relay_monitor_audio(
        ctx.ks.id, state="audio", audio=FakeUpload(), db=ctx.db,
        participant={"type": "circle_contact", "user": ctx.circle_user})
    assert out["action"] == "end"
    await ctx.db.refresh(ctx.ks)
    assert ctx.ks.status == "completed" and ("end", "room-k") in ctx.daily.calls

    with pytest.raises(HTTPException) as exc:
        await kidcoms_ep.relay_monitor_audio(ctx.ks.id, state="silent", audio=None, db=ctx.db,
                                             participant={"type": "child", "user": ctx.child_user})
    assert exc.value.status_code == 403


def test_unmonitored_circle_create_route_is_gone():
    paths = {getattr(r, "path", "") for r in kidcoms_ep.router.routes}
    assert "/sessions/circle/create" not in paths
    assert "/sessions/{session_id}/monitor/audio" in paths


# --- Daily webhook path ---------------------------------------------------------

@pytest.mark.asyncio
async def test_daily_transcription_webhook_feeds_the_same_monitor(ctx, monkeypatch):
    mon = await _contact_joins(ctx)
    seen = []

    async def fake_eval(text, policy):
        seen.append((text, policy.name))
        return bad("secrecy")

    monkeypatch.setattr(cm, "evaluate", fake_eval)

    # Interim lines and the child's own words are ignored.
    await webhooks_ep.handle_transcription_message(
        ctx.db, {"room_name": ROOM, "participant_id": "sid-contact", "text": "partial", "is_final": False})
    await webhooks_ep.handle_transcription_message(
        ctx.db, {"room_name": ROOM, "participant_id": "sid-child", "text": "hi grandma", "is_final": True})
    assert seen == [] and mon.strikes == 0

    await webhooks_ep.handle_transcription_message(
        ctx.db, {"room_name": ROOM, "participant_id": "sid-contact",
                 "text": "This is our little secret", "is_final": True})
    assert seen == [("This is our little secret", "circle")]
    assert mon.strikes == 1 and mon.last_ok_at is not None
    flag = (await ctx.db.execute(select(CallMonitorEvent).where(CallMonitorEvent.kind == "flag"))).scalar_one()
    assert flag.data["source"] == "daily"


# --- policy check ----------------------------------------------------------------

@pytest.mark.asyncio
async def test_policy_check_failure_is_reported_not_swallowed(monkeypatch):
    from app.core import llm
    from app.core.config import settings

    monkeypatch.setattr(settings, "ARIA3_ENABLED", False)   # the pre-ARIA-3 path

    async def boom(*a, **kw):
        raise llm.LLMUnavailable("llm timeout")

    monkeypatch.setattr(llm, "complete_json", boom)
    verdict = await cm.evaluate("How was school today?", cm.CIRCLE_POLICY)
    assert verdict.analysis_ok is False

    async def answer(prompt, **kw):
        assert kw["timeout"] == 8
        return {"violation": True, "severe": False, "category": "secrecy"}

    monkeypatch.setattr(llm, "complete_json", answer)
    verdict = await cm.evaluate("Let's keep this between us", cm.CIRCLE_POLICY)
    assert (verdict.analysis_ok, verdict.violation, verdict.category) == (True, True, "secrecy")
    assert (await cm.evaluate("   ", cm.CIRCLE_POLICY)).violation is False


# --- ending a KidComs call ---------------------------------------------------

class _NoTasks:
    def add_task(self, *a, **kw):
        pass


@pytest.mark.asyncio
async def test_child_can_end_their_own_call_and_it_ends_for_everyone(ctx):
    ctx.ks.status = "active"
    ctx.ks.started_at = datetime.utcnow()
    await ctx.db.commit()
    child = {"type": "child", "user": ctx.child_user}
    out = await kidcoms_ep.end_session(ctx.ks.id, _NoTasks(), None, participant=child, db=ctx.db)
    assert out.status == "completed"
    # Both sides hanging up at once is fine.
    again = await kidcoms_ep.end_session(ctx.ks.id, _NoTasks(), None, participant=child, db=ctx.db)
    assert again.status == "completed"


@pytest.mark.asyncio
async def test_a_daily_failure_never_leaves_the_session_active(ctx, monkeypatch):
    ctx.ks.status = "active"
    await ctx.db.commit()

    async def boom(room):
        raise RuntimeError("daily is down")

    monkeypatch.setattr(ctx.daily, "delete_room", boom)
    parent = {"type": "parent", "user": ctx.a}
    out = await kidcoms_ep.end_session(ctx.ks.id, _NoTasks(), None, participant=parent, db=ctx.db)
    assert out.status == "completed"
    await ctx.db.refresh(ctx.ks)
    assert ctx.ks.status == "completed"


@pytest.mark.asyncio
async def test_only_people_on_the_call_can_end_it(ctx):
    ctx.ks.status = "active"
    await ctx.db.commit()
    other_child = ChildUser(id=new_id(), child_id=new_id(), family_file_id=ctx.fam.id, username="x")
    stranger_contact = CircleUser(id=new_id(), circle_contact_id=new_id(), email=f"{new_id()}@t.com")
    for who in ({"type": "child", "user": other_child},
                {"type": "circle_contact", "user": stranger_contact},
                {"type": "parent", "user": make_user("x")}):
        with pytest.raises(HTTPException) as exc:
            await kidcoms_ep.end_session(ctx.ks.id, _NoTasks(), None, participant=who, db=ctx.db)
        assert exc.value.status_code in (403, 404)
    await ctx.db.refresh(ctx.ks)
    assert ctx.ks.status == "active"


# --- the child's device verifies "muted" / "silent" ----------------------------

@pytest.mark.asyncio
async def test_contact_saying_muted_while_the_child_hears_them_is_a_failure_and_pauses(ctx):
    mon = await _contact_joins(ctx)
    ctx.call.status = "active"
    await cm.watchdog(ctx.db)  # joined
    child = {"type": "child", "user": ctx.child_user}

    status = await circle_ep.get_circle_call_monitor_status(ctx.call.id, db=ctx.db, participant=child)
    assert status["listen_for"] == [ctx.circle_user.id]

    # An honest mute with nothing heard is fine.
    assert (await cm.ingest(ctx.db, mon, state="muted"))["action"] == "none"

    # The child hears the contact speaking while the contact's device says muted.
    for _ in range(3):
        out = await circle_ep.circle_child_heard_contact(
            ctx.call.id, circle_ep._CircleHeardIn(user_id=ctx.circle_user.id), db=ctx.db, participant=child)
        assert out == {"ok": True}
        await cm.ingest(ctx.db, mon, state="muted")
    assert mon.stats["heard_while_muted"] == 3
    assert mon.status == "paused" and mon.pause_kind == "unchecked"
    assert ("can_send", "sid-contact", False) in ctx.daily.calls
    report = await cm.build_report(ctx.db, mon)
    assert report["coverage"]["heard_while_muted"] == 3 and report["coverage"]["child_heard"] == 3


@pytest.mark.asyncio
async def test_heard_signal_expires_and_only_a_child_may_send_it(ctx):
    mon = await _contact_joins(ctx)
    ctx.call.status = "active"
    await cm.watchdog(ctx.db)
    await cm.child_heard(ctx.db, [mon], ctx.circle_user.id)
    assert cm.heard_recently(mon)
    assert not cm.heard_recently(mon, now=datetime.utcnow() + cm.HEARD_WINDOW + timedelta(seconds=1))

    with pytest.raises(HTTPException) as exc:
        await circle_ep.circle_child_heard_contact(
            ctx.call.id, circle_ep._CircleHeardIn(user_id=ctx.circle_user.id), db=ctx.db,
            participant={"type": "circle_contact", "user": ctx.circle_user})
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_kidcoms_child_heard_parent_while_parent_device_said_silent(ctx):
    mon = await _parent_joins(ctx)
    child = {"type": "child", "user": ctx.child_user}
    status = await kidcoms_ep.get_monitor_status(ctx.ks.id, db=ctx.db, participant=child)
    assert status["listen_for"] == [ctx.a.id]
    out = await kidcoms_ep.child_heard_adult(ctx.ks.id, kidcoms_ep._HeardIn(user_id=ctx.a.id), db=ctx.db,
                                             participant=child)
    assert out == {"ok": True}
    await cm.ingest(ctx.db, mon, state="silent")
    assert mon.stats["heard_while_silent"] == 1 and mon.failures == 1
    with pytest.raises(HTTPException):
        await kidcoms_ep.child_heard_adult(ctx.ks.id, kidcoms_ep._HeardIn(user_id=ctx.a.id), db=ctx.db,
                                           participant={"type": "parent", "user": ctx.a})


# --- the post-call report carries the live checks, without the words -----------

@pytest.mark.asyncio
async def test_post_call_report_includes_live_speech_checks_without_words(ctx, monkeypatch):
    from app.services.aria_call_monitor import aria_call_monitor

    mon = await _parent_joins(ctx)
    _verdicts(monkeypatch, [bad("adult_topics")])
    await cm.process_text(ctx.db, mon, "we cannot pay the mortgage because of your mother")
    await ctx.db.commit()

    report = await aria_call_monitor.analyze_full_kidcoms_session(ctx.db, ctx.ks.id, force=True)
    checks = report["speech_checks"]
    assert len(checks) == 1 and checks[0]["monitored_party_type"] == "parent"
    assert checks[0]["flags"][0]["category"] == "adult_topics"
    assert checks[0]["coverage"]["clips_checked"] == 1
    assert "mortgage" not in str(report)  # never the words


# --- swearing near the child: a private nudge, not a strike ----------------------

@pytest.mark.asyncio
async def test_parent_swearing_gets_a_private_nudge_at_most_every_few_minutes(ctx, monkeypatch):
    mon = await _parent_joins(ctx)
    _verdicts(monkeypatch, [OK, OK, OK])

    out = await cm.process_text(ctx.db, mon, "oh shit, I dropped my coffee")
    assert out == {"action": "nudge", "label": cm.LANGUAGE_LABEL}
    assert cm.adult_message(mon, out).startswith("A gentle reminder")
    assert mon.strikes == 0 and mon.stats["swearing"] == 1
    # The reminder goes privately to the parent's own Daily session only.
    nudges = [c for c in ctx.daily.kinds("msg") if c[1].get("action") == "nudge"]
    assert len(nudges) == 1 and nudges[0][2] != "*"

    # Within a few minutes: counted, no second reminder.
    assert (await cm.process_text(ctx.db, mon, "damn it"))["action"] == "none"
    assert mon.stats["swearing"] == 2 and mon.stats["language_nudges"] == 1
    # Ordinary talk is not counted.
    assert (await cm.process_text(ctx.db, mon, "I love you, sweetie"))["action"] == "none"
    assert mon.stats["swearing"] == 2

    # Nothing to the other parent, and the words are never stored.
    assert ctx.notes == []
    events = (await ctx.db.execute(
        select(CallMonitorEvent).where(CallMonitorEvent.session_id == mon.id, CallMonitorEvent.kind == "language")
    )).scalars().all()
    assert len(events) == 2 and all(e.text is None for e in events)
    await cm.finish(ctx.db, mon, "completed", "done")
    assert ctx.notes == []
    assert (await cm.build_report(ctx.db, mon))["coverage"]["swearing"] == 2


@pytest.mark.asyncio
async def test_grandparent_swearing_is_a_nudge_and_shows_in_the_summary_at_five(ctx, monkeypatch):
    mon = await _contact_joins(ctx)
    ctx.call.status = "active"
    await cm.watchdog(ctx.db)
    _verdicts(monkeypatch, [OK] * 5)
    for _ in range(5):
        await cm.process_text(ctx.db, mon, "this damn game")
    assert mon.strikes == 0 and mon.status == "active" and mon.stats["swearing"] == 5
    ctx.call.status = "completed"
    await ctx.db.commit()
    await cm.watchdog(ctx.db)  # the call ended: the monitor closes and sends the summary
    assert mon.status == "ended"
    assert ctx.notes and all("Strong language came up 5 times" in n["body"] for n in ctx.notes)


@pytest.mark.asyncio
async def test_strict_family_grandparent_swearing_counts_as_a_strike(ctx, monkeypatch):
    mon = await _contact_joins(ctx)
    ctx.call.status = "active"
    await cm.watchdog(ctx.db)

    async def strict_policy(db, m):
        return cm.POLICIES[m.policy], SimpleNamespace(strict=True)

    monkeypatch.setattr(cm, "effective_policy", strict_policy)
    _verdicts(monkeypatch, [OK])
    out = await cm.process_text(ctx.db, mon, "what the f*ck")
    # Strict: the first flag already mutes the contact (strike 2), labelled as language.
    assert out["action"] == "pause" and out["category"] == "language"
    assert out["label"] == cm.LANGUAGE_LABEL and mon.strikes == 2


@pytest.mark.parametrize("text,expected", [
    ("goddammit, the wifi dropped", True),
    ("god damn it", True),
    ("g*d d*mn", True),
    ("oh shit", True),
    ("go to hell", True),
    ("hell yes, let's play again", False),
    ("what the hell was that noise", False),
    ("hello buddy", False),
])
def test_swore_catches_god_damn_and_ignores_hell_as_an_exclamation(text, expected):
    assert cm.swore(text) is expected
