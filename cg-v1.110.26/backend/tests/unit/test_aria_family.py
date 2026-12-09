"""ARIA family features: child wellbeing signal, trusted-adult alerts, parent
"End call now", per-family settings (stricter wins) and the weekly digest.

Daily, Whisper and the policy LLM are mocked (shared fixture from
test_call_monitor). Notifications are real rows; email and push are off.
"""

import typing
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import delete, select

from tests.unit.test_call_monitor import (  # noqa: F401 - pytest fixture
    ROOM,
    _contact_joins,
    _parent_joins,
    _verdicts,
    bad,
    ctx,
)

from app.api.v1.endpoints import aria_family as ep
from app.models.call_monitor import CallMonitorEvent
from app.models.circle_message import ChatSafetyEvent, CircleMessage
from app.models.family_aria_settings import FamilyAriaSettings
from app.models.notification import Notification
from app.models.parental_consent import ParentalConsent
from app.models.user import User
from app.services import aria_digest
from app.services import aria_family_settings as fs
from app.services import call_monitor as cm
from app.services import child_chat_guard as guard
from app.services.notification_service import NotificationService


@pytest.fixture(autouse=True)
def _no_email(monkeypatch):
    monkeypatch.setattr(NotificationService, "_dispatch_email", lambda self, db, nid: None)
    fs._CACHE.clear()


async def _notes(db, kind=None):
    rows = (await db.execute(select(Notification).order_by(Notification.created_at))).scalars().all()
    return [n for n in rows if kind is None or (n.metadata_json or {}).get("kind") == kind
            or (n.metadata_json or {}).get("signal") == kind]


async def _set(db, fam, user, **changes):
    return await fs.update(db, fam, user.id, changes)


# --- settings: stricter wins -------------------------------------------------

def test_merge_stricter_wins():
    a = FamilyAriaSettings(strictness="strict", watch_court_talk=False, watch_disparaging=True,
                           watch_adult_topics=False, child_wellbeing_signal=False)
    b = FamilyAriaSettings(strictness="standard", watch_court_talk=True, watch_disparaging=False,
                           watch_adult_topics=False, child_wellbeing_signal=True)
    eff = fs.merge([a, b])
    assert eff.strictness == "strict"
    assert eff.watch_court_talk and eff.watch_disparaging and not eff.watch_adult_topics
    assert eff.child_wellbeing_signal is True  # off only if both turn it off
    # A parent with no row counts as the defaults (everything on, standard).
    assert fs.merge([a, None]) == fs.Effective(strictness="strict")
    assert fs.merge([]) == fs.DEFAULT_EFFECTIVE


@pytest.mark.asyncio
async def test_settings_change_tells_the_other_parent_and_both_see_both(ctx):
    out = await ep.update_settings(ctx.fam.id, ep.SettingsUpdate(strictness="strict"),
                                   db=ctx.db, current_user=ctx.a)
    assert out["mine"]["strictness"] == "strict" and out["effective"]["strictness"] == "strict"
    notes = await _notes(ctx.db, "aria_settings_changed")
    assert [n.user_id for n in notes] == [ctx.b.id]
    assert "stricter one applies" in notes[0].body

    view_b = await ep.get_settings(ctx.fam.id, db=ctx.db, current_user=ctx.b)
    assert view_b["other_parent"]["strictness"] == "strict" and view_b["mine"]["strictness"] == "standard"
    assert view_b["effective"]["strictness"] == "strict"
    assert "weekly_digest" not in view_b["other_parent"]  # personal settings stay personal

    # A personal change (digest) is not announced.
    await ep.update_settings(ctx.fam.id, ep.SettingsUpdate(weekly_digest=False), db=ctx.db, current_user=ctx.b)
    assert len(await _notes(ctx.db, "aria_settings_changed")) == 1

    stranger = User(id="u-x", supabase_id="s-x", email="x@t.com", first_name="X", last_name="Y")
    with pytest.raises(HTTPException) as exc:
        await ep.get_settings(ctx.fam.id, db=ctx.db, current_user=stranger)
    assert exc.value.status_code == 404
    with pytest.raises(ValidationError):
        ep.SettingsUpdate(strictness="lenient")


# --- settings wired into the call monitor and the chat guard ----------------

@pytest.mark.asyncio
async def test_topics_off_by_both_parents_are_not_checked_on_parent_child_calls(ctx, monkeypatch):
    mon = await _parent_joins(ctx)
    await _set(ctx.db, ctx.fam, ctx.a, watch_court_talk=False)
    policy, _ = await cm.effective_policy(ctx.db, mon)
    assert "court_pressure" in policy.rules  # the other parent still watches it

    await _set(ctx.db, ctx.fam, ctx.b, watch_court_talk=False)
    policy, _ = await cm.effective_policy(ctx.db, mon)
    assert "court_pressure" not in policy.rules
    assert "threat_or_abuse" in policy.rules and "adult_topics" in policy.rules

    seen = []

    async def fake_eval(text, policy):
        seen.append(set(policy.rules))
        return cm.Verdict(True)

    monkeypatch.setattr(cm, "evaluate", fake_eval)
    await cm.process_text(ctx.db, mon, "hello")
    assert "court_pressure" not in seen[0]


@pytest.mark.asyncio
async def test_strict_family_mutes_a_circle_contact_on_the_first_flag(ctx, monkeypatch):
    await _set(ctx.db, ctx.fam, ctx.b, strictness="strict")
    mon = await _contact_joins(ctx)
    _verdicts(monkeypatch, [bad("secrecy")])
    out = await cm.process_text(ctx.db, mon, "x")
    assert out["action"] == "pause" and mon.status == "paused"


@pytest.mark.asyncio
async def test_strict_parent_child_tells_the_other_parent_on_the_first_flag(ctx, monkeypatch):
    await _set(ctx.db, ctx.fam, ctx.a, strictness="strict")
    mon = await _parent_joins(ctx)
    _verdicts(monkeypatch, [bad("disparaging_other_parent")])
    await cm.process_text(ctx.db, mon, "x")
    assert [n["user_id"] for n in ctx.notes] == [ctx.b.id]


@pytest.mark.asyncio
async def test_chat_guard_strict_refuses_flagged_adult_messages(monkeypatch):
    from app.services.aria_child_chat import ChatAnalysisResult, SafetyCategory, SeverityLevel

    async def analysed(**kw):
        return ChatAnalysisResult(is_safe=False, should_flag=True, severity=SeverityLevel.MODERATE,
                                  category=SafetyCategory.HOSTILITY, all_categories=["hostility"])

    monkeypatch.setattr(guard.aria_child_chat_monitor, "analyze_message_hybrid", analysed)
    common = dict(content="x", analyser_sender_type="circle_contact", sender_name="Jo",
                  subject="s", family_file_id="fam-1")
    v = await guard.review_text(sender_role=guard.ROLE_CONTACT, strictness="standard", **common)
    assert v.action == guard.ACTION_REWRITE
    v = await guard.review_text(sender_role=guard.ROLE_CONTACT, strictness="strict", **common)
    assert v.action == guard.ACTION_BLOCK
    # A child is never blocked by strictness.
    v = await guard.review_text(sender_role=guard.ROLE_CHILD, strictness="strict", **common)
    assert v.action == guard.ACTION_REWRITE
    # Without an explicit value the family's cached setting applies.
    fs._remember("fam-1", fs.Effective(strictness="strict"))
    v = await guard.review_text(sender_role=guard.ROLE_CONTACT, **common)
    assert v.action == guard.ACTION_BLOCK


# --- child wellbeing signal --------------------------------------------------

def test_child_flag_accepts_only_a_category_and_a_time():
    assert ep.ChildFlagIn.model_validate({"category": "help", "at": "2026-12-04T10:00:00Z"}).category == "help"
    for extra in ({"text": "help me"}, {"transcript": "x"}, {"words": ["help"]}, {"audio": "AAAA"}):
        with pytest.raises(ValidationError):
            ep.ChildFlagIn.model_validate({"category": "help", **extra})
    with pytest.raises(ValidationError):
        ep.ChildFlagIn.model_validate({"category": "he said he hurt me"})
    # The route takes exactly this model as its body.
    assert typing.get_type_hints(ep.child_flag)["body"] is ep.ChildFlagIn


@pytest.mark.asyncio
async def test_child_flag_needs_consent(ctx):
    await ctx.db.execute(delete(ParentalConsent))
    await ctx.db.commit()
    with pytest.raises(HTTPException) as exc:
        await ep.child_flag(ctx.ks.id, ep.ChildFlagIn(category="help"), db=ctx.db, child_user=ctx.child_user)
    assert exc.value.status_code == 403
    with pytest.raises(HTTPException):
        await ep.child_flag_config(ctx.ks.id, db=ctx.db, child_user=ctx.child_user)


@pytest.mark.asyncio
async def test_child_flag_on_a_parent_call_notifies_both_parents_calmly_and_rate_limits(ctx):
    mon = await _parent_joins(ctx)
    out = await ep.child_flag(ctx.ks.id, ep.ChildFlagIn(category="help"), db=ctx.db, child_user=ctx.child_user)
    assert out == {"recorded": True, "parents_notified": 2}

    notes = await _notes(ctx.db, "child_wellbeing_signal")
    assert {n.user_id for n in notes} == {ctx.a.id, ctx.b.id}
    assert "It may be nothing" in notes[0].body and "End call" not in notes[0].body
    ev = (await ctx.db.execute(select(CallMonitorEvent).where(
        CallMonitorEvent.session_id == mon.id, CallMonitorEvent.kind == "child_wellbeing_signal"))).scalars().all()
    assert len(ev) == 1 and ev[0].text is None and ev[0].data == {"category": "help"}

    # Same category within 5 minutes: refused, nobody told twice.
    with pytest.raises(HTTPException) as exc:
        await ep.child_flag(ctx.ks.id, ep.ChildFlagIn(category="help"), db=ctx.db, child_user=ctx.child_user)
    assert exc.value.status_code == 429
    assert len(await _notes(ctx.db, "child_wellbeing_signal")) == 2
    # Another category is its own signal.
    out = await ep.child_flag(ctx.ks.id, ep.ChildFlagIn(category="hurt"), db=ctx.db, child_user=ctx.child_user)
    assert out["recorded"] is True
    # After 5 minutes the same category may be sent again.
    for n in await _notes(ctx.db, "child_wellbeing_signal"):
        n.created_at = datetime.utcnow() - timedelta(minutes=6)
    await ctx.db.commit()
    assert (await ep.child_flag(ctx.ks.id, ep.ChildFlagIn(category="help"), db=ctx.db,
                                child_user=ctx.child_user))["recorded"] is True


@pytest.mark.asyncio
async def test_child_flag_respects_the_family_setting(ctx):
    await _parent_joins(ctx)
    await _set(ctx.db, ctx.fam, ctx.a, child_wellbeing_signal=False)
    cfg = await ep.child_flag_config(ctx.ks.id, db=ctx.db, child_user=ctx.child_user)
    assert cfg["enabled"] is True  # one parent alone can't turn it off
    await _set(ctx.db, ctx.fam, ctx.b, child_wellbeing_signal=False)
    cfg = await ep.child_flag_config(ctx.ks.id, db=ctx.db, child_user=ctx.child_user)
    assert cfg["enabled"] is False
    out = await ep.child_flag(ctx.ks.id, ep.ChildFlagIn(category="help"), db=ctx.db, child_user=ctx.child_user)
    assert out == {"recorded": False, "reason": "off"}
    assert await _notes(ctx.db, "child_wellbeing_signal") == []


@pytest.mark.asyncio
async def test_child_flag_for_another_childs_call_is_not_found(ctx):
    other = SimpleNamespace(child_id="someone-else", id="cu-2")
    with pytest.raises(HTTPException) as exc:
        await ep._call_for_child(ctx.db, ctx.ks.id, other)
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_child_flag_on_a_circle_call_alerts_parents_with_end_call(ctx):
    await _contact_joins(ctx)
    out = await ep.child_flag(ctx.call.id, ep.ChildFlagIn(category="secrecy"), db=ctx.db,
                              child_user=ctx.child_user)
    assert out["recorded"] is True and out["parents_notified"] == 2
    notes = await _notes(ctx.db, "call_alert")
    assert {n.user_id for n in notes} == {ctx.a.id, ctx.b.id}
    assert notes[0].title == "Something on Maya's call with Grandma Jo needs your attention"
    assert notes[0].metadata_json["end_call_available"] is True
    alerts = await ep.active_alerts(db=ctx.db, current_user=ctx.a)
    assert [a["call_session_id"] for a in alerts["alerts"]] == [ctx.call.id]


# --- trusted-adult alerts ----------------------------------------------------

@pytest.mark.asyncio
async def test_severe_circle_flag_alerts_both_parents_without_words(ctx, monkeypatch):
    mon = await _contact_joins(ctx)
    _verdicts(monkeypatch, [bad("personal_info", severe=True)])
    await cm.process_text(ctx.db, mon, "What's your address? I'll come when mum is out")
    notes = await _notes(ctx.db, "call_alert")
    assert {n.user_id for n in notes} == {ctx.a.id, ctx.b.id}
    assert all("address" not in n.body and "mum" not in n.body for n in notes)
    assert notes[0].metadata_json["reason"] == "severe_flag"
    assert notes[0].metadata_json["end_call_available"] is False  # the monitor already ended it


@pytest.mark.asyncio
async def test_paused_circle_call_alerts_parents_once_with_end_call(ctx, monkeypatch):
    mon = await _contact_joins(ctx)
    _verdicts(monkeypatch, [bad("secrecy"), bad("secrecy")])
    await cm.process_text(ctx.db, mon, "x")
    assert await _notes(ctx.db, "call_alert") == []  # a first reminder alerts nobody
    await cm.process_text(ctx.db, mon, "y")
    notes = await _notes(ctx.db, "call_alert")
    assert {n.user_id for n in notes} == {ctx.a.id, ctx.b.id}
    assert notes[0].metadata_json["end_call_available"] is True
    # Dedupe: the same call does not alert again within 5 minutes.
    await cm.alert_parents(ctx.db, mon, "paused_flag")
    assert len(await _notes(ctx.db, "call_alert")) == 2


# --- End call now --------------------------------------------------------------

@pytest.mark.asyncio
async def test_end_call_is_parent_only_and_ends_the_daily_room(ctx):
    mon = await _contact_joins(ctx)
    stranger = User(id="u-y", supabase_id="s-y", email="y@t.com", first_name="Y", last_name="Z")
    with pytest.raises(HTTPException) as exc:
        await ep.end_call_now(ctx.call.id, db=ctx.db, current_user=stranger)
    assert exc.value.status_code == 404
    assert ctx.daily.kinds("end") == []

    out = await ep.end_call_now(ctx.call.id, db=ctx.db, current_user=ctx.b)
    assert out == {"ended": True, "already_over": False}
    assert ("end", ROOM) in ctx.daily.calls
    assert mon.status == "ended" and mon.outcome == "ended_by_parent"
    await ctx.db.refresh(ctx.call)
    assert ctx.call.status == "terminated"
    # Pressing it again is harmless.
    assert (await ep.end_call_now(ctx.call.id, db=ctx.db, current_user=ctx.a))["already_over"] is True


@pytest.mark.asyncio
async def test_a_parent_cannot_end_the_other_parents_call_with_the_child(ctx):
    await _parent_joins(ctx)
    with pytest.raises(HTTPException) as exc:
        await ep.end_call_now(ctx.ks.id, db=ctx.db, current_user=ctx.b)
    assert exc.value.status_code == 403
    assert ctx.daily.kinds("end") == []


# --- weekly digest -------------------------------------------------------------

@pytest.mark.asyncio
async def test_digest_has_counts_and_categories_but_no_words(ctx, monkeypatch):
    mon = await _parent_joins(ctx)
    _verdicts(monkeypatch, [bad("court_pressure")])
    await cm.process_text(ctx.db, mon, "Tell the judge you want to live with me")
    ctx.db.add(CircleMessage(family_file_id=ctx.fam.id, child_id=ctx.child.id, sender_id=ctx.child.id,
                             sender_type="child", sender_name="Maya", recipient_id=ctx.contact.id,
                             recipient_type="circle_contact", content="our pineapple secret"))
    ctx.db.add(ChatSafetyEvent(family_file_id=ctx.fam.id, child_id=ctx.child.id, channel="circle",
                               sender_type="circle_contact", sender_id=ctx.contact.id, sender_name="Jo",
                               category="grooming", severity="severe", action_taken="blocked",
                               original_content="don't tell your mom pineapple"))
    await ctx.db.commit()
    await ep.child_flag(ctx.ks.id, ep.ChildFlagIn(category="help"), db=ctx.db, child_user=ctx.child_user)

    d = await aria_digest.build_digest(ctx.db, ctx.fam, ctx.a.id)
    assert d["messages"] == 1
    assert d["flags_by_category"] == {
        "Calls: pressing the child about court or adult matters": 1,
        "Messages: possible grooming, such as asking for secrecy": 1,
    }
    assert d["child_wellbeing_signals"] == {"asking for help or to be picked up": 1}
    title, body = aria_digest.digest_text(d, ctx.fam.title)
    for words in ("judge", "pineapple", "your mom", "live with me", ctx.a.id, ctx.b.id):
        assert words not in body and words not in str(d)


@pytest.mark.asyncio
async def test_digest_is_sent_sunday_6pm_family_time_once_per_parent(ctx):
    ctx.fam.timezone = "America/New_York"
    ctx.db.add(CircleMessage(family_file_id=ctx.fam.id, child_id=ctx.child.id, sender_id=ctx.child.id,
                             sender_type="child", sender_name="Maya", recipient_id=ctx.contact.id,
                             recipient_type="circle_contact", content="hi",
                             # Inside the digest week, whatever day the test runs.
                             sent_at=datetime(2026, 12, 5, 15, 0)))
    await ctx.db.commit()
    await _set(ctx.db, ctx.fam, ctx.b, weekly_digest=False)

    sunday_5pm = datetime(2026, 12, 6, 22, 0)  # 17:00 New York
    sunday_6pm = datetime(2026, 12, 6, 23, 5)  # 18:05 New York
    assert await aria_digest.send_due_digests(ctx.db, sunday_5pm) == 0
    assert await aria_digest.send_due_digests(ctx.db, sunday_6pm) == 1
    assert await aria_digest.send_due_digests(ctx.db, sunday_6pm + timedelta(hours=1)) == 0
    notes = await _notes(ctx.db, "weekly_digest")
    assert [n.user_id for n in notes] == [ctx.a.id]  # parent b turned theirs off
    assert notes[0].title == "Your weekly ARIA summary"


@pytest.mark.asyncio
async def test_digest_job_is_registered(monkeypatch):
    from app.services import scheduler

    started = []
    monkeypatch.setattr(scheduler.AsyncIOScheduler, "start", lambda self: started.append(True))
    monkeypatch.setattr(scheduler, "_scheduler", None)
    # Don't depend on the host-wide lock file (a local dev server holds it).
    monkeypatch.setattr(scheduler, "_acquire_host_leadership", lambda: True)
    sched = scheduler.start_scheduler(None)
    job = sched.get_job("aria_weekly_digest")
    assert job is not None and job.func is scheduler._run_aria_weekly_digest
    assert "minute='5'" in str(job.trigger)
    monkeypatch.setattr(scheduler, "_scheduler", None)
