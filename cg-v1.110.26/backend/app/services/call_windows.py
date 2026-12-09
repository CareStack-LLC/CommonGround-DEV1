"""KidSpace call windows: when the away parent and the child can call.

The parents agree, both of them, on windows such as "daily 6:30-7:30 pm,
plus anytime on the child's birthday". Who is "away" comes from the custody
calendar: the parent who does not have the child right now
(``custody_intervals``, falling back to ``custody_day_records``).

Enforcement (``check_parent_child_call``) runs on the server whenever a
parent <-> child KidSpace call is started, from either side:

* the parent who has the child right now can always call (and be called);
* if the calendar doesn't say who has the child, or the parents have no
  active window, calls are not restricted (that was the behaviour before
  windows existed; nothing is taken away until both parents agree);
* otherwise the away parent and the child can only start a call inside a
  window. Outside one, the caller is told the next call time.

The child's "I need help" signal (``POST /circle-messages/child/sos``) is a
separate path and is never checked here.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone as _tz
from typing import List, Optional, Sequence, Tuple
from zoneinfo import ZoneInfo

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.call_window import (
    GOODNIGHT_DEFAULT_MINUTES,
    GOODNIGHT_MAX_MINUTES,
    OCCASION_CHILD_BIRTHDAY,
    OCCASION_DAILY,
    RULE_ACTIVE,
    RULE_DECLINED,
    RULE_PENDING,
    RULE_RETIRED,
    CallWindowRule,
    KidSpaceCallSettings,
)
from app.models.child import Child
from app.models.custody_day_record import CustodyDayRecord, DeterminationMethod
from app.models.custody_interval import CustodyInterval
from app.models.family_file import FamilyFile

# Reasons a call is allowed / refused (stable codes for clients and tests).
ALLOWED_CUSTODIAL = "custodial_parent"
ALLOWED_NO_SCHEDULE = "no_custody_schedule"
ALLOWED_NO_RULES = "no_call_windows"
ALLOWED_IN_WINDOW = "in_call_window"
REFUSED_OUTSIDE_WINDOW = "outside_call_window"

# How far ahead to look for the next window.
_LOOKAHEAD_DAYS = 400  # covers a yearly birthday window
WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


class RuleError(ValueError):
    """A rule the parents asked for doesn't make sense."""


# ---------------------------------------------------------------------------
# Time helpers
# ---------------------------------------------------------------------------


def _parse_hhmm(value: Optional[str]) -> time:
    if not value:
        raise RuleError("A start and end time are needed.")
    try:
        hh, mm = value.split(":")
        return time(int(hh), int(mm))
    except Exception as exc:  # noqa: BLE001
        raise RuleError(f"'{value}' isn't a time like 18:30.") from exc


def _to_local(at_utc: datetime, tz: ZoneInfo) -> datetime:
    return at_utc.replace(tzinfo=_tz.utc).astimezone(tz).replace(tzinfo=None)


def _to_utc(local: datetime, tz: ZoneInfo) -> datetime:
    return local.replace(tzinfo=tz).astimezone(_tz.utc).replace(tzinfo=None)


def format_clock(local: datetime) -> str:
    """6:30 pm"""
    hour = local.hour % 12 or 12
    suffix = "am" if local.hour < 12 else "pm"
    return f"{hour}:{local.minute:02d} {suffix}"


def format_when(local: datetime, local_now: datetime) -> str:
    """'6:30 pm' today, 'tomorrow 6:30 pm', or 'Sat 6:30 pm' / 'Mar 4, 6:30 pm'."""
    clock = format_clock(local)
    days = (local.date() - local_now.date()).days
    if days == 0:
        return clock
    if days == 1:
        return f"tomorrow {clock}"
    if days < 7:
        return f"{WEEKDAYS[local.weekday()]} {clock}"
    return f"{local.strftime('%b')} {local.day}, {clock}"


def describe_rule(rule: CallWindowRule) -> str:
    """Plain words for a rule: 'Every day, 6:30 pm - 7:30 pm'."""
    if rule.occasion == OCCASION_CHILD_BIRTHDAY:
        return "Anytime on the child's birthday"
    days = sorted(set(rule.days_of_week or []))
    if not days or len(days) == 7:
        day_text = "Every day"
    elif days == [0, 1, 2, 3, 4]:
        day_text = "Weekdays"
    elif days == [5, 6]:
        day_text = "Weekends"
    else:
        day_text = ", ".join(WEEKDAYS[d] for d in days)
    start = datetime.combine(date(2000, 1, 1), _parse_hhmm(rule.start_time))
    end = datetime.combine(date(2000, 1, 1), _parse_hhmm(rule.end_time))
    return f"{day_text}, {format_clock(start)} - {format_clock(end)}"


def validate_rule_fields(
    occasion: str, days_of_week: Sequence[int], start_time: Optional[str], end_time: Optional[str]
) -> None:
    if occasion not in (OCCASION_DAILY, OCCASION_CHILD_BIRTHDAY):
        raise RuleError("Unknown kind of call window.")
    if any((not isinstance(d, int)) or d < 0 or d > 6 for d in days_of_week or []):
        raise RuleError("Days must be 0 (Monday) to 6 (Sunday).")
    if occasion == OCCASION_DAILY:
        start, end = _parse_hhmm(start_time), _parse_hhmm(end_time)
        if start == end:
            raise RuleError("The window needs a different start and end time.")


# ---------------------------------------------------------------------------
# Windows
# ---------------------------------------------------------------------------


def _birthday_in(year: int, dob: date) -> date:
    try:
        return dob.replace(year=year)
    except ValueError:  # 29 Feb outside a leap year
        return date(year, 2, 28)


def rule_windows(
    rule: CallWindowRule, local_from: datetime, local_to: datetime, child_dob: Optional[date]
) -> List[Tuple[datetime, datetime]]:
    """Local (start, end) windows of one rule overlapping [local_from, local_to)."""
    out: List[Tuple[datetime, datetime]] = []
    if rule.occasion == OCCASION_CHILD_BIRTHDAY:
        if not child_dob:
            return out
        for year in range(local_from.year - 1, local_to.year + 1):
            bday = _birthday_in(year, child_dob)
            ws = datetime.combine(bday, time(0))
            we = ws + timedelta(days=1)
            if we > local_from and ws < local_to:
                out.append((ws, we))
        return out

    start_t, end_t = _parse_hhmm(rule.start_time), _parse_hhmm(rule.end_time)
    days = set(rule.days_of_week or []) or set(range(7))
    d = local_from.date() - timedelta(days=1)  # a window from yesterday may run past midnight
    while d <= local_to.date():
        if d.weekday() in days:
            ws = datetime.combine(d, start_t)
            we = datetime.combine(d if end_t > start_t else d + timedelta(days=1), end_t)
            if we > local_from and ws < local_to:
                out.append((ws, we))
        d += timedelta(days=1)
    return out


def _in_any_window(
    rules: Sequence[CallWindowRule], local_now: datetime, child_dob: Optional[date]
) -> bool:
    for rule in rules:
        for ws, we in rule_windows(rule, local_now, local_now + timedelta(seconds=1), child_dob):
            if ws <= local_now < we:
                return True
    return False


def next_window_start(
    rules: Sequence[CallWindowRule], local_now: datetime, child_dob: Optional[date]
) -> Optional[datetime]:
    """Local start of the next window after now (None if there is none)."""
    best: Optional[datetime] = None
    # Weekly rules repeat within 8 days; birthday rules need up to a year.
    for horizon in (8, _LOOKAHEAD_DAYS):
        for rule in rules:
            for ws, _we in rule_windows(rule, local_now, local_now + timedelta(days=horizon), child_dob):
                if ws > local_now and (best is None or ws < best):
                    best = ws
        if best is not None:
            return best
    return best


# ---------------------------------------------------------------------------
# Custody: who has the child right now
# ---------------------------------------------------------------------------


async def family_timezone(db: AsyncSession, family: FamilyFile) -> ZoneInfo:
    from app.services.schedule_engine import sync as schedule_sync

    name = await schedule_sync.resolve_family_timezone(db, family)
    try:
        return ZoneInfo(name)
    except Exception:  # noqa: BLE001
        return ZoneInfo("America/Los_Angeles")


async def custodial_parent_at(
    db: AsyncSession, family: FamilyFile, child_id: str, at_utc: datetime, tz: ZoneInfo
) -> Optional[str]:
    """The parent who has this child at ``at_utc``, or None if unknown.

    A parent's manual "with me" record for today wins (it reflects what
    actually happened); then the planned custody interval; then any day record.
    """
    local_day = _to_local(at_utc, tz).date()
    day = (
        await db.execute(
            select(CustodyDayRecord).where(
                and_(
                    CustodyDayRecord.family_file_id == family.id,
                    CustodyDayRecord.child_id == child_id,
                    CustodyDayRecord.record_date == local_day,
                )
            )
        )
    ).scalars().first()
    if day and day.custodial_parent_id and day.determination_method == DeterminationMethod.MANUAL_OVERRIDE.value:
        return str(day.custodial_parent_id)

    intervals = (
        await db.execute(
            select(CustodyInterval).where(
                and_(
                    CustodyInterval.family_file_id == family.id,
                    CustodyInterval.status == "active",
                    CustodyInterval.start_at <= at_utc,
                    CustodyInterval.end_at > at_utc,
                )
            )
        )
    ).scalars().all()
    for iv in intervals:
        if not iv.child_ids or child_id in (iv.child_ids or []):
            return str(iv.custodial_parent_id)

    if day and day.custodial_parent_id:
        return str(day.custodial_parent_id)
    return None


# ---------------------------------------------------------------------------
# Decision
# ---------------------------------------------------------------------------


@dataclass
class CallDecision:
    allowed: bool
    reason: str
    parent_id: str
    custodial_parent_id: Optional[str] = None
    next_window_at: Optional[datetime] = None  # naive UTC
    next_window_label: Optional[str] = None    # "6:30 pm", "tomorrow 6:30 pm"

    def child_message(self) -> str:
        if self.allowed:
            return "It's call time."
        if self.next_window_label:
            return f"It's not call time right now. Next call time: {self.next_window_label}"
        return "It's not call time right now."

    def parent_message(self, child_name: str) -> str:
        if self.allowed:
            return f"You can call {child_name} now."
        if self.next_window_label:
            return (
                f"Calls with {child_name} follow the call times you and the other parent "
                f"agreed. Next call time: {self.next_window_label}."
            )
        return f"Calls with {child_name} follow the call times you and the other parent agreed."

    def as_detail(self, *, for_child: bool, child_name: str) -> dict:
        return {
            "code": REFUSED_OUTSIDE_WINDOW,
            "message": self.child_message() if for_child else self.parent_message(child_name),
            "next_window_at": (self.next_window_at.isoformat() + "Z") if self.next_window_at else None,
            "next_window_label": self.next_window_label,
        }


async def active_rules(db: AsyncSession, family_file_id: str) -> List[CallWindowRule]:
    return list(
        (
            await db.execute(
                select(CallWindowRule).where(
                    and_(
                        CallWindowRule.family_file_id == family_file_id,
                        CallWindowRule.status == RULE_ACTIVE,
                    )
                )
            )
        ).scalars().all()
    )


async def check_parent_child_call(
    db: AsyncSession,
    family: FamilyFile,
    child: Child,
    parent_id: str,
    now: Optional[datetime] = None,
) -> CallDecision:
    """May ``parent_id`` and ``child`` start a call right now?"""
    now = now or datetime.utcnow()
    parent_id = str(parent_id)
    tz = await family_timezone(db, family)
    custodial = await custodial_parent_at(db, family, str(child.id), now, tz)

    if custodial is not None and custodial == parent_id:
        return CallDecision(True, ALLOWED_CUSTODIAL, parent_id, custodial)
    if custodial is None:
        return CallDecision(True, ALLOWED_NO_SCHEDULE, parent_id, None)

    rules = await active_rules(db, str(family.id))
    if not rules:
        return CallDecision(True, ALLOWED_NO_RULES, parent_id, custodial)

    local_now = _to_local(now, tz)
    dob = getattr(child, "date_of_birth", None)
    if _in_any_window(rules, local_now, dob):
        return CallDecision(True, ALLOWED_IN_WINDOW, parent_id, custodial)

    nxt = next_window_start(rules, local_now, dob)
    return CallDecision(
        False,
        REFUSED_OUTSIDE_WINDOW,
        parent_id,
        custodial,
        next_window_at=_to_utc(nxt, tz) if nxt else None,
        next_window_label=format_when(nxt, local_now) if nxt else None,
    )


# ---------------------------------------------------------------------------
# Two-parent approval
# ---------------------------------------------------------------------------


def parent_slot(family: FamilyFile, user_id: str) -> str:
    if str(family.parent_a_id) == str(user_id):
        return "a"
    if family.parent_b_id and str(family.parent_b_id) == str(user_id):
        return "b"
    raise PermissionError("Not a parent on this family file")


def _both_approved(family: FamilyFile, rule: CallWindowRule) -> bool:
    if not family.parent_b_id:  # one-parent family file: one approval is both
        return rule.approved_by_parent_a_at is not None or rule.approved_by_parent_b_at is not None
    return rule.approved_by_parent_a_at is not None and rule.approved_by_parent_b_at is not None


def propose_rule(
    family: FamilyFile,
    user_id: str,
    *,
    occasion: str,
    days_of_week: Sequence[int],
    start_time: Optional[str],
    end_time: Optional[str],
    label: Optional[str],
    now: Optional[datetime] = None,
) -> CallWindowRule:
    now = now or datetime.utcnow()
    slot = parent_slot(family, user_id)
    validate_rule_fields(occasion, days_of_week, start_time, end_time)
    rule = CallWindowRule(
        family_file_id=str(family.id),
        occasion=occasion,
        days_of_week=sorted(set(days_of_week or [])),
        start_time=start_time if occasion == OCCASION_DAILY else None,
        end_time=end_time if occasion == OCCASION_DAILY else None,
        label=(label or "").strip()[:120] or None,
        status=RULE_PENDING,
        proposed_by=str(user_id),
    )
    if slot == "a":
        rule.approved_by_parent_a_at = now
    else:
        rule.approved_by_parent_b_at = now
    if _both_approved(family, rule):
        rule.status = RULE_ACTIVE
        rule.activated_at = now
    return rule


def approve_rule(family: FamilyFile, rule: CallWindowRule, user_id: str, now: Optional[datetime] = None) -> None:
    now = now or datetime.utcnow()
    if rule.status != RULE_PENDING:
        raise RuleError("This call window isn't waiting for approval.")
    slot = parent_slot(family, user_id)
    if slot == "a":
        rule.approved_by_parent_a_at = rule.approved_by_parent_a_at or now
    else:
        rule.approved_by_parent_b_at = rule.approved_by_parent_b_at or now
    if _both_approved(family, rule):
        rule.status = RULE_ACTIVE
        rule.activated_at = now


def decline_rule(family: FamilyFile, rule: CallWindowRule, user_id: str, now: Optional[datetime] = None) -> None:
    parent_slot(family, user_id)
    if rule.status != RULE_PENDING:
        raise RuleError("This call window isn't waiting for approval.")
    rule.status = RULE_DECLINED
    rule.declined_by = str(user_id)
    rule.declined_at = now or datetime.utcnow()


def request_retire(family: FamilyFile, rule: CallWindowRule, user_id: str, now: Optional[datetime] = None) -> None:
    """Ending an active window also needs both parents: the first asks, the other confirms."""
    now = now or datetime.utcnow()
    parent_slot(family, user_id)
    if rule.status != RULE_ACTIVE:
        raise RuleError("Only an agreed call window can be ended.")
    if not family.parent_b_id or (
        rule.retire_requested_by and str(rule.retire_requested_by) != str(user_id)
    ):
        rule.status = RULE_RETIRED
        rule.retired_at = now
        return
    rule.retire_requested_by = str(user_id)
    rule.retire_requested_at = now


def cancel_retire(family: FamilyFile, rule: CallWindowRule, user_id: str) -> None:
    parent_slot(family, user_id)
    rule.retire_requested_by = None
    rule.retire_requested_at = None


# ---------------------------------------------------------------------------
# Goodnight settings
# ---------------------------------------------------------------------------


async def get_call_settings(db: AsyncSession, family_file_id: str) -> KidSpaceCallSettings:
    row = (
        await db.execute(
            select(KidSpaceCallSettings).where(KidSpaceCallSettings.family_file_id == family_file_id)
        )
    ).scalar_one_or_none()
    if row is None:
        row = KidSpaceCallSettings(family_file_id=family_file_id, goodnight_minutes=GOODNIGHT_DEFAULT_MINUTES)
        db.add(row)
        await db.flush()
    return row


def clamp_goodnight_minutes(value: int) -> int:
    return max(1, min(GOODNIGHT_MAX_MINUTES, int(value)))


__all__ = [
    "ALLOWED_CUSTODIAL", "ALLOWED_IN_WINDOW", "ALLOWED_NO_RULES", "ALLOWED_NO_SCHEDULE",
    "REFUSED_OUTSIDE_WINDOW", "RULE_ACTIVE", "RULE_DECLINED", "RULE_PENDING", "RULE_RETIRED",
    "CallDecision", "RuleError", "check_parent_child_call", "custodial_parent_at",
    "describe_rule", "propose_rule", "approve_rule", "decline_rule", "request_retire",
    "cancel_retire", "get_call_settings", "clamp_goodnight_minutes", "next_window_start",
    "goodnight_content", "goodnight_deadline", "end_goodnight_call",
    "enforce_goodnight_deadline", "end_due_goodnight_calls",
]


# ---------------------------------------------------------------------------
# Goodnight calls
# ---------------------------------------------------------------------------

# Calm games a Goodnight call may open into (ids match the frontend arcade).
GOODNIGHT_GAMES = {"memory-game": "Memory match", "drawing-pad": "Drawing pad"}


async def goodnight_content(
    db: AsyncSession, kind: Optional[str], content_id: Optional[str]
) -> Tuple[str, Optional[str], Optional[str]]:
    """(kind, id, title) for the opening activity. A book must be a library
    title; the playback grant still checks approval, age band and the child's
    limits when the story is opened. Unknown content: no preselection."""
    kind = (kind or "story").lower()
    if kind == "game":
        if content_id in GOODNIGHT_GAMES:
            return "game", content_id, GOODNIGHT_GAMES[content_id]
        return "game", "memory-game", GOODNIGHT_GAMES["memory-game"]
    if content_id:
        from app.models.kidspace_media import KidSpaceBook

        book = (
            await db.execute(select(KidSpaceBook).where(KidSpaceBook.id == content_id))
        ).scalar_one_or_none()
        if book is not None:
            return "story", str(book.id), (book.title or "")[:200] or None
    return "story", None, None


def goodnight_deadline(started_at: datetime, minutes: int) -> datetime:
    """When the server ends the call: the timer plus the goodbye minute,
    counted from when the call connected (``started_at``)."""
    from app.models.call_window import GOODNIGHT_GOODBYE_SECONDS

    return started_at + timedelta(minutes=minutes, seconds=GOODNIGHT_GOODBYE_SECONDS)


# How long a Goodnight call may ring before it is answered. Until then the
# deadline is an upper bound (ring + timer + goodbye); once the call connects
# it is recomputed from started_at.
GOODNIGHT_RING_MINUTES = 3


def goodnight_unanswered_deadline(created_at: datetime, minutes: int) -> datetime:
    return goodnight_deadline(created_at + timedelta(minutes=GOODNIGHT_RING_MINUTES), minutes)


def goodnight_room_minutes(minutes: int) -> int:
    """Room / caller-token life: ring allowance + timer + goodbye minute."""
    return GOODNIGHT_RING_MINUTES + minutes + 1


def sync_goodnight_deadline(gn, session) -> None:
    """Once the call has connected, the timer runs from started_at."""
    if session is not None and session.started_at is not None:
        gn.ends_at = goodnight_deadline(session.started_at, gn.minutes)


async def goodnight_token_minutes(db: AsyncSession, session, now: Optional[datetime] = None) -> Optional[int]:
    """Token life for someone joining a Goodnight call (None if it isn't one):
    it expires, and ejects them, when the call's deadline passes."""
    import math

    from app.models.call_window import GoodnightCall

    gn = (
        await db.execute(select(GoodnightCall).where(GoodnightCall.session_id == session.id))
    ).scalar_one_or_none()
    if gn is None:
        return None
    sync_goodnight_deadline(gn, session)
    now = now or datetime.utcnow()
    return max(1, math.ceil((gn.ends_at - now).total_seconds() / 60))


async def end_goodnight_call(db: AsyncSession, gn, *, reason: str, now: Optional[datetime] = None) -> bool:
    """End the call behind a Goodnight row: mark the session finished and
    delete the Daily room (which removes everyone still in it)."""
    from app.models.kidcoms import KidComsSession, SessionStatus
    from app.services.daily_video import daily_service

    now = now or datetime.utcnow()
    if gn.ended_at is not None:
        return False
    gn.ended_at = now
    gn.ended_reason = reason
    session = (
        await db.execute(select(KidComsSession).where(KidComsSession.id == gn.session_id))
    ).scalar_one_or_none()
    if session is not None and session.status not in (
        SessionStatus.COMPLETED.value, SessionStatus.CANCELLED.value,
        SessionStatus.REJECTED.value, SessionStatus.MISSED.value,
    ):
        if session.started_at is None:
            session.status = SessionStatus.MISSED.value
        else:
            session.status = SessionStatus.COMPLETED.value
            session.duration_seconds = int((now - session.started_at).total_seconds())
        session.ended_at = now
        if session.daily_room_name:
            try:
                await daily_service.delete_room(session.daily_room_name)
            except Exception:  # noqa: BLE001 — the room also expires on its own
                pass
    return True


async def session_of(db: AsyncSession, gn):
    from app.models.kidcoms import KidComsSession

    return (
        await db.execute(select(KidComsSession).where(KidComsSession.id == gn.session_id))
    ).scalar_one_or_none()


async def enforce_goodnight_deadline(db: AsyncSession, gn, now: Optional[datetime] = None) -> bool:
    now = now or datetime.utcnow()
    if gn.ended_at is None:
        sync_goodnight_deadline(gn, await session_of(db, gn))
    if gn.ended_at is None and now >= gn.ends_at:
        return await end_goodnight_call(db, gn, reason="time_for_bed", now=now)
    return False


async def end_due_goodnight_calls(db: AsyncSession, now: Optional[datetime] = None) -> int:
    """Sweep: end every Goodnight call past its deadline. Returns how many."""
    from app.models.call_window import GoodnightCall

    now = now or datetime.utcnow()
    open_calls = (
        await db.execute(select(GoodnightCall).where(GoodnightCall.ended_at.is_(None)))
    ).scalars().all()
    n = 0
    for gn in open_calls:
        if await enforce_goodnight_deadline(db, gn, now=now):
            n += 1
    if open_calls:
        await db.commit()
    return n


GOODNIGHT_RETENTION_DAYS = 90  # docs/legal/DATA_RETENTION_POLICY.md (usage level)


async def purge_old_goodnight_calls(
    db: AsyncSession, now: Optional[datetime] = None, dry_run: bool = False,
    held_family_ids: Optional[set] = None,
) -> int:
    """Delete Goodnight details older than the retention period.

    Skips calls on hold: the session's own legal_hold flag, or its family in
    ``held_family_ids`` (the legal-hold register)."""
    from sqlalchemy import delete

    from app.models.call_window import GoodnightCall
    from app.models.kidcoms import KidComsSession

    cutoff = (now or datetime.utcnow()) - timedelta(days=GOODNIGHT_RETENTION_DAYS)
    held_cond = KidComsSession.legal_hold.is_(True)
    if held_family_ids:
        held_cond = held_cond | KidComsSession.family_file_id.in_(list(held_family_ids))
    held = select(KidComsSession.id).where(held_cond)
    ids = list((await db.execute(
        select(GoodnightCall.id).where(
            GoodnightCall.created_at < cutoff, GoodnightCall.session_id.not_in(held)
        )
    )).scalars().all())
    if ids and not dry_run:
        await db.execute(delete(GoodnightCall).where(GoodnightCall.id.in_(ids)))
        await db.commit()
    return len(ids)
