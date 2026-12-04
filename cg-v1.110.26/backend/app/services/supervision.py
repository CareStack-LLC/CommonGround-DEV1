"""AI-supervised parent-child visits (fallback / client-relay mode).

Flow for a supervised parent joining a KidComs call:
1. join -> `prepare_join` starts a SupervisedSession, issues a non-owner token
   limited to the profile's max duration, and returns the policy + consent text.
2. The supervised parent's device relays its own microphone audio in short
   chunks; each chunk is transcribed (Whisper) and checked against the profile
   (`evaluate`): ARIA's threat detection plus an LLM check for the topics the
   parent must avoid.
3. Escalation: 1st violation -> private warning; 2nd -> pause (supervised
   parent's audio/video off, calm interstitial for the child) until they
   acknowledge; 3rd or any severe one -> the call ends for everyone.
4. Fail closed: no audio for 45s -> pause; for 120s -> the call ends. Three
   clips in a row that could not be transcribed or checked -> pause. A failed
   transcription is never treated as silence; each one is a gap in the report.
   A "muted" heartbeat must say so, and is checked against Daily when Daily
   reports it; otherwise the report lists it as a self-reported mute.
5. Every transcript line and action is written to a hash chain; the report
   goes to the other parent when the session ends.

Assurance is labelled "client_relay": audio comes from the supervised parent's
own device, so it is weaker evidence than server-side transcription.
"""

from __future__ import annotations

import hashlib
import json
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.family_file import FamilyFile
from app.models.supervision import (
    DEFAULT_PROHIBITED_TOPICS,
    SupervisedSession,
    SupervisionEvent,
    SupervisionProfile,
)

logger = logging.getLogger(__name__)

HEARTBEAT_PAUSE_AFTER = timedelta(seconds=45)
HEARTBEAT_END_AFTER = timedelta(seconds=120)
MAX_ANALYSIS_FAILURES = 3

CONSENT_TEXT = (
    "This is a supervised visit. CommonGround listens to the supervised parent's "
    "microphone, turns it into text, and checks it against the visit rules. The other "
    "parent receives a summary afterwards. If the rules are broken the call can be "
    "paused or ended."
)
CHILD_PAUSE_TEXT = "Let's take a short break. The call will be back in a moment."


# ---------------------------------------------------------------------------
# Hash chain
# ---------------------------------------------------------------------------

def _digest(prev_hash: str, seq: int, at: datetime, kind: str, text: Optional[str], data) -> str:
    body = json.dumps(
        {"seq": seq, "at": at.isoformat(), "kind": kind, "text": text or "", "data": data or {}},
        sort_keys=True, separators=(",", ":"),
    )
    return hashlib.sha256((prev_hash + body).encode()).hexdigest()


async def append_event(
    db: AsyncSession, session: SupervisedSession, kind: str,
    text: Optional[str] = None, data: Optional[dict] = None,
) -> SupervisionEvent:
    seq = (
        await db.execute(
            select(SupervisionEvent.seq)
            .where(SupervisionEvent.session_id == session.id)
            .order_by(SupervisionEvent.seq.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    seq = 0 if seq is None else seq + 1
    at = datetime.utcnow().replace(microsecond=0)
    h = _digest(session.last_hash, seq, at, kind, text, data)
    ev = SupervisionEvent(session_id=session.id, seq=seq, at=at, kind=kind, text=text,
                          data=data, prev_hash=session.last_hash, hash=h)
    session.last_hash = h
    db.add(ev)
    await db.flush()
    return ev


def verify_chain(events: List[SupervisionEvent]) -> bool:
    prev = "0" * 64
    for ev in sorted(events, key=lambda e: e.seq):
        if ev.prev_hash != prev or ev.hash != _digest(prev, ev.seq, ev.at, ev.kind, ev.text, ev.data):
            return False
        prev = ev.hash
    return True


# ---------------------------------------------------------------------------
# Policy
# ---------------------------------------------------------------------------

@dataclass
class Verdict:
    analysis_ok: bool
    violation: bool = False
    severe: bool = False
    category: Optional[str] = None
    reason: Optional[str] = None


async def evaluate(text: str, profile: SupervisionProfile) -> Verdict:
    """ARIA threat detection (always) + LLM check for the profile's topics."""
    from app.services.aria import aria_service

    if not text.strip():
        return Verdict(analysis_ok=True)
    regex = aria_service.analyze_message(text)
    if getattr(regex, "block_send", False):
        cats = [c.value for c in regex.categories]
        return Verdict(True, True, True, cats[0] if cats else "threatening", "Threatening or abusive language")

    topics = profile.prohibited_topics or DEFAULT_PROHIBITED_TOPICS
    prompt = (
        "You supervise a court-ordered video visit between a parent and their child. "
        "Decide whether the PARENT's words below break any of these rules:\n- "
        + "\n- ".join(topics)
        + "\n\nOrdinary affection, school, games, and plans are fine. Respond with JSON: "
        '{"violation": bool, "severe": bool, "rule": string|null, "reason": string|null}. '
        "severe = threats, frightening the child, or trying to locate the child.\n\n"
        f"Parent said: \"{text[:2000]}\""
    )
    try:
        from app.core.ai_clients import call_blocking, get_openai

        resp = await call_blocking(
            get_openai().chat.completions.create, timeout=8,
            model="gpt-4o-mini", temperature=0, max_tokens=200,
            response_format={"type": "json_object"},
            messages=[{"role": "user", "content": prompt}],
        )
        out = json.loads(resp.choices[0].message.content)
        return Verdict(True, bool(out.get("violation")), bool(out.get("severe")),
                       out.get("rule"), out.get("reason"))
    except Exception as exc:
        logger.warning("supervision policy check failed: %s", exc)
        return Verdict(analysis_ok=False)


# ---------------------------------------------------------------------------
# Profiles and joining
# ---------------------------------------------------------------------------

async def active_profile(db: AsyncSession, family_file_id: str, parent_id: str) -> Optional[SupervisionProfile]:
    return (
        await db.execute(
            select(SupervisionProfile).where(
                SupervisionProfile.family_file_id == family_file_id,
                SupervisionProfile.supervised_parent_id == parent_id,
                SupervisionProfile.status == "active",
            )
        )
    ).scalars().first()


def within_allowed_window(profile: SupervisionProfile, tz: str, now: Optional[datetime] = None) -> bool:
    if not profile.allowed_windows:
        return True
    local = (now or datetime.utcnow()).replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(tz))
    hhmm = local.strftime("%H:%M")
    return any(
        w.get("weekday") == local.weekday() and w.get("start", "00:00") <= hhmm < w.get("end", "24:00")
        for w in profile.allowed_windows
    )


async def prepare_join(db: AsyncSession, kid_session, user) -> Optional[Tuple[SupervisedSession, SupervisionProfile]]:
    """Start (or resume) supervision when a supervised parent joins a call.

    Returns None when the caller isn't supervised (or the feature flag is off).
    Raises PermissionError when the visit isn't allowed right now.
    """
    from app.services import feature_flags
    from app.services.schedule_engine import sync as schedule_sync

    if not await feature_flags.is_enabled(db, kid_session.family_file_id, "supervised_visits"):
        return None
    profile = await active_profile(db, kid_session.family_file_id, str(user.id))
    if profile is None:
        return None
    # A supervised parent never joins unsupervised: if the family's plan no
    # longer includes supervised visits, the visit doesn't start (fail closed).
    from app.services.feature_gate import feature_gate

    if not await feature_gate.family_has_feature(db, kid_session.family_file_id, "supervised_visits"):
        raise PermissionError(
            "Supervised visits need the Complete plan. This visit can't start until a parent is on Complete."
        )

    fam = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == kid_session.family_file_id))
    ).scalar_one()
    tz = await schedule_sync.resolve_family_timezone(db, fam)
    if not within_allowed_window(profile, tz):
        raise PermissionError("Supervised visits aren't scheduled for this time.")

    existing = (
        await db.execute(
            select(SupervisedSession).where(
                SupervisedSession.kidcoms_session_id == kid_session.id,
                SupervisedSession.status != "ended",
            )
        )
    ).scalars().first()
    if existing:
        existing.last_heartbeat_at = datetime.utcnow()
        return existing, profile

    sup = SupervisedSession(
        profile_id=profile.id, family_file_id=fam.id, kidcoms_session_id=kid_session.id,
        room_name=kid_session.daily_room_name, supervised_parent_id=str(user.id),
    )
    db.add(sup)
    await db.flush()
    await append_event(db, sup, "consent", CONSENT_TEXT,
                       {"profile_id": profile.id, "topics": profile.prohibited_topics or DEFAULT_PROHIBITED_TOPICS})
    return sup, profile


# ---------------------------------------------------------------------------
# Live escalation
# ---------------------------------------------------------------------------

async def _daily_session_id(sup: SupervisedSession) -> Optional[str]:
    from app.services.daily_video import daily_service

    if not sup.room_name:
        return None
    return (await daily_service.present_session_ids(sup.room_name)).get(sup.supervised_parent_id)


async def _broadcast(sup: SupervisedSession, data: dict, recipient: str = "*") -> None:
    from app.services.daily_video import daily_service

    if sup.room_name:
        await daily_service.send_app_message(sup.room_name, {"type": "supervision", **data}, recipient)


async def pause(db: AsyncSession, sup: SupervisedSession, reason: str) -> None:
    from app.services.daily_video import daily_service

    if sup.status != "active":
        return
    sup.status, sup.paused_at = "paused", datetime.utcnow()
    await append_event(db, sup, "pause", reason)
    sid = await _daily_session_id(sup)
    if sid and sup.room_name:
        await daily_service.set_can_send(sup.room_name, sid, False)
    # Everyone gets the calm text only; the reason goes to the supervised
    # parent alone (here when we can address them, and in their upload reply).
    await _broadcast(sup, {"action": "pause", "child_text": CHILD_PAUSE_TEXT})
    if sid:
        await _broadcast(sup, {"action": "pause", "reason": reason,
                               "for_user_id": sup.supervised_parent_id}, recipient=sid)


async def resume(db: AsyncSession, sup: SupervisedSession, reason: str) -> None:
    from app.services.daily_video import daily_service

    if sup.status != "paused":
        return
    sup.status, sup.paused_at = "active", None
    sup.analysis_failures = 0
    await append_event(db, sup, "resume", reason)
    sid = await _daily_session_id(sup)
    if sid and sup.room_name:
        await daily_service.set_can_send(sup.room_name, sid, True)
    await _broadcast(sup, {"action": "resume"})


async def end(db: AsyncSession, sup: SupervisedSession, outcome: str, reason: str) -> None:
    from app.services.daily_video import daily_service

    if sup.status == "ended":
        return
    sup.status, sup.ended_at, sup.outcome = "ended", datetime.utcnow(), outcome
    await append_event(db, sup, "end", reason, {"outcome": outcome})
    await _broadcast(sup, {"action": "end"})
    if sup.room_name and outcome != "completed":
        await daily_service.end_session(sup.room_name)
    await _notify_report(db, sup)


async def process_transcript(
    db: AsyncSession, sup: SupervisedSession, profile: SupervisionProfile, text: str
) -> Dict[str, object]:
    """Check one transcribed chunk and escalate. Returns the action taken."""
    now = datetime.utcnow()
    sup.last_heartbeat_at = now
    if sup.status == "ended":
        return {"action": "ended"}
    if now - sup.started_at > timedelta(minutes=profile.max_duration_minutes or 60):
        await end(db, sup, "ended_time_limit", "The visit reached its time limit.")
        return {"action": "end", "reason": "time_limit"}

    if text.strip():
        await append_event(db, sup, "transcript", text)
    verdict = await evaluate(text, profile)

    if not verdict.analysis_ok:
        return await record_unchecked(db, sup, "analysis_failed")
    sup.analysis_failures = 0
    if sup.status == "paused" and sup.strikes < 2:
        # Paused for a monitoring gap, and this clip was really checked: resume.
        await resume(db, sup, "Monitoring restored")
    if not verdict.violation:
        return {"action": "none"}

    sup.strikes = 3 if verdict.severe else sup.strikes + 1
    detail = {"rule": verdict.category, "reason": verdict.reason, "strike": sup.strikes}
    await append_event(db, sup, "flag", text, detail)
    if sup.strikes >= 3:
        await end(db, sup, "ended_for_violation", verdict.reason or "Visit rules were broken.")
        return {"action": "end", **detail}
    if sup.strikes == 2:
        await pause(db, sup, verdict.reason or "Visit rules were broken again.")
        return {"action": "pause", **detail}
    await append_event(db, sup, "warning", verdict.reason)
    # Private to the supervised parent: sent to their Daily session when known,
    # and tagged so the child's app never displays it.
    sid = await _daily_session_id(sup)
    if sid:
        await _broadcast(
            sup,
            {"action": "warn", "reason": verdict.reason, "rule": verdict.category,
             "for_user_id": sup.supervised_parent_id},
            recipient=sid,
        )
    # If the parent can't be addressed privately nothing is broadcast: their
    # device still gets the warning in the reply to its upload.
    return {"action": "warn", **detail}


async def record_unchecked(db: AsyncSession, sup: SupervisedSession, why: str) -> Dict[str, object]:
    """A clip arrived but was NOT checked (transcription or analysis failed).

    This is a gap, not silence: it is written to the report, and after
    MAX_ANALYSIS_FAILURES in a row (about 30s of 8s clips) the visit pauses.
    """
    sup.last_heartbeat_at = datetime.utcnow()
    if sup.status == "ended":
        return {"action": "ended"}
    sup.analysis_failures = (sup.analysis_failures or 0) + 1
    await append_event(db, sup, "gap", _GAP_TEXT.get(why, "A clip could not be checked."),
                       {"reason": why, "consecutive": sup.analysis_failures})
    if sup.analysis_failures >= MAX_ANALYSIS_FAILURES and sup.status == "active":
        await pause(db, sup, "Supervision checks are temporarily unavailable.")
        return {"action": "pause", "reason": "Supervision checks are temporarily unavailable.",
                "code": "monitoring_unavailable"}
    return {"action": "none", "unchecked": True}


_GAP_TEXT = {
    "transcription_failed": "A clip could not be transcribed, so it was not checked.",
    "analysis_failed": "A clip could not be checked against the visit rules.",
    "mic_state_missing": "A heartbeat arrived without the microphone state.",
    "mute_mismatch": "The device reported mute while its microphone was live.",
}


async def record_muted_heartbeat(
    db: AsyncSession, sup: SupervisedSession, profile: SupervisionProfile, mic_state: Optional[str]
) -> Dict[str, object]:
    """A heartbeat with no audio. Only counts as "alive and quiet" when the
    device says its microphone is muted, and Daily doesn't say otherwise.
    """
    from app.services.daily_video import daily_service

    if sup.status == "ended":
        return {"action": "ended"}
    if mic_state != "muted":
        # An empty upload that doesn't claim mute proves nothing.
        return await record_unchecked(db, sup, "mic_state_missing")

    audio_on: Optional[bool] = None
    try:
        if sup.room_name:
            audio_on = await daily_service.participant_audio_on(sup.room_name, sup.supervised_parent_id)
    except Exception as exc:  # noqa: BLE001
        logger.warning("supervision: could not verify mute: %s", exc)
    if audio_on is True:
        return await record_unchecked(db, sup, "mute_mismatch")

    kind = "muted" if audio_on is False else "self_reported_mute"
    last_kind = (
        await db.execute(
            select(SupervisionEvent.kind)
            .where(SupervisionEvent.session_id == sup.id, SupervisionEvent.kind != "resume")
            .order_by(SupervisionEvent.seq.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if last_kind != kind:  # one line per muted stretch, not one per heartbeat
        await append_event(
            db, sup, kind,
            "Microphone muted (confirmed by the call service)." if audio_on is False
            else "The device reported its microphone was muted. This could not be verified.",
        )
    if sup.analysis_failures:
        # Clips are failing right now. A heartbeat shows the relay is alive, not
        # that speech can be checked, so it doesn't clear the count or a pause.
        sup.last_heartbeat_at = datetime.utcnow()
        return {"action": "none", "unchecked": True}
    # Nothing was said into the call, so there is nothing to check.
    return await process_transcript(db, sup, profile, "")


async def watchdog(db: AsyncSession, now: Optional[datetime] = None) -> int:
    """Fail closed when the supervised parent's audio relay stops."""
    now = now or datetime.utcnow()
    changed = 0
    rows = (
        await db.execute(select(SupervisedSession).where(SupervisedSession.status.in_(["active", "paused"])))
    ).scalars().all()
    for sup in rows:
        silent = now - sup.last_heartbeat_at
        if silent > HEARTBEAT_END_AFTER:
            await end(db, sup, "ended_no_monitoring", "Supervision audio stopped, so the visit ended.")
            changed += 1
        elif silent > HEARTBEAT_PAUSE_AFTER and sup.status == "active":
            await append_event(db, sup, "gap", f"No audio for {int(silent.total_seconds())}s")
            await pause(db, sup, "Supervision audio stopped.")
            changed += 1
    await db.commit()
    return changed


# ---------------------------------------------------------------------------
# Report
# ---------------------------------------------------------------------------

async def build_report(db: AsyncSession, sup: SupervisedSession) -> dict:
    events = (
        await db.execute(
            select(SupervisionEvent).where(SupervisionEvent.session_id == sup.id).order_by(SupervisionEvent.seq)
        )
    ).scalars().all()
    flags = [e for e in events if e.kind == "flag"]
    gaps = [e for e in events if e.kind == "gap"]
    self_muted = [e for e in events if e.kind == "self_reported_mute"]
    duration = ((sup.ended_at or datetime.utcnow()) - sup.started_at).total_seconds()
    return {
        "session_id": sup.id,
        "status": sup.status,
        "outcome": sup.outcome,
        "started_at": sup.started_at.isoformat(),
        "ended_at": sup.ended_at.isoformat() if sup.ended_at else None,
        "duration_minutes": round(duration / 60, 1),
        "strikes": sup.strikes,
        "flags": [{"at": e.at.isoformat(), "text": e.text, **(e.data or {})} for e in flags],
        "timeline": [{"seq": e.seq, "at": e.at.isoformat(), "kind": e.kind, "text": e.text} for e in events],
        # What was NOT checked: failed transcriptions/checks, missing audio,
        # and muted stretches the call service could not confirm.
        "monitoring_gaps": [{"at": e.at.isoformat(), "note": e.text, **(e.data or {})} for e in gaps],
        "self_reported_mute": [{"at": e.at.isoformat(), "note": e.text} for e in self_muted],
        "fully_checked": not gaps and not self_muted,
        "integrity": {"chain_valid": verify_chain(events), "final_hash": sup.last_hash,
                      "events": len(events)},
        "assurance": {
            "mode": sup.assurance,
            "note": "Audio was relayed from the supervised parent's own device. It shows what "
                    "was received, but a device could withhold audio; gaps are listed in the timeline.",
        },
    }


async def _notify_report(db: AsyncSession, sup: SupervisedSession) -> None:
    if sup.report_sent:
        return
    try:
        from app.services.notification_service import NotificationService

        fam = (await db.execute(select(FamilyFile).where(FamilyFile.id == sup.family_file_id))).scalar_one()
        other = fam.parent_b_id if sup.supervised_parent_id == fam.parent_a_id else fam.parent_a_id
        if other:
            outcome = {
                "completed": "ended normally",
                "ended_for_violation": "was ended because the visit rules were broken",
                "ended_no_monitoring": "was ended because supervision audio stopped",
                "ended_time_limit": "reached its time limit",
            }.get(sup.outcome or "", "ended")
            await NotificationService().create(
                db, user_id=other, notification_type="kidcoms_call",
                title="Supervised visit report",
                body=f"The supervised visit {outcome}. The report is ready.",
                action_url=f"/supervision/{sup.id}", family_file_id=fam.id,
            )
        sup.report_sent = True
    except Exception as exc:
        logger.warning("supervision report notification failed: %s", exc)
