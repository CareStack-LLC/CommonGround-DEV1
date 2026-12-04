"""AI-supervised visits (client-relay mode): rules, escalation, fail-closed, report."""

from datetime import date, datetime, timedelta

import pytest
import pytest_asyncio
from fastapi import HTTPException

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app.api.v1.endpoints import kidcoms as kidcoms_ep
from app.api.v1.endpoints import supervision as sup_ep
from app.models.child import Child
from app.models.kidcoms import KidComsSession
from app.models.supervision import SupervisionEvent
from app.services import feature_flags
from app.services import supervision as svc


class FakeDaily:
    def __init__(self):
        self.calls = []

    async def create_meeting_token(self, **kw):
        self.calls.append(("token", kw))
        return "tok"

    async def present_session_ids(self, room):
        return {}

    async def set_can_send(self, *a):
        self.calls.append(("can_send", a))
        return True

    async def send_app_message(self, room, data, recipient="*"):
        self.calls.append(("msg", data))
        return True

    async def end_session(self, room):
        self.calls.append(("end", room))
        return True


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

    fake = FakeDaily()
    import app.services.daily_video as dv
    monkeypatch.setattr(dv, "daily_service", fake)
    monkeypatch.setattr(kidcoms_ep, "daily_service", fake)
    yield {"db": db, "a": a, "b": b, "fam": fam, "ks": ks, "daily": fake}
    await db.close()
    await engine.dispose()


async def _active_profile_for_a(ctx):
    # B proposes that A's visits are supervised; A can't approve, B can't either (creator) ...
    p = await sup_ep.propose_profile(ctx["fam"].id, sup_ep.ProfileIn(supervised="other"),
                                     db=ctx["db"], current_user=ctx["b"])
    with pytest.raises(HTTPException):
        await sup_ep.approve_profile(p.id, db=ctx["db"], current_user=ctx["b"])
    # ... the other parent (A) agrees to the rules.
    return await sup_ep.approve_profile(p.id, db=ctx["db"], current_user=ctx["a"])


async def _join_as_a(ctx):
    return await kidcoms_ep.join_session(session_id=ctx["ks"].id, current_user=ctx["a"], db=ctx["db"])


def _stub_verdicts(monkeypatch, verdicts):
    it = iter(verdicts)

    async def fake_eval(text, profile):
        return next(it)

    monkeypatch.setattr(svc, "evaluate", fake_eval)


@pytest.mark.asyncio
async def test_supervised_parent_joins_as_non_owner_with_rules(ctx):
    profile = await _active_profile_for_a(ctx)
    assert profile.status == "active"
    resp = await _join_as_a(ctx)
    assert resp.supervision and resp.supervision["rules"]
    token_call = next(kw for kind, kw in ctx["daily"].calls if kind == "token")
    assert token_call["is_owner"] is False
    assert token_call["exp_minutes"] == 60

    # The other parent joins normally.
    resp_b = await kidcoms_ep.join_session(session_id=ctx["ks"].id, current_user=ctx["b"], db=ctx["db"])
    assert resp_b.supervision is None


@pytest.mark.asyncio
async def test_supervised_parent_cannot_revoke(ctx):
    profile = await _active_profile_for_a(ctx)
    with pytest.raises(HTTPException) as exc:
        await sup_ep.revoke_profile(profile.id, db=ctx["db"], current_user=ctx["a"])
    assert exc.value.status_code == 403
    out = await sup_ep.revoke_profile(profile.id, db=ctx["db"], current_user=ctx["b"])
    assert out.status == "revoked"


@pytest.mark.asyncio
async def test_warn_then_pause_then_end(ctx, monkeypatch):
    await _active_profile_for_a(ctx)
    sid = (await _join_as_a(ctx)).supervision["session_id"]
    sup, fam, profile = await sup_ep._session_for(ctx["db"], sid, ctx["a"])
    v = svc.Verdict
    _stub_verdicts(monkeypatch, [
        v(True), v(True, True, False, "disparaging the other parent", "Talked badly about the other parent"),
        v(True, True, False, "court case", "Discussed the court case"),
        v(True, True, False, "secrets", "Asked the child to keep a secret"),
    ])
    assert (await svc.process_transcript(ctx["db"], sup, profile, "How was school?"))["action"] == "none"
    assert (await svc.process_transcript(ctx["db"], sup, profile, "Your mom is a liar"))["action"] == "warn"
    assert (await svc.process_transcript(ctx["db"], sup, profile, "The judge will..."))["action"] == "pause"
    assert sup.status == "paused"
    await svc.resume(ctx["db"], sup, "acknowledged")
    assert (await svc.process_transcript(ctx["db"], sup, profile, "Don't tell anyone"))["action"] == "end"
    assert sup.status == "ended" and sup.outcome == "ended_for_violation"
    assert ("end", "room-1") in ctx["daily"].calls


@pytest.mark.asyncio
async def test_severe_violation_ends_immediately(ctx, monkeypatch):
    await _active_profile_for_a(ctx)
    sid = (await _join_as_a(ctx)).supervision["session_id"]
    sup, fam, profile = await sup_ep._session_for(ctx["db"], sid, ctx["a"])
    _stub_verdicts(monkeypatch, [svc.Verdict(True, True, True, "threat", "Threat")])
    assert (await svc.process_transcript(ctx["db"], sup, profile, "..."))["action"] == "end"


@pytest.mark.asyncio
async def test_fails_closed_when_checks_or_audio_stop(ctx, monkeypatch):
    await _active_profile_for_a(ctx)
    sid = (await _join_as_a(ctx)).supervision["session_id"]
    sup, fam, profile = await sup_ep._session_for(ctx["db"], sid, ctx["a"])
    _stub_verdicts(monkeypatch, [svc.Verdict(False)] * 3)
    for _ in range(3):
        await svc.process_transcript(ctx["db"], sup, profile, "hi")
    assert sup.status == "paused"

    await svc.resume(ctx["db"], sup, "test")
    sup.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=60)
    await ctx["db"].commit()
    await svc.watchdog(ctx["db"])
    assert sup.status == "paused"
    sup.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=130)
    await ctx["db"].commit()
    await svc.watchdog(ctx["db"])
    assert sup.status == "ended" and sup.outcome == "ended_no_monitoring"


@pytest.mark.asyncio
async def test_only_supervised_parent_sends_audio_and_report_chain_detects_tampering(ctx, monkeypatch):
    from sqlalchemy import select

    await _active_profile_for_a(ctx)
    sid = (await _join_as_a(ctx)).supervision["session_id"]
    with pytest.raises(HTTPException) as exc:
        await sup_ep.relay_audio(sid, audio=None, db=ctx["db"], current_user=ctx["b"])
    assert exc.value.status_code == 403

    sup, fam, profile = await sup_ep._session_for(ctx["db"], sid, ctx["a"])
    _stub_verdicts(monkeypatch, [svc.Verdict(True)] * 2)
    await svc.process_transcript(ctx["db"], sup, profile, "Love you, kiddo")
    await svc.end(ctx["db"], sup, "completed", "done")
    await ctx["db"].commit()

    report = await sup_ep.session_report(sid, db=ctx["db"], current_user=ctx["b"])
    assert report["integrity"]["chain_valid"] and report["assurance"]["mode"] == "client_relay"
    assert report["outcome"] == "completed"

    ev = (await ctx["db"].execute(select(SupervisionEvent).where(SupervisionEvent.kind == "transcript"))).scalar_one()
    ev.text = "edited later"
    await ctx["db"].commit()
    report = await sup_ep.session_report(sid, db=ctx["db"], current_user=ctx["b"])
    assert report["integrity"]["chain_valid"] is False


@pytest.mark.asyncio
async def test_join_outside_allowed_window_is_refused(ctx):
    profile = await _active_profile_for_a(ctx)
    from sqlalchemy import select
    from app.models.supervision import SupervisionProfile

    p = (await ctx["db"].execute(select(SupervisionProfile).where(SupervisionProfile.id == profile.id))).scalar_one()
    p.allowed_windows = [{"weekday": (datetime.utcnow().weekday() + 3) % 7, "start": "10:00", "end": "11:00"}]
    await ctx["db"].commit()
    with pytest.raises(HTTPException) as exc:
        await _join_as_a(ctx)
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_parents_list_sessions_and_report_has_context(ctx):
    profile = await _active_profile_for_a(ctx)
    assert profile.approved_by == ctx["a"].id and profile.created_at is not None
    sid = (await _join_as_a(ctx)).supervision["session_id"]

    for parent in (ctx["a"], ctx["b"]):
        rows = await sup_ep.list_sessions(ctx["fam"].id, child_id=None, limit=50,
                                          db=ctx["db"], current_user=parent)
        assert [r.id for r in rows] == [sid]
        assert rows[0].child_id == ctx["ks"].child_id and rows[0].status == "active"

    assert await sup_ep.list_sessions(ctx["fam"].id, child_id=new_id(), limit=50,
                                      db=ctx["db"], current_user=ctx["b"]) == []

    outsider = make_user("c")
    ctx["db"].add(outsider)
    await ctx["db"].commit()
    with pytest.raises(HTTPException) as exc:
        await sup_ep.list_sessions(ctx["fam"].id, child_id=None, limit=50,
                                   db=ctx["db"], current_user=outsider)
    assert exc.value.status_code == 404

    report = await sup_ep.session_report(sid, db=ctx["db"], current_user=ctx["b"])
    assert report["family_file_id"] == ctx["fam"].id
    assert report["child_id"] == ctx["ks"].child_id
    assert report["supervised_parent_id"] == ctx["a"].id
