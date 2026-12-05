"""Supervised visits: a failed transcription is a gap, not silence, and a
"muted" heartbeat has to say so (and is listed as self-reported when Daily
can't confirm it)."""

from datetime import date
from types import SimpleNamespace

import pytest
import pytest_asyncio

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app.api.v1.endpoints import kidcoms as kidcoms_ep
from app.api.v1.endpoints import supervision as sup_ep
from app.models.child import Child
from app.models.kidcoms import KidComsSession
from app.services import feature_flags
from app.services import supervision as svc
from app.services.transcription import TranscriptionResult, TranscriptionService


class FakeDaily:
    def __init__(self):
        self.calls = []
        self.audio_on = None

    async def create_meeting_token(self, **kw):
        return "tok"

    async def present_session_ids(self, room):
        return {}

    async def participant_audio_on(self, room, user_id):
        return self.audio_on

    async def set_can_send(self, *a):
        self.calls.append(("can_send", a))
        return True

    async def send_app_message(self, room, data, recipient="*"):
        self.calls.append(("msg", data, recipient))
        return True

    async def end_session(self, room):
        return True


class FakeWhisper:
    def __init__(self):
        self.results = []

    async def transcribe_checked(self, data, audio_format="webm", **kw):
        return self.results.pop(0)


class Upload:
    content_type = "audio/webm"

    def __init__(self, data):
        self.data = data

    async def read(self, n=-1):
        return self.data


CLIP = Upload(b"x" * 4000)
HEARTBEAT = Upload(b"\x00" * 8)


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="K", last_name="T",
                  date_of_birth=date(2017, 1, 1), status="active")
    ks = KidComsSession(id=new_id(), family_file_id=fam.id, child_id=child.id,
                        initiated_by_id=a.id, initiated_by_type="parent", status="waiting",
                        daily_room_name="room-1", daily_room_url="https://x.daily.co/room-1")
    db.add_all([a, b, fam, child, ks])
    # COPPA: verified parental consent, so the child-reaching paths open.
    db.add(consent_for(child.id, fam.id, a.id))
    await db.commit()
    await feature_flags.set_flag(db, fam.id, "supervised_visits", True, None)

    daily, whisper = FakeDaily(), FakeWhisper()
    import app.services.daily_video as dv
    import app.services.transcription as wt

    monkeypatch.setattr(dv, "daily_service", daily)
    monkeypatch.setattr(kidcoms_ep, "daily_service", daily)
    monkeypatch.setattr(wt, "transcription_service", whisper)

    async def clean(text, profile):
        return svc.Verdict(True)

    monkeypatch.setattr(svc, "evaluate", clean)

    p = await sup_ep.propose_profile(fam.id, sup_ep.ProfileIn(supervised="other"), db=db, current_user=b)
    await sup_ep.approve_profile(p.id, db=db, current_user=a)
    joined = await kidcoms_ep.join_session(session_id=ks.id, current_user=a, db=db)
    sid = joined.supervision["session_id"]

    async def send(upload, mic_state=None):
        return await sup_ep.relay_audio(sid, audio=upload, mic_state=mic_state, db=db, current_user=a)

    yield SimpleNamespace(db=db, a=a, b=b, sid=sid, daily=daily, whisper=whisper, send=send)
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_three_failed_transcriptions_pause_the_visit_and_show_in_the_report(ctx):
    ctx.whisper.results = [TranscriptionResult(ok=False, error="timeout")] * 3
    assert (await ctx.send(CLIP, "live"))["status"] == "active"
    assert (await ctx.send(CLIP, "live"))["status"] == "active"
    out = await ctx.send(CLIP, "live")
    assert out["action"] == "pause" and out["status"] == "paused"
    assert ctx.daily.calls and any(c[0] == "msg" and c[1].get("child_text") for c in ctx.daily.calls)

    report = await sup_ep.session_report(ctx.sid, db=ctx.db, current_user=ctx.b)
    gaps = report["monitoring_gaps"]
    assert len(gaps) == 3 and {g["reason"] for g in gaps} == {"transcription_failed"}
    assert report["fully_checked"] is False

    # Still failing: the visit stays paused (it used to resume on any upload).
    ctx.whisper.results = [TranscriptionResult(ok=False, error="timeout")]
    assert (await ctx.send(CLIP, "live"))["status"] == "paused"

    # A clip that really is checked lifts the pause.
    ctx.whisper.results = [TranscriptionResult(ok=True, text="")]
    assert (await ctx.send(CLIP, "live"))["status"] == "active"


@pytest.mark.asyncio
async def test_real_silence_is_not_a_gap(ctx):
    ctx.whisper.results = [TranscriptionResult(ok=True, text="")] * 4
    for _ in range(4):
        out = await ctx.send(CLIP, "live")
        assert out["action"] == "none" and out["status"] == "active"
    report = await sup_ep.session_report(ctx.sid, db=ctx.db, current_user=ctx.b)
    assert report["monitoring_gaps"] == [] and report["fully_checked"] is True


@pytest.mark.asyncio
async def test_empty_heartbeat_must_claim_mute_and_is_listed_as_self_reported(ctx):
    # Tiny upload without the microphone state: proves nothing, counts as unchecked.
    for expected in ("active", "active", "paused"):
        assert (await ctx.send(HEARTBEAT, None))["status"] == expected

    # While uploads are unchecked, a "muted" heartbeat doesn't lift the pause...
    assert (await ctx.send(HEARTBEAT, "muted"))["status"] == "paused"
    # ...the supervised parent acknowledging does.
    await sup_ep.acknowledge_and_resume(ctx.sid, db=ctx.db, current_user=ctx.a)

    # Says "muted", Daily can't confirm: alive, and the report says self-reported (once per stretch).
    assert (await ctx.send(HEARTBEAT, "muted"))["status"] == "active"
    await ctx.send(HEARTBEAT, "muted")
    report = await sup_ep.session_report(ctx.sid, db=ctx.db, current_user=ctx.b)
    assert len(report["self_reported_mute"]) == 1 and report["fully_checked"] is False

    # Daily says the microphone is live while the device claims mute: unchecked.
    ctx.daily.audio_on = True
    out = await ctx.send(HEARTBEAT, "muted")
    assert out.get("unchecked") is True
    report = await sup_ep.session_report(ctx.sid, db=ctx.db, current_user=ctx.b)
    assert report["monitoring_gaps"][-1]["reason"] == "mute_mismatch"

    # Daily confirms the mute: recorded as muted, not self-reported.
    ctx.daily.audio_on = False
    await ctx.send(HEARTBEAT, "muted")
    report = await sup_ep.session_report(ctx.sid, db=ctx.db, current_user=ctx.b)
    assert report["timeline"][-1]["kind"] == "muted"


@pytest.mark.asyncio
async def test_the_reason_for_a_pause_is_never_broadcast_to_the_room(ctx, monkeypatch):
    async def flagged(text, profile):
        return svc.Verdict(True, True, False, "court case", "Discussed the court case")

    monkeypatch.setattr(svc, "evaluate", flagged)
    ctx.whisper.results = [TranscriptionResult(ok=True, text="the judge said")] * 2
    assert (await ctx.send(CLIP, "live"))["action"] == "warn"
    out = await ctx.send(CLIP, "live")
    assert out["action"] == "pause" and out["reason"] == "Discussed the court case"
    for _, data, recipient in [c for c in ctx.daily.calls if c[0] == "msg"]:
        if recipient == "*":
            assert "reason" not in data and "rule" not in data


@pytest.mark.asyncio
async def test_transcription_reports_failure_separately_from_silence(monkeypatch):
    from app.core.config import settings

    service = TranscriptionService()
    monkeypatch.setattr(settings, "DEEPGRAM_API_KEY", "dg-test")

    class FakeHTTP:
        def __init__(self, outcome):
            self.outcome = outcome

        async def post(self, *a, **kw):
            if isinstance(self.outcome, Exception):
                raise self.outcome
            status, body = self.outcome
            return SimpleNamespace(status_code=status, text="", json=lambda: body)

    def respond(transcript):
        return (200, {"results": {"channels": [{"alternatives": [{"transcript": transcript, "confidence": 0.9}]}]}})

    service._client = FakeHTTP(respond(""))
    quiet = await service.transcribe_checked(b"x" * 500)
    assert quiet.ok is True and quiet.text == ""

    service._client = FakeHTTP(respond("is your mom home"))
    heard = await service.transcribe_checked(b"x" * 500)
    assert heard.ok is True and heard.text == "is your mom home"

    service._client = FakeHTTP((503, {}))
    failed = await service.transcribe_checked(b"x" * 500)
    assert failed.ok is False and failed.error == "http_503"

    service._client = FakeHTTP(RuntimeError("network"))
    assert (await service.transcribe_checked(b"x" * 500)).ok is False

    monkeypatch.setattr(settings, "DEEPGRAM_API_KEY", None)
    assert (await service.transcribe_checked(b"x" * 500)).error == "not_configured"


@pytest.mark.asyncio
async def test_call_screen_status_follows_the_supervised_relay(ctx):
    me = {"type": "parent", "user": ctx.b}

    async def status():
        ks_id = (await sup_ep._session_for(ctx.db, ctx.sid, ctx.a))[0].kidcoms_session_id
        return await kidcoms_ep.get_monitor_status(ks_id, db=ctx.db, participant=me)

    ctx.whisper.results = [TranscriptionResult(ok=True, text="")]
    await ctx.send(CLIP, "live")
    out = await status()
    assert out["state"] == "active" and out["protected"] is True

    ctx.whisper.results = [TranscriptionResult(ok=False, error="x")] * 3
    await ctx.send(CLIP, "live")
    assert (await status())["protected"] is False  # one unchecked clip is enough to stop the claim
    await ctx.send(CLIP, "live")
    await ctx.send(CLIP, "live")
    out = await status()
    assert out["state"] == "paused" and out["protected"] is False
