"""Weekly ARIA digest for each parent: counts and categories only.

Sent Sunday 6pm in the family's time zone, to each parent who has the digest
on (their own setting). It says how many calls and messages there were, what
ARIA flagged by category, any paused or ended calls and any child wellbeing
signals. It never contains words, transcripts or message text, and it never
compares the parents: there is no per-parent breakdown, and both parents get
the same family totals.

In-app notification always; email when the parent allows it (the email service
itself respects ``EMAIL_ENABLED``).
"""

from __future__ import annotations

import logging
from collections import Counter
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.call_monitor import CallMonitorEvent, CallMonitorSession
from app.models.family_aria_settings import FamilyAriaSettings
from app.models.family_file import FamilyFile
from app.models.notification import Notification
from app.services import aria_family_settings as fam_settings

logger = logging.getLogger(__name__)

SEND_WEEKDAY = 6  # Sunday (Python weekday)
SEND_HOUR = 18    # 6pm local
WINDOW = timedelta(days=7)

ENDED_OUTCOMES = ("ended_for_violation", "ended_no_monitoring", "ended_no_enforcement", "ended_by_parent")

WELLBEING_LABELS = {
    "distress": "sounding scared or upset",
    "hurt": "saying someone hurt them",
    "secrecy": "being asked to keep a secret",
    "help": "asking for help or to be picked up",
}


def _tz(fam: FamilyFile) -> ZoneInfo:
    from app.utils.timezone import DEFAULT_TIMEZONE

    try:
        return ZoneInfo(fam.timezone or DEFAULT_TIMEZONE)
    except Exception:  # noqa: BLE001
        return ZoneInfo(DEFAULT_TIMEZONE)


def iso_week(local: datetime) -> str:
    year, week, _ = local.isocalendar()
    return f"{year}-W{week:02d}"


def is_due(fam: FamilyFile, now_utc: datetime) -> Optional[str]:
    """The ISO week to send for, if it's Sunday 6pm or later (same day) locally."""
    local = now_utc.replace(tzinfo=ZoneInfo("UTC")).astimezone(_tz(fam))
    if local.weekday() == SEND_WEEKDAY and local.hour >= SEND_HOUR:
        return iso_week(local)
    return None


# ---------------------------------------------------------------------------
# Counting
# ---------------------------------------------------------------------------

async def _count(db: AsyncSession, stmt) -> int:
    return int((await db.execute(stmt)).scalar() or 0)


async def build_digest(
    db: AsyncSession, fam: FamilyFile, user_id: str, now: Optional[datetime] = None
) -> Dict[str, Any]:
    """Family totals for the last 7 days. Numbers and category labels only."""
    from app.models.circle_call import CircleCallSession
    from app.models.circle_message import ChatSafetyEvent, CircleMessage
    from app.models.kidcoms import KidComsSession
    from app.models.parent_child_message import ParentChildMessage
    from app.services.call_monitor import POLICIES
    from app.services.child_chat_guard import category_label

    now = now or datetime.utcnow()
    since = now - WINDOW
    fid = str(fam.id)

    calls: List[tuple] = []
    for model in (CircleCallSession, KidComsSession):
        rows = (await db.execute(
            select(model.started_at, model.ended_at).where(
                model.family_file_id == fid, model.started_at.is_not(None),
                model.started_at >= since, model.started_at < now,
            )
        )).all()
        calls.extend(rows)
    minutes = 0
    for started, ended in calls:
        if started and ended and ended > started:
            minutes += int((ended - started).total_seconds() // 60)

    messages = await _count(db, select(func.count(CircleMessage.id)).where(
        CircleMessage.family_file_id == fid, CircleMessage.sent_at >= since, CircleMessage.sent_at < now))
    messages += await _count(db, select(func.count(ParentChildMessage.id)).where(
        ParentChildMessage.family_file_id == fid, ParentChildMessage.created_at >= since,
        ParentChildMessage.created_at < now))

    flags: Counter = Counter()
    events = (await db.execute(
        select(CallMonitorEvent.kind, CallMonitorEvent.data, CallMonitorSession.policy)
        .join(CallMonitorSession, CallMonitorSession.id == CallMonitorEvent.session_id)
        .where(CallMonitorSession.family_file_id == fid, CallMonitorEvent.at >= since,
               CallMonitorEvent.at < now, CallMonitorEvent.kind.in_(["flag", "pause"]))
    )).all()
    paused = 0
    for kind, data, policy in events:
        data = data or {}
        if kind == "flag":
            cat = data.get("category")
            labels = POLICIES[policy].labels if policy in POLICIES else {}
            flags[f"Calls: {labels.get(cat, 'the call guidelines')}"] += 1
        elif kind == "pause" and data.get("kind") == "violation":
            paused += 1

    chat_cats = (await db.execute(
        select(ChatSafetyEvent.category).where(
            ChatSafetyEvent.family_file_id == fid, ChatSafetyEvent.created_at >= since,
            ChatSafetyEvent.created_at < now)
    )).scalars().all()
    for cat in chat_cats:
        flags[f"Messages: {category_label(cat)}"] += 1

    ended = await _count(db, select(func.count(CallMonitorSession.id)).where(
        CallMonitorSession.family_file_id == fid, CallMonitorSession.ended_at >= since,
        CallMonitorSession.ended_at < now, CallMonitorSession.outcome.in_(ENDED_OUTCOMES)))

    # Child wellbeing signals: from this parent's own notifications (each signal
    # notifies both parents once, so both get the same number).
    signals: Counter = Counter()
    notes = (await db.execute(
        select(Notification.metadata_json).where(
            Notification.user_id == str(user_id), Notification.family_file_id == fid,
            Notification.created_at >= since, Notification.created_at < now)
    )).scalars().all()
    for meta in notes:
        meta = meta or {}
        if meta.get("signal") == "child_wellbeing_signal" and meta.get("category"):
            signals[WELLBEING_LABELS.get(meta["category"], "a safety signal")] += 1

    return {
        "family_file_id": fid,
        "week_ending": now.date().isoformat(),
        "calls": len(calls),
        "call_minutes": minutes,
        "messages": messages,
        "flags_by_category": dict(sorted(flags.items())),
        "paused_calls": paused,
        "ended_calls": ended,
        "child_wellbeing_signals": dict(sorted(signals.items())),
    }


def is_quiet(d: Dict[str, Any]) -> bool:
    return not any([d["calls"], d["messages"], d["flags_by_category"], d["paused_calls"],
                    d["ended_calls"], d["child_wellbeing_signals"]])


def _n(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def digest_text(d: Dict[str, Any], family_title: str) -> tuple[str, str]:
    """Calm, neutral copy. Counts and categories only."""
    lines = [
        f"Here is this week's summary for {family_title}.",
        f"Calls: {_n(d['calls'], 'call', 'calls')}, about {_n(d['call_minutes'], 'minute', 'minutes')} in all.",
        f"Messages: {_n(d['messages'], 'message', 'messages')}.",
    ]
    if d["flags_by_category"]:
        total = sum(d["flags_by_category"].values())
        lines.append(f"ARIA flagged {_n(total, 'moment', 'moments')}:")
        lines += [f"- {label}: {count}" for label, count in d["flags_by_category"].items()]
    else:
        lines.append("ARIA didn't flag anything this week.")
    if d["paused_calls"] or d["ended_calls"]:
        lines.append(
            f"Calls paused by ARIA: {d['paused_calls']}. Calls ended early: {d['ended_calls']}."
        )
    if d["child_wellbeing_signals"]:
        lines.append("Child wellbeing signals:")
        lines += [f"- {label}: {count}" for label, count in d["child_wellbeing_signals"].items()]
    lines.append("Details are in CommonGround. You can turn this summary off in ARIA settings.")
    return "Your weekly ARIA summary", "\n".join(lines)


# ---------------------------------------------------------------------------
# Sending
# ---------------------------------------------------------------------------

async def send_digest(
    db: AsyncSession, fam: FamilyFile, user_id: str, week: str, now: Optional[datetime] = None
) -> bool:
    """Send one parent's digest for ``week`` (once). Returns True if sent."""
    row = (await fam_settings.rows_for_family(db, fam.id)).get(str(user_id))
    if row is not None and (not row.weekly_digest or row.last_digest_week == week):
        return False
    if row is None:
        row = FamilyAriaSettings(family_file_id=str(fam.id), user_id=str(user_id), **fam_settings.DEFAULTS)
        db.add(row)
    row.last_digest_week = week
    await db.flush()

    d = await build_digest(db, fam, user_id, now)
    if is_quiet(d):
        await db.commit()
        return False
    title, body = digest_text(d, fam.title or "your family")
    await fam_settings.notify_parent(
        db, user_id=str(user_id), family_file_id=str(fam.id), title=title, body=body,
        action_url=f"/family-files/{fam.id}/aria",
        metadata={"kind": "weekly_digest", "week": week, "cta_text": "Open ARIA settings"},
        notification_type="other", push=False,
    )
    await db.commit()
    return True


async def send_due_digests(db: AsyncSession, now: Optional[datetime] = None) -> int:
    """Scheduler entry point (hourly): every family where it's Sunday 6pm-midnight."""
    now = now or datetime.utcnow()
    sent = 0
    fams = (await db.execute(select(FamilyFile).where(FamilyFile.status == "active"))).scalars().all()
    for fam in fams:
        week = is_due(fam, now)
        if not week:
            continue
        for parent_id in fam_settings.parent_ids(fam):
            try:
                if await send_digest(db, fam, parent_id, week, now):
                    sent += 1
            except Exception as exc:  # noqa: BLE001 - one family never stops the rest
                logger.exception("aria digest failed for family %s: %s", fam.id, exc)
                await db.rollback()
    return sent
