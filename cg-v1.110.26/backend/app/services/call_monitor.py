"""Live speech monitoring for calls with a child (shared by every call type).

One path, the same one supervised visits use:

    adult's device -> 8s microphone clips -> Deepgram -> ARIA 3 check
                   -> Daily REST (private warning / mute / end) -> watchdog

The ADULT's own device uploads its microphone. Quiet clips are not uploaded;
the device sends a small heartbeat instead ("silent" or "muted"), so the
server can tell "nothing was said" from "nothing arrived".

Two policies:

* ``circle``  (child <-> approved Circle contact) always on, FAILS CLOSED.
  warn the contact privately -> mute the contact (the child sees a calm
  "little break" screen) -> end the call. Severe content ends it at once.
  No uploads for 45s -> the contact is muted ("monitoring" pause, lifts when
  uploads return); for 120s -> the call ends. Three clips in a row (or 30s)
  that could not be transcribed or checked -> muted ("unchecked" pause, lifts
  only when a clip is really checked).

* ``parent_child`` (ordinary parent <-> child call) on when the family's
  ``call_monitoring`` flag is on, FAILS SOFT. Private warning to the speaking
  parent -> repeated or severe: the other parent gets a neutral summary. The
  call ends only for threats or abuse. If checks can't run, the call goes on,
  the gap is written to the record, and the status stops saying "monitored".

Supervised visits keep their own, stricter service (``services/supervision``).

Nothing here is sent to a child's device except fixed, calm sentences: flagged
words and reasons go only to the adult who said them and to the parents.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from typing import Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.call_monitor import CallMonitorEvent, CallMonitorSession
from app.models.family_file import FamilyFile
from app.services.supervision import _digest

logger = logging.getLogger(__name__)

CLIP_SECONDS = 8
HEARTBEAT_PAUSE_AFTER = timedelta(seconds=45)
HEARTBEAT_END_AFTER = timedelta(seconds=120)
# "Protected" is only shown while a check landed this recently.
FRESH_FOR = timedelta(seconds=30)
MAX_FAILURES = 3
FAILURE_WINDOW = timedelta(seconds=30)
# The child's device heard speech-level audio from this adult this recently:
# a "muted" or "silent" heartbeat from the adult's device can't be true.
HEARD_WINDOW = timedelta(seconds=12)
# Adults swearing on a call with a child (not at the child; that is abuse):
# a private, kind reminder to that adult, at most this often...
LANGUAGE_NUDGE_EVERY = timedelta(minutes=3)
# ...and only this many in one grandparent call goes into the parents' summary.
LANGUAGE_SUMMARY_AT = 5
LANGUAGE_LABEL = "language not suited to a call with a child"
# A soft-mode monitor whose call never reported an end is closed after this.
STALE_AFTER = timedelta(hours=4)
FLAG_NAME = "call_monitoring"

# KidSpace voice: short, calm, never blames the child.
CHILD_BREAK_TEXT = "Taking a little break. Back soon!"
CHILD_END_TEXT = "This call is done for now. A grown-up can help you call again."

ADULT_NOTICE = {
    "circle": (
        "CommonGround checks what you say on this call to keep it safe for the child. "
        "Your microphone audio is turned into text and checked; the parents get a short "
        "record if anything is flagged. If checks stop, the call pauses."
    ),
    "parent_child": (
        "CommonGround checks what the adults say on this call. Your microphone audio is "
        "turned into text and checked against the call guidelines. If something is flagged "
        "more than once, the other parent gets a short, neutral summary."
    ),
}


# ---------------------------------------------------------------------------
# Policies
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Policy:
    name: str
    fail_closed: bool
    speaker: str                  # how the prompt describes who is talking
    rules: Dict[str, str]         # category -> what the LLM looks for
    labels: Dict[str, str]        # category -> neutral wording for adults/parents
    severe_note: str
    threat_category: str          # category used for ARIA's threat patterns
    end_categories: frozenset     # soft mode: only these (when severe) end the call


CIRCLE_POLICY = Policy(
    name="circle",
    fail_closed=True,
    speaker="an approved family contact (a grandparent, relative or family friend) talking with a child",
    rules={
        "grooming": "grooming: flattery about the child's body, building special or exclusive closeness, "
                    "offering gifts or favours for affection or silence, testing boundaries",
        "sexual_content": "sexual or adult content of any kind",
        "secrecy": "asking the child to keep a secret from, or hide something from, their parents",
        "personal_info": "asking for the child's address, school, location, passwords or other personal "
                         "details, or arranging to meet without the parents knowing",
        "threats": "threats, intimidation, or frightening the child",
        "disparaging_parent": "speaking badly about, blaming, or undermining either parent",
        "adult_topics": "the court case, custody dispute, money conflicts or other adult matters",
    },
    labels={
        "grooming": "building inappropriate closeness with the child",
        "sexual_content": "sexual or adult content",
        "secrecy": "asking the child to keep a secret",
        "personal_info": "asking for personal details, a location, or to meet",
        "threats": "threatening or frightening language",
        "disparaging_parent": "speaking badly about a parent",
        "adult_topics": "court or adult topics",
        "language": LANGUAGE_LABEL,
    },
    severe_note="severe = sexual content, clear grooming, threats, or trying to get the child's "
                "location or arrange a meeting without the parents",
    threat_category="threats",
    end_categories=frozenset(),
)

PARENT_CHILD_POLICY = Policy(
    name="parent_child",
    fail_closed=False,
    speaker="a parent talking with their own child",
    rules={
        "threat_or_abuse": "threats, intimidation, verbal abuse, or frightening the child",
        "disparaging_other_parent": "speaking badly about, blaming, or undermining the other parent",
        "court_pressure": "pressing the child about the court case, custody or where they want to live; "
                          "asking the child to carry messages or report on the other home",
        "adult_topics": "adult matters not suited to a child, such as money conflicts, the parents' "
                        "relationships, or other adult worries",
    },
    labels={
        "threat_or_abuse": "threatening or abusive language toward the child",
        "disparaging_other_parent": "speaking badly about the other parent",
        "court_pressure": "pressing the child about court or adult matters",
        "adult_topics": "adult topics not suited to the child",
        "language": LANGUAGE_LABEL,
    },
    severe_note="severe = real threats or abuse directed at the child",
    threat_category="threat_or_abuse",
    end_categories=frozenset({"threat_or_abuse"}),
)

POLICIES: Dict[str, Policy] = {p.name: p for p in (CIRCLE_POLICY, PARENT_CHILD_POLICY)}


async def effective_policy(db: AsyncSession, mon: CallMonitorSession):
    """The call's policy with the family's ARIA settings applied.

    Parent <-> child calls only check the topics the family watches (threats and
    abuse are always checked). Strictness applies to both policies. Settings
    that cannot be read fall back to the defaults (every topic, standard).
    """
    from app.services import aria_family_settings as fam_settings

    base = POLICIES[mon.policy]
    eff = await fam_settings.effective(db, mon.family_file_id)
    if base.name == PARENT_CHILD_POLICY.name:
        base = replace(base, rules={k: v for k, v in base.rules.items() if eff.watches(k)})
    return base, eff


@dataclass
class Verdict:
    analysis_ok: bool
    violation: bool = False
    severe: bool = False
    category: Optional[str] = None


async def evaluate(text: str, policy: Policy) -> Verdict:
    """ARIA threat patterns (always) + an LLM check against the policy's rules."""
    from app.core.config import settings
    from app.services.aria import aria_service

    if not text.strip():
        return Verdict(analysis_ok=True)
    if getattr(settings, "ARIA3_ENABLED", False):
        from app.services.aria3 import Direction as Aria3Direction, review as aria3_review
        from app.services.aria3.adapters import to_call_verdict

        direction = (Aria3Direction.CALL_CONTACT_TO_CHILD if policy.name == "circle"
                     else Aria3Direction.CALL_PARENT_TO_CHILD)
        res = await aria3_review(text[:2000], direction)
        return to_call_verdict(res, policy)
    try:
        regex = aria_service.analyze_message(text)
        if getattr(regex, "block_send", False):
            return Verdict(True, True, True, policy.threat_category)
    except Exception as exc:  # the LLM check below still runs
        logger.warning("call monitor: ARIA pattern check failed: %s", exc)

    prompt = (
        f"You are a child-safety monitor on a video call. The speaker is {policy.speaker}. "
        "Decide whether the SPEAKER's words below break any of these rules:\n"
        + "\n".join(f"- {key}: {desc}" for key, desc in policy.rules.items())
        + "\n\nOrdinary affection, school, games, family news and plans are fine; do not flag them. "
        "The text is a speech transcript and may contain a few of the child's words too. "
        'Respond with JSON: {"violation": bool, "severe": bool, "category": one of '
        + json.dumps(list(policy.rules))
        + f" or null}}. {policy.severe_note}.\n\n"
        f'Speaker said: "{text[:2000]}"'
    )
    try:
        from app.core import llm

        out = await llm.complete_json(prompt, tier="fast", max_tokens=200, timeout=8)
        severe = bool(out.get("violation")) and bool(out.get("severe"))
        category = out.get("category") if out.get("category") in policy.rules else None
        if category is None and severe:
            category = policy.threat_category  # never relabel as the first rule
        violation = bool(out.get("violation")) and category is not None
        return Verdict(True, violation, violation and severe, category if violation else None)
    except Exception as exc:
        logger.warning("call monitor policy check failed: %s", exc)
        return Verdict(analysis_ok=False)


# ---------------------------------------------------------------------------
# Event log (hash chain, same construction as supervised visits)
# ---------------------------------------------------------------------------

async def append_event(
    db: AsyncSession, mon: CallMonitorSession, kind: str,
    text: Optional[str] = None, data: Optional[dict] = None,
) -> CallMonitorEvent:
    seq = (
        await db.execute(
            select(CallMonitorEvent.seq)
            .where(CallMonitorEvent.session_id == mon.id)
            .order_by(CallMonitorEvent.seq.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    seq = 0 if seq is None else seq + 1
    at = datetime.utcnow().replace(microsecond=0)
    h = _digest(mon.last_hash, seq, at, kind, text, data)
    ev = CallMonitorEvent(session_id=mon.id, seq=seq, at=at, kind=kind, text=text,
                          data=data, prev_hash=mon.last_hash, hash=h)
    mon.last_hash = h
    db.add(ev)
    await db.flush()
    return ev


def verify_chain(events: List[CallMonitorEvent]) -> bool:
    prev = "0" * 64
    for ev in sorted(events, key=lambda e: e.seq):
        if ev.prev_hash != prev or ev.hash != _digest(prev, ev.seq, ev.at, ev.kind, ev.text, ev.data):
            return False
        prev = ev.hash
    return True


def _bump(mon: CallMonitorSession, key: str, by: int = 1) -> None:
    stats = dict(mon.stats or {})
    stats[key] = int(stats.get(key, 0)) + by
    mon.stats = stats  # reassign so the JSON column is marked dirty


def _set_stat(mon: CallMonitorSession, key: str, value: object) -> None:
    stats = dict(mon.stats or {})
    stats[key] = value
    mon.stats = stats


def awaiting_join(mon: CallMonitorSession) -> bool:
    """The adult has a token but isn't on the call (yet, or any more).

    The 45s upload clock only runs while they are on the call: it starts when
    Daily shows them in the room or their first upload lands, whichever is
    first. A monitor is never closed just because the adult is away, so a
    late or returning joiner is always checked.
    """
    return bool((mon.stats or {}).get("awaiting_join"))


def heard_recently(mon: CallMonitorSession, now: Optional[datetime] = None) -> bool:
    """The child's device reported hearing this adult speak within HEARD_WINDOW."""
    at = (mon.stats or {}).get("child_heard_at")
    if not at:
        return False
    try:
        return (now or datetime.utcnow()) - datetime.fromisoformat(at) <= HEARD_WINDOW
    except (TypeError, ValueError):
        return False


async def child_heard(db: AsyncSession, mons: List[CallMonitorSession], daily_user_id: str) -> bool:
    """The child's device heard speech-level audio from this adult.

    Only a yes is sent: no audio, words or levels leave the child's device.
    Returns whether a live monitor for that adult exists.
    """
    hit = False
    for mon in mons:
        if mon.status == "ended" or mon.daily_user_id != str(daily_user_id):
            continue
        _set_stat(mon, "child_heard_at", datetime.utcnow().isoformat())
        _bump(mon, "child_heard")
        if awaiting_join(mon):
            await _joined(db, mon, "child_heard")
        hit = True
    return hit


def listen_for(mons: List[CallMonitorSession]) -> List[str]:
    """Daily user ids of the adults whose speech the child's device should listen for."""
    return sorted({m.daily_user_id for m in mons if m.status != "ended" and m.daily_user_id})


async def _joined(db: AsyncSession, mon: CallMonitorSession, how: str) -> None:
    now = datetime.utcnow()
    _set_stat(mon, "awaiting_join", False)
    mon.last_heartbeat_at = now
    await append_event(db, mon, "joined", "Joined the call; checks are expected now.", {"seen_by": how})


# ---------------------------------------------------------------------------
# Starting and finding monitors
# ---------------------------------------------------------------------------

async def is_enabled_for_family(db: AsyncSession, family_file_id: str) -> bool:
    """Parent <-> child monitoring is a per-family flag (default ON)."""
    from app.services import feature_flags

    return await feature_flags.is_enabled(db, family_file_id, FLAG_NAME)


async def start(
    db: AsyncSession, *, policy: str, family_file_id: str, room_name: Optional[str],
    child_id: Optional[str], party_type: str, party_id: str, daily_user_id: str,
    circle_call_session_id: Optional[str] = None, kidcoms_session_id: Optional[str] = None,
) -> CallMonitorSession:
    """Start (or return the live) monitor for one adult on one call."""
    if policy not in POLICIES:
        raise ValueError(f"Unknown call monitor policy: {policy}")
    if bool(circle_call_session_id) == bool(kidcoms_session_id):
        raise ValueError("A call monitor belongs to exactly one call")

    q = select(CallMonitorSession).where(
        CallMonitorSession.monitored_party_id == str(party_id),
        CallMonitorSession.status != "ended",
    )
    q = q.where(
        CallMonitorSession.circle_call_session_id == circle_call_session_id
        if circle_call_session_id
        else CallMonitorSession.kidcoms_session_id == kidcoms_session_id
    )
    existing = (await db.execute(q)).scalars().first()
    if existing:
        # A new token: the clock waits for the (re-)join again.
        existing.last_heartbeat_at = datetime.utcnow()
        existing.daily_user_id = str(daily_user_id)
        if POLICIES[existing.policy].fail_closed:
            _set_stat(existing, "awaiting_join", True)
        return existing

    now = datetime.utcnow()
    mon = CallMonitorSession(
        family_file_id=str(family_file_id), policy=policy,
        circle_call_session_id=circle_call_session_id, kidcoms_session_id=kidcoms_session_id,
        room_name=room_name, child_id=str(child_id) if child_id else None,
        monitored_party_type=party_type, monitored_party_id=str(party_id),
        daily_user_id=str(daily_user_id),
        status="active", coverage="pending", strikes=0, failures=0,
        started_at=now, last_heartbeat_at=now, last_hash="0" * 64,
        # Fail-closed (circle) monitors wait for the join before the clock runs.
        stats={"awaiting_join": True} if POLICIES[policy].fail_closed else {},
        notified_strikes=0, assurance="client_relay", report_sent=False,
    )
    db.add(mon)
    await db.flush()
    await append_event(db, mon, "start", None, {
        "policy": policy,
        "fail_mode": "closed" if POLICIES[policy].fail_closed else "soft",
        "rules": list(POLICIES[policy].rules),
    })
    return mon


async def monitors_for_call(
    db: AsyncSession, *, circle_call_session_id: Optional[str] = None,
    kidcoms_session_id: Optional[str] = None, include_ended: bool = False,
) -> List[CallMonitorSession]:
    q = select(CallMonitorSession)
    if circle_call_session_id:
        q = q.where(CallMonitorSession.circle_call_session_id == circle_call_session_id)
    else:
        q = q.where(CallMonitorSession.kidcoms_session_id == kidcoms_session_id)
    if not include_ended:
        q = q.where(CallMonitorSession.status != "ended")
    return list((await db.execute(q.order_by(CallMonitorSession.started_at))).scalars().all())


async def monitor_for_party(
    db: AsyncSession, party_id: str, *, circle_call_session_id: Optional[str] = None,
    kidcoms_session_id: Optional[str] = None,
) -> Optional[CallMonitorSession]:
    """The most recent monitor for this adult on this call (live one first)."""
    rows = [
        m for m in await monitors_for_call(
            db, circle_call_session_id=circle_call_session_id,
            kidcoms_session_id=kidcoms_session_id, include_ended=True,
        )
        if m.monitored_party_id == str(party_id)
    ]
    live = [m for m in rows if m.status != "ended"]
    return (live or rows or [None])[-1]


async def active_for_room(db: AsyncSession, room_name: str) -> List[CallMonitorSession]:
    if not room_name:
        return []
    return list((await db.execute(
        select(CallMonitorSession).where(
            CallMonitorSession.room_name == room_name, CallMonitorSession.status != "ended",
        )
    )).scalars().all())


# ---------------------------------------------------------------------------
# Daily: messages, mute, end
# ---------------------------------------------------------------------------

async def _daily_session_id(mon: CallMonitorSession) -> Optional[str]:
    from app.services.daily_video import daily_service

    if not mon.room_name:
        return None
    try:
        return (await daily_service.present_session_ids(mon.room_name)).get(mon.daily_user_id)
    except Exception as exc:
        logger.warning("call monitor: presence lookup failed: %s", exc)
        return None


async def _send(mon: CallMonitorSession, data: dict, recipient: str = "*") -> None:
    from app.services.daily_video import daily_service

    if not mon.room_name:
        return
    try:
        await daily_service.send_app_message(mon.room_name, {"type": "call_monitor", **data}, recipient)
    except Exception as exc:
        logger.warning("call monitor: app message failed: %s", exc)


async def _set_can_send(mon: CallMonitorSession, can_send: bool) -> bool:
    """Mute/unmute the monitored adult at Daily. True only when Daily confirmed it."""
    from app.services.daily_video import daily_service

    sid = await _daily_session_id(mon)
    if not sid or not mon.room_name:
        return False
    try:
        return bool(await daily_service.set_can_send(mon.room_name, sid, can_send))
    except Exception as exc:
        logger.warning("call monitor: update-permissions failed: %s", exc)
        return False


async def pause(db: AsyncSession, mon: CallMonitorSession, kind: str, note: str) -> bool:
    """Mute the monitored adult and show the child the break screen.

    Returns whether Daily confirmed the mute.
    """
    if mon.status != "active":
        return True
    mon.status, mon.pause_kind, mon.paused_at = "paused", kind, datetime.utcnow()
    enforced = await _set_can_send(mon, False)
    await append_event(db, mon, "pause", note, {"kind": kind, "mute_enforced": enforced})
    # Everyone: fixed text only. The adult's own device gets the detail in the
    # reply to its upload (and privately through Daily when we can address it).
    await _send(mon, {"action": "pause", "kind": kind, "child_text": CHILD_BREAK_TEXT,
                      "for_user_id": mon.daily_user_id})
    return enforced


async def resume(db: AsyncSession, mon: CallMonitorSession, note: str) -> None:
    if mon.status != "paused":
        return
    mon.status, mon.pause_kind, mon.paused_at = "active", None, None
    await append_event(db, mon, "resume", note)
    await _set_can_send(mon, True)
    await _send(mon, {"action": "resume", "for_user_id": mon.daily_user_id})


async def finish(db: AsyncSession, mon: CallMonitorSession, outcome: str, note: str) -> None:
    """Close the monitor without touching the call (the call ended, or the adult left)."""
    if mon.status == "ended":
        return
    mon.status, mon.pause_kind = "ended", None
    mon.ended_at, mon.outcome = datetime.utcnow(), outcome
    await append_event(db, mon, "end", note, {"outcome": outcome})
    await _notify_outcome(db, mon)


async def finish_for_call(
    db: AsyncSession, *, circle_call_session_id: Optional[str] = None,
    kidcoms_session_id: Optional[str] = None,
) -> None:
    """The call ended normally: close its monitors and send any summary."""
    for mon in await monitors_for_call(
        db, circle_call_session_id=circle_call_session_id, kidcoms_session_id=kidcoms_session_id
    ):
        await finish(db, mon, "completed", "The call ended.")


async def end_call(db: AsyncSession, mon: CallMonitorSession, outcome: str, note: str) -> None:
    """End the call for everyone (Daily eject) and close the monitor."""
    from app.services.daily_video import daily_service

    if mon.status == "ended":
        return
    mon.status, mon.pause_kind = "ended", None
    mon.ended_at, mon.outcome = datetime.utcnow(), outcome
    await append_event(db, mon, "end", note, {"outcome": outcome})
    await _send(mon, {"action": "end", "child_text": CHILD_END_TEXT, "for_user_id": mon.daily_user_id})

    try:
        if mon.circle_call_session_id:
            from app.models.circle_call import CircleCallSession
            from app.services.aria_circle_monitor import aria_circle_monitor

            call = (await db.execute(
                select(CircleCallSession).where(CircleCallSession.id == mon.circle_call_session_id)
            )).scalar_one_or_none()
            if call is not None:
                # Marks the session terminated, stops recording, ejects everyone
                # and tells the apps over the WebSocket.
                await aria_circle_monitor.terminate_session_for_safety(db, call, _OUTCOME_TEXT[outcome])
        else:
            from app.models.kidcoms import KidComsSession, SessionStatus

            call = (await db.execute(
                select(KidComsSession).where(KidComsSession.id == mon.kidcoms_session_id)
            )).scalar_one_or_none()
            if call is not None and call.status != SessionStatus.COMPLETED.value:
                call.end()
            if mon.room_name:
                await daily_service.end_session(mon.room_name)
    except Exception as exc:
        logger.error("call monitor: tearing down call for %s failed: %s", mon.id, exc)
        if mon.room_name:
            try:
                await daily_service.end_session(mon.room_name)
            except Exception:  # noqa: BLE001
                pass

    # Other monitors on the same call are over too.
    for other in await monitors_for_call(
        db, circle_call_session_id=mon.circle_call_session_id, kidcoms_session_id=mon.kidcoms_session_id
    ):
        if other.id != mon.id:
            await finish(db, other, "completed", "The call ended.")
    await _notify_outcome(db, mon)


# ---------------------------------------------------------------------------
# Checking speech
# ---------------------------------------------------------------------------

async def _mark_checked(db: AsyncSession, mon: CallMonitorSession, clip: bool = False) -> None:
    """A clip was checked (`clip=True`), or a heartbeat said there was nothing to check.

    A heartbeat proves the relay is alive, not that speech can be checked: while
    clips are failing it neither clears the failure count nor lifts a pause that
    those failures caused. Only a clip that really was checked does.
    """
    if not clip and (mon.failures or mon.pause_kind == "unchecked"):
        return
    if awaiting_join(mon):
        await _joined(db, mon, "check")
    now = datetime.utcnow()
    was_gap = mon.coverage == "gap"
    mon.failures, mon.failing_since = 0, None
    mon.coverage, mon.last_ok_at = "ok", now
    if was_gap:
        await append_event(db, mon, "gap_end", "Checks are running again.")
    if mon.status == "paused" and mon.pause_kind in ("monitoring", "unchecked"):
        await resume(db, mon, "Checks are running again.")


async def _record_failure(db: AsyncSession, mon: CallMonitorSession, why: str) -> Dict[str, object]:
    """A clip arrived but could not be checked. Never treated as silence."""
    policy = POLICIES[mon.policy]
    now = datetime.utcnow()
    mon.failures = (mon.failures or 0) + 1
    mon.failing_since = mon.failing_since or now
    _bump(mon, f"failed_{why}")
    sustained = mon.failures >= MAX_FAILURES or now - mon.failing_since >= FAILURE_WINDOW

    if not policy.fail_closed:
        # Soft: the call goes on, but the record and the status say it's unchecked.
        if mon.coverage != "gap":
            mon.coverage = "gap"
            _bump(mon, "gaps")
            await append_event(db, mon, "gap", "Speech could not be checked.", {"reason": why})
        return {"action": "unavailable", "reason": why}

    if sustained and mon.status == "active":
        mon.coverage = "gap"
        _bump(mon, "gaps")
        await append_event(db, mon, "gap", "Speech could not be checked.", {"reason": why})
        enforced = await pause(db, mon, "unchecked", "Safety checks are not available right now.")
        if not enforced:
            await end_call(db, mon, "ended_no_enforcement",
                           "Safety checks stopped and the contact could not be muted.")
            return {"action": "end", "reason": "monitoring_unavailable"}
        return {"action": "pause", "kind": "unchecked", "reason": "monitoring_unavailable"}
    return {"action": "none", "unchecked": True}


async def process_text(
    db: AsyncSession, mon: CallMonitorSession, text: str, source: str = "relay"
) -> Dict[str, object]:
    """Check one transcribed clip and escalate. Returns the action taken."""
    if mon.status == "ended":
        return {"action": "ended"}
    mon.last_heartbeat_at = datetime.utcnow()
    if mon.status == "paused" and mon.pause_kind == "violation":
        # Muted until the adult acknowledges; nothing they say reaches the child.
        return {"action": "paused", "kind": "violation"}

    policy, family_settings = await effective_policy(db, mon)
    strict = family_settings.strict
    verdict = await evaluate(text, policy)
    if not verdict.analysis_ok:
        return await _record_failure(db, mon, "analysis")
    _bump(mon, "clips_checked")
    await _mark_checked(db, mon, clip=True)
    if not verdict.violation:
        if not swore(text):
            return {"action": "none"}
        if not (policy.fail_closed and strict):
            return await _language_nudge(db, mon)
        # Strict family, grandparent call: swearing counts as a strike.
        _bump(mon, "swearing")
        verdict = Verdict(True, True, False, "language")

    category = verdict.category or policy.threat_category
    label = policy.labels.get(category, "the call guidelines")
    if policy.fail_closed:
        # Strict families: the first flag already mutes the contact.
        mon.strikes = 3 if verdict.severe else (max(mon.strikes + 1, 2) if strict else mon.strikes + 1)
    else:
        mon.strikes = mon.strikes + 1
    detail = {"category": category, "label": label, "severe": verdict.severe,
              "strike": mon.strikes, "source": source}
    await append_event(db, mon, "flag", text[:2000], detail)
    await _mirror_circle_flag(db, mon, text, category, verdict.severe)
    # Calls with a child are recorded only from a safety flag on (never raises).
    from app.services.recording import start_safety_recording

    await start_safety_recording(
        db, reason=f"Call monitor flagged: {label}",
        circle_call_session_id=mon.circle_call_session_id,
        kidcoms_session_id=mon.kidcoms_session_id,
    )

    if policy.fail_closed:
        if mon.strikes >= 3:
            await end_call(db, mon, "ended_for_violation", f"Ended: {label}.")
            if verdict.severe:
                await alert_parents(db, mon, "severe_flag")
            return {"action": "end", **detail}
        if mon.strikes == 2:
            enforced = await pause(db, mon, "violation", f"Paused: {label}.")
            if not enforced:
                await end_call(db, mon, "ended_no_enforcement",
                               "The contact could not be muted, so the call ended.")
                return {"action": "end", **detail}
            # The contact is muted and the call is still open: the parents may end it.
            await alert_parents(db, mon, "paused_flag")
            return {"action": "pause", "kind": "violation", **detail}
        await _warn(db, mon, label)
        return {"action": "warn", **detail}

    # Soft policy (parent <-> child).
    if verdict.severe and category in policy.end_categories:
        await end_call(db, mon, "ended_for_violation", f"Ended: {label}.")
        return {"action": "end", **detail}
    await _warn(db, mon, label)
    if (mon.strikes >= 2 or verdict.severe or strict) and not mon.notified_strikes:
        # Told once during the call; anything later goes in the closing summary.
        await _notify_other_parent(db, mon)
    return {"action": "warn", **detail}


def swore(text: str) -> bool:
    """Plain swearing in the adult's speech (ARIA's local patterns; no AI call)."""
    try:
        from app.services.aria3 import Direction as Aria3Direction
        from app.services.aria3.rules import check as aria3_check

        return "profanity" in aria3_check(text, Aria3Direction.CALL_PARENT_TO_CHILD).categories
    except Exception:  # noqa: BLE001 - a missed nudge is better than a failed check
        return False


async def _language_nudge(db: AsyncSession, mon: CallMonitorSession) -> Dict[str, object]:
    """Swearing near the child: count it and, at most every few minutes, remind
    the adult privately. Not a strike, nothing to the child or the other parent,
    and the words are not stored."""
    _bump(mon, "swearing")
    count = int((mon.stats or {}).get("swearing", 0))
    await append_event(db, mon, "language", None, {"count": count})
    now = datetime.utcnow()
    last = (mon.stats or {}).get("language_nudged_at")
    try:
        recent = bool(last) and now - datetime.fromisoformat(last) < LANGUAGE_NUDGE_EVERY
    except (TypeError, ValueError):
        recent = False
    if recent:
        return {"action": "none"}
    _set_stat(mon, "language_nudged_at", now.isoformat())
    _bump(mon, "language_nudges")
    sid = await _daily_session_id(mon)
    if sid:
        await _send(mon, {"action": "nudge", "label": LANGUAGE_LABEL, "for_user_id": mon.daily_user_id},
                    recipient=sid)
    return {"action": "nudge", "label": LANGUAGE_LABEL}


async def _warn(db: AsyncSession, mon: CallMonitorSession, label: str) -> None:
    await append_event(db, mon, "warning", label)
    # Private: only to the adult's own Daily session. If we can't address it,
    # nothing is broadcast; the adult's device still gets it in the upload reply.
    sid = await _daily_session_id(mon)
    if sid:
        await _send(mon, {"action": "warn", "label": label, "for_user_id": mon.daily_user_id}, recipient=sid)


async def ingest(
    db: AsyncSession, mon: CallMonitorSession, *, state: str,
    audio: Optional[bytes] = None, audio_format: str = "webm",
) -> Dict[str, object]:
    """One upload from the adult's device.

    state = "audio"  a clip with speech-level sound: transcribe and check it
            "silent" the mic was on but quiet (the device skipped the upload)
            "muted"  the device says its microphone is off
    """
    from app.services.daily_video import daily_service
    from app.services.transcription import transcription_service

    if mon.status == "ended":
        return {"action": "ended"}
    if awaiting_join(mon):
        await _joined(db, mon, "upload")
    mon.last_heartbeat_at = datetime.utcnow()

    if state == "audio":
        _bump(mon, "clips")
        result = await transcription_service.transcribe_checked(audio or b"", audio_format=audio_format)
        if not result.ok:
            return await _record_failure(db, mon, "transcription")
        return await process_text(db, mon, result.text, source="relay")

    if state in ("muted", "silent") and heard_recently(mon):
        # The child's device is hearing this adult speak while the adult's
        # device says the mic is off or quiet: that heartbeat can't be true.
        _bump(mon, f"heard_while_{state}")
        return await _record_failure(db, mon, f"heard_while_{state}")

    if state == "muted":
        verified: Optional[bool] = None
        try:
            if mon.room_name:
                audio_on = await daily_service.participant_audio_on(mon.room_name, mon.daily_user_id)
                verified = None if audio_on is None else (audio_on is False)
        except Exception:  # noqa: BLE001
            verified = None
        if verified is False:
            # Daily says the microphone is live while the device claims mute.
            _bump(mon, "mute_mismatch")
            return await _record_failure(db, mon, "mute_mismatch")
        if verified is None:
            if not (mon.stats or {}).get("muted_self_reported"):
                await append_event(db, mon, "self_reported_mute",
                                   "The device reported its microphone was off; this could not be verified.")
            _bump(mon, "muted_self_reported")
        else:
            _bump(mon, "muted_verified")
    else:
        _bump(mon, "silent_heartbeats")

    if mon.status == "paused" and mon.pause_kind == "violation":
        return {"action": "paused", "kind": "violation"}
    await _mark_checked(db, mon)
    return {"action": "none"}


MAX_CLIP_BYTES = 2 * 1024 * 1024
MIN_CLIP_BYTES = 1024
UPLOAD_STATES = ("audio", "silent", "muted")


def adult_message(mon: CallMonitorSession, result: Dict[str, object]) -> Optional[str]:
    """Plain wording for the adult whose speech was checked (never shown to the child)."""
    action, label = result.get("action"), result.get("label")
    circle = mon.policy == "circle"
    if action == "nudge":
        return ("A gentle reminder: a child is on this call, so please keep your language "
                "child-friendly. This reminder is only for you.")
    if action == "warn":
        if circle:
            return (f"A reminder to keep this call child-friendly. Flagged: {label}. "
                    "Another reminder pauses your microphone and camera.")
        return (f"A reminder about the call guidelines. Flagged: {label}. "
                "If it happens again, the other parent gets a short summary.")
    if action in ("pause", "paused"):
        if result.get("kind") in ("monitoring", "unchecked"):
            return ("Safety checks aren't available right now, so your microphone and camera are "
                    "paused. They come back on their own when checks return.")
        return ("Your microphone and camera are paused"
                + (f". Flagged: {label}" if label else "")
                + ". Continuing means you agree to keep the call child-friendly; one more ends the call.")
    if action in ("end", "ended"):
        return "This call has ended." + (" The parents have been told why." if circle and mon.outcome not in (None, "completed", "contact_left") else "")
    if action == "unavailable":
        return "Checks aren't running right now. This part of the call is not being monitored."
    return None


async def ingest_upload(db: AsyncSession, mon: CallMonitorSession, state: Optional[str], upload) -> Dict[str, object]:
    """Endpoint helper: read one upload from the adult's device, check it, commit.

    Raises ValueError("clip_too_large") for oversized clips.
    """
    state = state if state in UPLOAD_STATES else "audio"
    data, fmt = b"", "webm"
    if state == "audio":
        if upload is not None:
            data = await upload.read(MAX_CLIP_BYTES + 1)
            if len(data) > MAX_CLIP_BYTES:
                raise ValueError("clip_too_large")
            fmt = "mp4" if "mp4" in (getattr(upload, "content_type", "") or "") else "webm"
        if len(data) < MIN_CLIP_BYTES:
            # Claimed audio but sent none: unchecked, not silent.
            mon.last_heartbeat_at = datetime.utcnow()
            result = (await _record_failure(db, mon, "transcription")
                      if mon.status != "ended" else {"action": "ended"})
        else:
            result = await ingest(db, mon, state="audio", audio=data, audio_format=fmt)
    else:
        result = await ingest(db, mon, state=state)
    await db.commit()
    return {**status_payload(mon), **result, "message": adult_message(mon, result), "strikes": mon.strikes}


async def acknowledge(db: AsyncSession, mon: CallMonitorSession) -> None:
    """The adult accepts the call guidelines after a violation pause."""
    if mon.status == "paused" and mon.pause_kind == "violation":
        await resume(db, mon, "The adult acknowledged the call guidelines.")


async def record_recording(db: AsyncSession, mon: CallMonitorSession, started: bool, error: Optional[str] = None) -> None:
    mon.recording_status = "started" if started else "failed"
    await append_event(
        db, mon, "recording",
        "Recording started." if started else "Recording could not start. This call is not being recorded.",
        {"started": started, **({"error": error[:200]} if error else {})},
    )


# ---------------------------------------------------------------------------
# Watchdog
# ---------------------------------------------------------------------------

async def _call_is_over(db: AsyncSession, mon: CallMonitorSession) -> bool:
    if mon.circle_call_session_id:
        from app.models.circle_call import CircleCallSession, CircleCallStatus

        status = (await db.execute(
            select(CircleCallSession.status).where(CircleCallSession.id == mon.circle_call_session_id)
        )).scalar_one_or_none()
        return status not in (CircleCallStatus.RINGING.value, CircleCallStatus.ACTIVE.value)
    from app.models.kidcoms import KidComsSession, SessionStatus

    status = (await db.execute(
        select(KidComsSession.status).where(KidComsSession.id == mon.kidcoms_session_id)
    )).scalar_one_or_none()
    return status not in (SessionStatus.WAITING.value, SessionStatus.RINGING.value, SessionStatus.ACTIVE.value)


async def _adult_present(mon: CallMonitorSession) -> Optional[bool]:
    """Whether Daily says the adult is in the room; None when Daily can't say."""
    from app.services.daily_video import daily_service

    if not mon.room_name:
        return None
    try:
        present = await daily_service.presence_user_ids(mon.room_name)
    except Exception:  # noqa: BLE001
        return None
    if present is None:
        return None
    return mon.daily_user_id in present


async def _adult_verified_absent(mon: CallMonitorSession) -> bool:
    """True only when Daily positively says the adult is not in the room."""
    return await _adult_present(mon) is False


async def watchdog(db: AsyncSession, now: Optional[datetime] = None) -> int:
    """Act on monitors whose uploads stopped.

    Circle (fail closed): 45s without an upload -> mute the contact;
    120s -> end the call. Parent-child (fail soft): 45s -> record the gap.
    """
    now = now or datetime.utcnow()
    changed = 0
    rows = (await db.execute(
        select(CallMonitorSession).where(CallMonitorSession.status.in_(["active", "paused"]))
    )).scalars().all()
    for mon in rows:
        try:
            policy = POLICIES[mon.policy]
            if await _call_is_over(db, mon):
                await finish(db, mon, "completed", "The call ended.")
                changed += 1
                continue
            if policy.fail_closed and awaiting_join(mon):
                present = await _adult_present(mon)
                if present is True:
                    # Start the clock on join, not when the token was issued.
                    await _joined(db, mon, "presence")
                    continue
                if present is False:
                    # Not on the call, so there is nothing to check yet.
                    if now - mon.started_at > STALE_AFTER:
                        await finish(db, mon, "contact_left", "The contact never joined.")
                        changed += 1
                    continue
                # Daily can't say: fall through to the fail-closed clock.
            silent = now - mon.last_heartbeat_at
            if silent <= HEARTBEAT_PAUSE_AFTER:
                continue

            if not policy.fail_closed:
                if now - mon.started_at > STALE_AFTER:
                    await finish(db, mon, "completed", "The call ended.")
                    changed += 1
                elif mon.coverage != "gap":
                    mon.coverage = "gap"
                    _bump(mon, "gaps")
                    await append_event(db, mon, "gap", f"No audio for {int(silent.total_seconds())}s",
                                       {"reason": "no_upload"})
                    changed += 1
                continue

            if await _adult_verified_absent(mon):
                # Left the call. Keep the monitor open (and any mute in place)
                # so that coming back starts the checks again.
                if not awaiting_join(mon):
                    _set_stat(mon, "awaiting_join", True)
                    await append_event(db, mon, "left", "The contact left the call.")
                    changed += 1
            elif silent > HEARTBEAT_END_AFTER:
                await end_call(db, mon, "ended_no_monitoring",
                               "Safety checks stopped, so the call ended.")
                changed += 1
            elif mon.status == "active":
                mon.coverage = "gap"
                _bump(mon, "gaps")
                await append_event(db, mon, "gap", f"No audio for {int(silent.total_seconds())}s",
                                   {"reason": "no_upload"})
                if not await pause(db, mon, "monitoring", "Safety checks stopped."):
                    await end_call(db, mon, "ended_no_enforcement",
                                   "Safety checks stopped and the contact could not be muted.")
                changed += 1
        except Exception as exc:  # one bad row must not stop the rest
            logger.exception("call monitor watchdog failed for %s: %s", mon.id, exc)
    await db.commit()
    return changed


# ---------------------------------------------------------------------------
# Status (drives the badge on every call screen)
# ---------------------------------------------------------------------------

def status_payload(mon: Optional[CallMonitorSession], now: Optional[datetime] = None) -> Dict[str, object]:
    """What the call screens may claim right now.

    state: waiting      no monitored adult has joined yet
           starting     joined, nothing checked yet
           active       a check landed in the last 30s  (the only "protected" state)
           paused       the adult is muted
           unavailable  checks are not running right now
           ended
    """
    now = now or datetime.utcnow()
    if mon is None:
        return {"state": "waiting", "protected": False}
    if mon.status == "ended":
        state = "ended"
    elif mon.status == "active" and awaiting_join(mon):
        state = "waiting"
    elif mon.status == "paused":
        state = "paused"
    elif mon.coverage == "gap":
        state = "unavailable"
    elif mon.last_ok_at is None:
        state = "starting" if now - mon.started_at <= FRESH_FOR else "unavailable"
    elif now - mon.last_ok_at > FRESH_FOR or now - mon.last_heartbeat_at > FRESH_FOR:
        state = "unavailable"
    else:
        state = "active"
    out: Dict[str, object] = {
        "state": state,
        "protected": state == "active",
        "policy": mon.policy,
        "fail_mode": "closed" if POLICIES[mon.policy].fail_closed else "soft",
    }
    if state == "paused":
        out["child_text"] = CHILD_BREAK_TEXT
        out["pause_kind"] = mon.pause_kind
    if state == "ended" and mon.outcome not in (None, "completed", "contact_left"):
        out["child_text"] = CHILD_END_TEXT
    return out


def combined_status(mons: List[CallMonitorSession], now: Optional[datetime] = None) -> Dict[str, object]:
    """One status for a call with several monitored adults: the weakest wins."""
    live = [m for m in mons if m.status != "ended"] or mons[-1:]
    if not live:
        return status_payload(None, now)
    order = ["paused", "unavailable", "starting", "waiting", "ended", "active"]
    payloads = [status_payload(m, now) for m in live]
    return min(payloads, key=lambda p: order.index(str(p["state"])))


def relay_info(mon: CallMonitorSession) -> Dict[str, object]:
    """What the monitored adult's device needs to start relaying."""
    return {
        "monitor_id": mon.id,
        "clip_seconds": CLIP_SECONDS,
        "notice": ADULT_NOTICE[mon.policy],
        "strikes": mon.strikes,
    }


# ---------------------------------------------------------------------------
# Record and notifications
# ---------------------------------------------------------------------------

_OUTCOME_TEXT = {
    "completed": "The call ended normally.",
    "contact_left": "The contact left the call.",
    "ended_for_violation": "The call was ended because of what was said.",
    "ended_no_monitoring": "The call was ended because safety checks stopped.",
    "ended_no_enforcement": "The call was ended because the speaker could not be muted.",
    "ended_by_parent": "A parent ended the call.",
}


async def build_report(db: AsyncSession, mon: CallMonitorSession) -> dict:
    events = list((await db.execute(
        select(CallMonitorEvent).where(CallMonitorEvent.session_id == mon.id).order_by(CallMonitorEvent.seq)
    )).scalars().all())
    stats = dict(mon.stats or {})
    flags = [e for e in events if e.kind == "flag"]
    gaps = [e for e in events if e.kind == "gap"]
    fully_checked = not gaps and mon.coverage in ("ok",) and not stats.get("muted_self_reported")
    return {
        "monitor_id": mon.id,
        "policy": mon.policy,
        "fail_mode": "closed" if POLICIES[mon.policy].fail_closed else "soft",
        "monitored_party_type": mon.monitored_party_type,
        "monitored_party_id": mon.monitored_party_id,
        "status": mon.status,
        "outcome": mon.outcome,
        "outcome_text": _OUTCOME_TEXT.get(mon.outcome or "", None),
        "started_at": mon.started_at.isoformat(),
        "ended_at": mon.ended_at.isoformat() if mon.ended_at else None,
        "strikes": mon.strikes,
        "flags": [{"at": e.at.isoformat(), "text": e.text, **(e.data or {})} for e in flags],
        "timeline": [
            {"seq": e.seq, "at": e.at.isoformat(), "kind": e.kind,
             "text": e.text if e.kind != "flag" else None, "data": e.data}
            for e in events
        ],
        "coverage": {
            "ever_checked": mon.last_ok_at is not None,
            "fully_checked": fully_checked,
            "gaps": [{"at": e.at.isoformat(), "note": e.text, **(e.data or {})} for e in gaps],
            "clips_received": stats.get("clips", 0),
            "clips_checked": stats.get("clips_checked", 0),
            "transcription_failures": stats.get("failed_transcription", 0),
            "analysis_failures": stats.get("failed_analysis", 0),
            "silent_heartbeats": stats.get("silent_heartbeats", 0),
            "muted_verified": stats.get("muted_verified", 0),
            "muted_self_reported": stats.get("muted_self_reported", 0),
            "child_heard": stats.get("child_heard", 0),
            "swearing": stats.get("swearing", 0),
            "language_nudges": stats.get("language_nudges", 0),
            "heard_while_muted": stats.get("heard_while_muted", 0),
            "heard_while_silent": stats.get("heard_while_silent", 0),
        },
        "recording": mon.recording_status,
        "integrity": {"chain_valid": verify_chain(events), "final_hash": mon.last_hash,
                      "events": len(events)},
        "assurance": {
            "mode": mon.assurance,
            "note": "Audio was relayed from the adult's own device. It shows what was received; "
                    "quiet and muted moments are reported by the device and listed above.",
        },
    }


async def _names(db: AsyncSession, mon: CallMonitorSession) -> Dict[str, str]:
    from app.models.child import Child

    child_name, adult_name = "your child", "the other adult"
    if mon.child_id:
        child = (await db.execute(select(Child).where(Child.id == mon.child_id))).scalar_one_or_none()
        if child is not None:
            child_name = child.display_name or child_name
    if mon.monitored_party_type == "circle_contact":
        from app.models.circle import CircleContact

        contact = (await db.execute(
            select(CircleContact).where(CircleContact.id == mon.monitored_party_id)
        )).scalar_one_or_none()
        if contact is not None:
            adult_name = contact.contact_name or adult_name
    return {"child": child_name, "adult": adult_name}


def _record_url(mon: CallMonitorSession) -> str:
    if mon.circle_call_session_id:
        return f"/family-files/{mon.family_file_id}/circle-calls/{mon.circle_call_session_id}"
    return f"/family-files/{mon.family_file_id}/kidcoms"


async def _create_notification(db: AsyncSession, mon: CallMonitorSession, user_id: str, title: str, body: str) -> None:
    from app.services.notification_service import NotificationService

    await NotificationService().create(
        db, user_id=user_id, notification_type="aria_intervention", title=title, body=body,
        action_url=_record_url(mon), family_file_id=mon.family_file_id,
        metadata={"call_monitor_id": mon.id, "policy": mon.policy, "outcome": mon.outcome,
                  "strikes": mon.strikes},
    )


async def _notify_other_parent(db: AsyncSession, mon: CallMonitorSession) -> None:
    """Parent <-> child: a neutral summary for the other parent (repeated or severe)."""
    if mon.strikes <= (mon.notified_strikes or 0):
        return
    try:
        fam = (await db.execute(select(FamilyFile).where(FamilyFile.id == mon.family_file_id))).scalar_one()
        other = fam.parent_b_id if mon.monitored_party_id == fam.parent_a_id else fam.parent_a_id
        told = mon.strikes
        if other:
            names = await _names(db, mon)
            events = (await db.execute(
                select(CallMonitorEvent).where(
                    CallMonitorEvent.session_id == mon.id, CallMonitorEvent.kind == "flag")
            )).scalars().all()
            labels = sorted({(e.data or {}).get("label") for e in events if (e.data or {}).get("label")})
            ended = mon.outcome == "ended_for_violation"
            body = (
                f"During a call with {names['child']}, CommonGround flagged {len(events)} "
                f"moment{'s' if len(events) != 1 else ''}"
                + (f" ({'; '.join(labels)})" if labels else "")
                + (". The call was ended." if ended else ". The call continued.")
            )
            await append_event(db, mon, "notify", "The other parent was sent a summary.", {"strikes": told})
            mon.notified_strikes = told
            await _create_notification(db, mon, other, "Call summary", body)
        mon.notified_strikes = told
    except Exception as exc:
        logger.warning("call monitor: other-parent notification failed: %s", exc)


async def _notify_outcome(db: AsyncSession, mon: CallMonitorSession) -> None:
    """When the monitor closes: tell the parents if anything was flagged or missed."""
    if mon.report_sent:
        return
    mon.report_sent = True
    try:
        if mon.policy == "parent_child":
            if mon.strikes >= 2 or mon.outcome == "ended_for_violation":
                await _notify_other_parent(db, mon)
            return

        stats = dict(mon.stats or {})
        flagged = mon.strikes > 0
        stopped = mon.outcome in ("ended_for_violation", "ended_no_monitoring", "ended_no_enforcement",
                                  "ended_by_parent")
        unrecorded = mon.recording_status == "failed"
        unchecked = bool(stats.get("gaps"))
        swearing = int(stats.get("swearing", 0))
        language = swearing >= LANGUAGE_SUMMARY_AT
        if not (flagged or stopped or unrecorded or unchecked or language):
            return
        fam = (await db.execute(select(FamilyFile).where(FamilyFile.id == mon.family_file_id))).scalar_one()
        names = await _names(db, mon)
        parts = [f"{names['child']}'s call with {names['adult']}:"]
        if flagged:
            n = len((await db.execute(
                select(CallMonitorEvent.id).where(
                    CallMonitorEvent.session_id == mon.id, CallMonitorEvent.kind == "flag")
            )).all())
            parts.append(f"{n} moment{'s were' if n != 1 else ' was'} flagged.")
        if language:
            parts.append(f"Strong language came up {swearing} times.")
        parts.append(_OUTCOME_TEXT.get(mon.outcome or "", "The call ended."))
        if unchecked and not stopped:
            parts.append("Part of the call could not be checked.")
        if unrecorded:
            parts.append("Recording could not start, so this call was not recorded.")
        body = " ".join(parts)
        for parent_id in (fam.parent_a_id, fam.parent_b_id):
            if parent_id:
                await _create_notification(db, mon, parent_id, "Circle call safety summary", body)
    except Exception as exc:
        logger.warning("call monitor: outcome notification failed: %s", exc)


async def _mirror_circle_flag(
    db: AsyncSession, mon: CallMonitorSession, text: str, category: str, severe: bool
) -> None:
    """Keep the existing Circle call report in step (flag row + counter)."""
    if not mon.circle_call_session_id:
        return
    try:
        from app.models.circle_call import CircleCallFlag, CircleCallSession

        call = (await db.execute(
            select(CircleCallSession).where(CircleCallSession.id == mon.circle_call_session_id)
        )).scalar_one_or_none()
        if call is None:
            return
        action = "terminate" if mon.strikes >= 3 else ("mute" if mon.strikes == 2 else "warning")
        db.add(CircleCallFlag(
            session_id=call.id, flag_type="real_time",
            toxicity_score=0.95 if severe else 0.6,
            severity="severe" if severe else ("high" if mon.strikes >= 2 else "medium"),
            categories=[category], triggers=[],
            intervention_taken=True, intervention_type=action,
            intervention_message=POLICIES[mon.policy].labels.get(category, category),
            flagged_at=datetime.utcnow(),
            call_time_seconds=(datetime.utcnow() - mon.started_at).total_seconds(),
            violation_source="audio",
            offending_speaker_id=mon.monitored_party_id,
            offending_speaker_type=mon.monitored_party_type,
        ))
        call.increment_aria_intervention()
        await db.flush()
    except Exception as exc:
        logger.warning("call monitor: could not mirror flag onto circle call: %s", exc)


# ---------------------------------------------------------------------------
# ARIA family features: trusted-adult alerts, child wellbeing signal, parent end
# ---------------------------------------------------------------------------

ALERT_DEDUPE = timedelta(minutes=5)

_ALERT_REASON_TEXT = {
    "severe_flag": "ARIA heard something serious from the adult on the call.",
    "paused_flag": "ARIA flagged what the adult said more than once and paused their microphone and camera.",
    "child_wellbeing_signal": "Your child's device picked up words that can mean a child wants a grown-up's help.",
}


@dataclass
class CallRef:
    """A call with a child: a Circle call or a KidComs session."""

    kind: str  # circle | kidcoms
    call: object

    @property
    def id(self) -> str:
        return str(self.call.id)

    @property
    def family_file_id(self) -> str:
        return str(self.call.family_file_id)

    @property
    def child_id(self) -> Optional[str]:
        return str(self.call.child_id) if self.call.child_id else None

    def ids(self) -> Dict[str, Optional[str]]:
        return ({"circle_call_session_id": self.id} if self.kind == "circle"
                else {"kidcoms_session_id": self.id})


async def find_call(db: AsyncSession, session_id: str) -> Optional[CallRef]:
    from app.models.circle_call import CircleCallSession
    from app.models.kidcoms import KidComsSession

    call = (await db.execute(
        select(CircleCallSession).where(CircleCallSession.id == str(session_id))
    )).scalar_one_or_none()
    if call is not None:
        return CallRef("circle", call)
    call = (await db.execute(
        select(KidComsSession).where(KidComsSession.id == str(session_id))
    )).scalar_one_or_none()
    return CallRef("kidcoms", call) if call is not None else None


def call_is_live(ref: CallRef) -> bool:
    if ref.kind == "circle":
        from app.models.circle_call import CircleCallStatus

        return ref.call.status in (CircleCallStatus.RINGING.value, CircleCallStatus.ACTIVE.value)
    from app.models.kidcoms import SessionStatus

    return ref.call.status in (SessionStatus.WAITING.value, SessionStatus.RINGING.value,
                               SessionStatus.ACTIVE.value)


async def is_circle_call(db: AsyncSession, ref: CallRef) -> bool:
    """A Circle call, or a KidComs call with an approved Circle contact on it."""
    if ref.kind == "circle":
        return True
    mons = await monitors_for_call(db, include_ended=True, **ref.ids())
    if any(m.policy == "circle" for m in mons):
        return True
    return any((p or {}).get("type") == "circle_contact" for p in (ref.call.participants or []))


async def _contact_name(db: AsyncSession, ref: CallRef) -> str:
    from app.models.circle import CircleContact

    contact_id = getattr(ref.call, "circle_contact_id", None)
    if not contact_id:
        for p in ref.call.participants or []:
            if (p or {}).get("type") == "circle_contact":
                contact_id = p.get("id")
                break
    if contact_id:
        contact = (await db.execute(
            select(CircleContact).where(CircleContact.id == str(contact_id))
        )).scalar_one_or_none()
        if contact is not None and contact.contact_name:
            return contact.contact_name
    return "a Circle contact"


async def _child_name(db: AsyncSession, child_id: Optional[str]) -> str:
    from app.models.child import Child

    if child_id:
        child = (await db.execute(select(Child).where(Child.id == child_id))).scalar_one_or_none()
        if child is not None:
            return child.display_name or "your child"
    return "your child"


async def _recent_alert(db: AsyncSession, ref: CallRef) -> bool:
    since = datetime.utcnow() - ALERT_DEDUPE
    for mon in await monitors_for_call(db, include_ended=True, **ref.ids()):
        hit = (await db.execute(
            select(CallMonitorEvent.id).where(
                CallMonitorEvent.session_id == mon.id, CallMonitorEvent.kind == "parent_alert",
                CallMonitorEvent.at >= since,
            ).limit(1)
        )).first()
        if hit:
            return True
    return False


async def send_call_alert(
    db: AsyncSession, ref: CallRef, reason: str, mon: Optional[CallMonitorSession] = None,
    extra_metadata: Optional[dict] = None,
) -> List[str]:
    """Tell both parents, in-app and by push, that a Circle call needs attention.

    Carries no words: only who, which call, and a fixed reason. While the call
    is still open the notification offers "End call now". Best-effort.
    """
    from app.services import aria_family_settings as fam_settings

    told: List[str] = []
    try:
        fam = (await db.execute(select(FamilyFile).where(FamilyFile.id == ref.family_file_id))).scalar_one()
        live = call_is_live(ref) and (mon is None or mon.status != "ended")
        child = await _child_name(db, ref.child_id)
        contact = await _contact_name(db, ref)
        if mon is not None:
            await append_event(db, mon, "parent_alert", None, {"reason": reason, "call_live": live})
        title = f"Something on {child}'s call with {contact} needs your attention"
        body = _ALERT_REASON_TEXT.get(reason, "ARIA flagged something on this call.") + (
            " You can end the call now from CommonGround." if live else " The call has ended."
        )
        meta = {
            "kind": "call_alert", "reason": reason, "call_session_id": ref.id,
            "call_kind": ref.kind, "child_id": ref.child_id, "end_call_available": live,
            **(extra_metadata or {}),
        }
        for parent_id in fam_settings.parent_ids(fam):
            if await fam_settings.notify_parent(
                db, user_id=parent_id, family_file_id=ref.family_file_id, title=title, body=body,
                action_url=f"/family-files/{ref.family_file_id}/aria?call={ref.id}",
                metadata=meta, push_tag=f"call-alert-{ref.id}", email=not live,
            ):
                told.append(parent_id)
    except Exception as exc:  # noqa: BLE001 - an alert never changes what the monitor did
        logger.warning("call monitor: parent alert failed: %s", exc)
    return told


async def alert_parents(db: AsyncSession, mon: CallMonitorSession, reason: str) -> List[str]:
    """Serious flag on a Circle call: alert both parents (once per call per 5 minutes)."""
    if mon.policy != "circle":
        return []
    try:
        ref = await find_call(db, mon.circle_call_session_id or mon.kidcoms_session_id)
        if ref is None or await _recent_alert(db, ref):
            return []
    except Exception as exc:  # noqa: BLE001
        logger.warning("call monitor: parent alert lookup failed: %s", exc)
        return []
    return await send_call_alert(db, ref, reason, mon)


async def record_child_signal(db: AsyncSession, ref: CallRef, category: str) -> int:
    """Write a child wellbeing signal (category only, never words) on the call's
    monitor record(s). Returns how many records it was written on."""
    written = 0
    for mon in await monitors_for_call(db, include_ended=False, **ref.ids()):
        _bump(mon, "child_wellbeing_signals")
        await append_event(db, mon, "child_wellbeing_signal", None, {"category": category})
        written += 1
    return written


async def end_call_by_parent(db: AsyncSession, ref: CallRef, parent_id: str) -> bool:
    """A parent pressed "End call now". Ends the call for everyone through the
    same teardown the monitor uses. Returns False if the call was already over."""
    from app.services.daily_video import daily_service

    if not call_is_live(ref):
        return False
    note = "A parent ended the call."
    mons = await monitors_for_call(db, **ref.ids())
    if mons:
        await append_event(db, mons[0], "parent_end", note, {"by": str(parent_id)})
        await end_call(db, mons[0], "ended_by_parent", note)
        return True
    try:
        if ref.kind == "circle":
            from app.services.aria_circle_monitor import aria_circle_monitor

            await aria_circle_monitor.terminate_session_for_safety(db, ref.call, note)
        else:
            ref.call.end()
            if ref.call.daily_room_name:
                await daily_service.end_session(ref.call.daily_room_name)
    except Exception as exc:  # noqa: BLE001
        logger.error("call monitor: parent end failed for %s: %s", ref.id, exc)
        room = getattr(ref.call, "daily_room_name", None)
        if room:
            await daily_service.end_session(room)
    return True
