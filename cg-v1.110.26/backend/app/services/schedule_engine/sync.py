"""Bridge between the pure generator and the database.

- `rules_from_parenting` maps the agreement builder's parenting-time data onto
  ScheduleRules (or returns None with a reason, rather than guessing).
- `materialize` writes CustodyInterval rows and dated exchange instances for a
  window, idempotently, so activation and the nightly roller can both call it.

Exchanges reuse the existing CustodyExchange / CustodyExchangeInstance tables,
so calendars, reminders, auto-close, check-ins and court exports keep working
unchanged. Each agreement gets two non-recurring "series" rows — A->B and
B->A — so every instance carries the correct direction; the legacy roller
skips them (it only rolls is_recurring=True series).
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Dict, List, Optional, Tuple

from sqlalchemy import and_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.custody_interval import CustodyInterval
from app.models.family_file import FamilyFile
from app.services.schedule_engine.generator import generate
from app.services.schedule_engine.rules import ScheduleRules

logger = logging.getLogger(__name__)

RULES_KEY = "schedule_rules_v2"
DEFAULT_TZ = "America/Los_Angeles"
HORIZON_DAYS = 84  # 12 weeks

_WEEKDAYS = {
    name: i
    for i, name in enumerate(
        ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    )
}

_PATTERN_ALIASES = {
    "week_on_week_off": "week_on_week_off",
    "alternating_weeks": "week_on_week_off",
    "alternating weeks": "week_on_week_off",
    "week on week off": "week_on_week_off",
    "7-7": "week_on_week_off",
    "2-2-3": "2-2-3",
    "2_2_3": "2-2-3",
    "2-2-5-5": "2-2-5-5",
    "2_2_5_5": "2-2-5-5",
    "5-2-2-5": "2-2-5-5",
    "3-4-4-3": "3-4-4-3",
    "3_4_4_3": "3-4-4-3",
    "every_other_weekend": "every_other_weekend",
    "every other weekend": "every_other_weekend",
    "alternating_weekends": "every_other_weekend",
    "alternating weekends": "every_other_weekend",
}

_NAMED_TIMES = {
    "after school": time(15, 0),
    "school pickup": time(15, 0),
    "noon": time(12, 0),
    "morning": time(9, 0),
    "evening": time(18, 0),
}


@dataclass
class MappingResult:
    rules: Optional[ScheduleRules]
    warnings: List[str] = field(default_factory=list)


def parse_time(value: Optional[str]) -> Tuple[time, Optional[str]]:
    """Parse '6:00 PM', '18:00', '6pm', 'after school'. Falls back to 6 PM."""
    if not value:
        return time(18, 0), "No exchange time given; using 6:00 PM."
    raw = value.strip().lower()
    if raw in _NAMED_TIMES:
        return _NAMED_TIMES[raw], None
    from dateutil import parser as dtparser

    try:
        parsed = dtparser.parse(raw, default=datetime(2000, 1, 1, 18, 0))
        return parsed.time().replace(second=0, microsecond=0), None
    except (ValueError, OverflowError):
        return time(18, 0), f"Couldn't read exchange time '{value}'; using 6:00 PM."


def _next_weekday(on_or_after: date, weekday: int) -> date:
    return on_or_after + timedelta(days=(weekday - on_or_after.weekday()) % 7)


def rules_from_parenting(parenting, tz: str, today: date) -> MappingResult:
    """Map ParentingTimeData (agreement builder) onto ScheduleRules."""
    warnings: List[str] = []
    key = (getattr(parenting, "schedule_pattern", "") or "").strip().lower()
    pattern = _PATTERN_ALIASES.get(key)
    if pattern is None:
        return MappingResult(
            None,
            [f"Schedule pattern '{parenting.schedule_pattern}' can't be generated automatically yet; "
             "add exchanges by hand or choose a standard pattern."],
        )

    ex_time, warn = parse_time(getattr(parenting, "transition_time", None))
    if warn:
        warnings.append(warn)

    day_name = (getattr(parenting, "transition_day", "") or "").strip().lower()
    primary = (getattr(parenting, "primary_residence", "") or "").strip().lower()

    if pattern == "every_other_weekend":
        # Primary parent has weekdays; the other parent has alternating weekends.
        anchor = _next_weekday(today, 4)  # Friday
        first = "B" if primary in ("parent_b", "b", "respondent") else "A"
        rules = ScheduleRules(
            pattern=pattern, anchor_date=anchor, timezone=tz, first_parent=first,
            weekend_start_time=ex_time, weekend_end_time=ex_time,
        )
        return MappingResult(rules, warnings)

    weekday = _WEEKDAYS.get(day_name)
    if weekday is None:
        weekday = 6  # Sunday
        warnings.append(f"Couldn't read transition day '{day_name or 'none'}'; using Sunday.")
    rules = ScheduleRules(
        pattern=pattern, anchor_date=_next_weekday(today, weekday), timezone=tz,
        exchange_time=ex_time,
    )
    return MappingResult(rules, warnings)


_HOLIDAY_ARRANGEMENTS = {
    "always_parent_a": "A",
    "always_parent_b": "B",
    "parent_a_even_years": "A_even_years",
    "parent_b_even_years": "A_odd_years",
    "alternate_yearly": "A_even_years",
}


def builder_holiday_rules(holidays) -> Tuple[list, List[str]]:
    """HolidayScheduleData (agreement builder) -> HolidayRules + warnings.

    Without this, holidays chosen in the builder never reached the v2
    schedule: activation skips the legacy holiday events when schedule_v2 is
    on, so the regular pattern silently ran straight through every holiday.
    """
    from app.services.schedule_engine.from_court_order import _HOLIDAYS, _time_in
    from app.services.schedule_engine.rules import HolidayRule

    rules: list = []
    warnings: List[str] = []
    for h in holidays or []:
        name = (getattr(h, "holiday_name", "") or "").strip()
        lowered = name.lower()
        if not name or "birthday" in lowered:
            continue  # birthdays stay calendar events (dates differ per child)
        fields = next((f for key, f in _HOLIDAYS if key in lowered), None)
        if fields is None:
            warnings.append(f"Holiday '{name}' needs a date set by hand; it isn't on the schedule.")
            continue
        assignment = _HOLIDAY_ARRANGEMENTS.get((getattr(h, "arrangement", "") or "").strip().lower())
        if assignment is None:
            warnings.append(f"'{name}' ({h.arrangement}) can't be scheduled automatically; add it by hand.")
            continue
        start_txt, end_txt = getattr(h, "start_time", None), getattr(h, "end_time", None)
        day_before = "before" in (start_txt or "").lower()
        rules.append(HolidayRule(
            name=name, assignment=assignment,
            start_offset_days=-1 if day_before else 0,
            duration_days=2 if day_before else 1,
            start_time=_time_in(start_txt, time(9, 0)),
            end_time=_time_in(end_txt, time(18, 0)),
            **fields,
        ))
        if (h.arrangement or "").strip().lower() == "alternate_yearly":
            warnings.append(f"'{name}' alternates yearly; parent A has it in even years.")
    return rules, warnings


async def resolve_family_timezone(db: AsyncSession, family_file: FamilyFile) -> str:
    if getattr(family_file, "timezone", None):
        return family_file.timezone
    from app.models.user import UserProfile

    tz = (
        await db.execute(
            select(UserProfile.timezone).where(UserProfile.user_id == family_file.parent_a_id)
        )
    ).scalar_one_or_none()
    return tz or DEFAULT_TZ


def local_today(tz: str) -> date:
    """Today's date in the family's zone. The server runs in UTC, so
    date.today() is already tomorrow on a US evening; regenerating from there
    left tonight on the old plan (an approved swap for tonight didn't apply)."""
    from datetime import timezone as _tz
    from zoneinfo import ZoneInfo

    return datetime.now(_tz.utc).astimezone(ZoneInfo(tz or DEFAULT_TZ)).date()


def load_rules(agreement) -> Optional[ScheduleRules]:
    data = (agreement.rules or {}).get(RULES_KEY) if agreement.rules else None
    return ScheduleRules.model_validate(data) if data else None


def store_rules(agreement, rules: ScheduleRules) -> None:
    current = dict(agreement.rules or {})
    current[RULES_KEY] = rules.model_dump(mode="json")
    agreement.rules = current  # reassign so SQLAlchemy sees the JSON change


async def _series(
    db: AsyncSession, family_file: FamilyFile, agreement, child_ids: List[str],
    created_by: str, location: Optional[str],
) -> Dict[str, CustodyExchange]:
    """The two direction-specific series rows for this agreement (created once)."""
    pa, pb = family_file.parent_a_id, family_file.parent_b_id
    existing = (
        await db.execute(
            select(CustodyExchange).where(
                CustodyExchange.agreement_id == agreement.id,
                CustodyExchange.status == "active",
                CustodyExchange.is_recurring.is_(False),
                CustodyExchange.title.like("Scheduled handoff%"),
            )
        )
    ).scalars().all()
    by_dir = {(e.from_parent_id, e.to_parent_id): e for e in existing}
    out: Dict[str, CustodyExchange] = {}
    for key, (frm, to) in {"AB": (pa, pb), "BA": (pb, pa)}.items():
        series = by_dir.get((frm, to))
        if series is None:
            series = CustodyExchange(
                id=str(uuid.uuid4()),
                family_file_id=family_file.id,
                agreement_id=agreement.id,
                created_by=created_by,
                exchange_type="both",
                title="Scheduled handoff",
                from_parent_id=frm,
                to_parent_id=to,
                child_ids=list(child_ids),
                pickup_child_ids=list(child_ids),
                dropoff_child_ids=[],
                location=location,
                scheduled_time=datetime.utcnow(),
                duration_minutes=30,
                is_recurring=False,
                status="active",
                notes_visible_to_coparent=True,
                silent_handoff_enabled=True,
            )
            db.add(series)
            await db.flush()
        out[key] = series
    return out


@dataclass
class MaterializeSummary:
    intervals: int = 0
    exchanges_created: int = 0
    exchanges_existing: int = 0
    exchanges_cancelled: int = 0


async def materialize(
    db: AsyncSession,
    family_file: FamilyFile,
    agreement,
    rules: ScheduleRules,
    child_ids: List[str],
    created_by: str,
    start: date,
    end: date,
    location: Optional[str] = None,
) -> MaterializeSummary:
    """Write intervals and exchange instances for [start, end). Idempotent."""
    from app.services.custody_exchange import CustodyExchangeService

    summary = MaterializeSummary()
    if not family_file.parent_b_id:
        return summary  # nobody to exchange with yet
    # Production sessions don't autoflush: flush the caller's pending changes
    # (e.g. a change request just approved/withdrawn) so the queries below
    # see them. Without this a swap only took effect on the NEXT rebuild.
    await db.flush()

    sched = generate(rules, start, end)
    if not sched.intervals:
        return summary
    parent_ids = {"A": family_file.parent_a_id, "B": family_file.parent_b_id}
    label_for = {v: k for k, v in parent_ids.items()}
    window_lo, window_hi = sched.intervals[0].start, sched.intervals[-1].end

    # Approved change requests (swaps) are laid over the regenerated plan, so
    # they survive every rebuild and move handoffs + intervals together.
    from app.models.schedule_change_request import ScheduleChangeRequest
    from app.services.schedule_engine.generator import apply_overrides

    approved = (
        await db.execute(
            select(ScheduleChangeRequest).where(
                ScheduleChangeRequest.family_file_id == family_file.id,
                ScheduleChangeRequest.status == "approved",
                ScheduleChangeRequest.end_at > window_lo,
                ScheduleChangeRequest.start_at < window_hi,
            )
        )
    ).scalars().all()
    overrides = [
        (r.start_at, r.end_at, label_for[r.custodial_parent_id], "swap")
        for r in approved
        if r.custodial_parent_id in label_for
    ]
    sched = apply_overrides(sched, overrides)

    # Intervals: replace the family's active plan inside the window. An
    # interval already in progress at the window start is trimmed to end
    # there (its past part stays); anything starting inside is superseded.
    overlapping = (
        await db.execute(
            select(CustodyInterval).where(
                CustodyInterval.family_file_id == family_file.id,
                CustodyInterval.status == "active",
                CustodyInterval.end_at > window_lo,
                CustodyInterval.start_at < window_hi,
            )
        )
    ).scalars().all()
    for old in overlapping:
        if old.start_at < window_lo:
            old.end_at = window_lo
        else:
            old.status = "superseded"
    for iv in sched.intervals:
        db.add(
            CustodyInterval(
                family_file_id=family_file.id,
                agreement_id=agreement.id,
                child_ids=list(child_ids),
                custodial_parent_id=parent_ids[iv.parent],
                start_at=iv.start,
                end_at=iv.end,
                source=iv.source,
            )
        )
        summary.intervals += 1

    # Exchanges: one instance per change of custody, skipping ones that exist.
    series = await _series(db, family_file, agreement, child_ids, created_by, location)
    series_ids = [s.id for s in series.values()]
    existing_rows = {
        (row.exchange_id, row.scheduled_time): row
        for row in (
            await db.execute(
                select(CustodyExchangeInstance).where(
                    and_(
                        CustodyExchangeInstance.exchange_id.in_(series_ids),
                        CustodyExchangeInstance.scheduled_time >= window_lo,
                        CustodyExchangeInstance.scheduled_time < window_hi,
                    )
                )
            )
        ).scalars().all()
    }
    # Future handoffs that the regenerated plan no longer contains (e.g. a
    # swap moved them) are cancelled; past ones are evidence and stay.
    wanted = {(series["AB" if ex.from_parent == "A" else "BA"].id, ex.at) for ex in sched.exchanges}
    now = datetime.utcnow()
    for row in (
        await db.execute(
            select(CustodyExchangeInstance).where(
                CustodyExchangeInstance.exchange_id.in_(series_ids),
                CustodyExchangeInstance.status == "scheduled",
                CustodyExchangeInstance.scheduled_time >= max(window_lo, now),
                CustodyExchangeInstance.scheduled_time < window_hi,
            )
        )
    ).scalars().all():
        if (row.exchange_id, row.scheduled_time) not in wanted:
            row.status = "cancelled"
            row.notes = "No longer needed after a schedule change"
            summary.exchanges_cancelled += 1

    for ex in sched.exchanges:
        s = series["AB" if ex.from_parent == "A" else "BA"]
        prior = existing_rows.get((s.id, ex.at))
        if prior is not None:
            # A handoff cancelled by an earlier change comes back if the plan
            # needs it again (e.g. the swap was withdrawn).
            if prior.status == "cancelled" and ex.at >= now:
                prior.status = "scheduled"
                prior.notes = None
            summary.exchanges_existing += 1
            continue
        w_start, w_end = CustodyExchangeService.calculate_exchange_window(
            ex.at, s.check_in_window_before_minutes or 30, s.check_in_window_after_minutes or 30
        )
        db.add(
            CustodyExchangeInstance(
                id=str(uuid.uuid4()),
                exchange_id=s.id,
                scheduled_time=ex.at,
                status="scheduled",
                from_parent_checked_in=False,
                to_parent_checked_in=False,
                window_start=w_start,
                window_end=w_end,
                notes=ex.source if ex.source != "base" else None,
            )
        )
        summary.exchanges_created += 1

    await db.flush()
    return summary


async def cancel_future_instances(db: AsyncSession, agreement_id: str, after: datetime) -> int:
    """When an agreement is replaced, its not-yet-happened handoffs are cancelled."""
    series_ids = [
        row[0]
        for row in (
            await db.execute(select(CustodyExchange.id).where(CustodyExchange.agreement_id == agreement_id))
        ).all()
    ]
    if not series_ids:
        return 0
    result = await db.execute(
        update(CustodyExchangeInstance)
        .where(
            CustodyExchangeInstance.exchange_id.in_(series_ids),
            CustodyExchangeInstance.status == "scheduled",
            CustodyExchangeInstance.scheduled_time > after,
        )
        .values(status="cancelled", notes="Superseded by a new agreement")
    )
    await db.execute(
        update(CustodyInterval)
        .where(
            CustodyInterval.agreement_id == agreement_id,
            CustodyInterval.status == "active",
            CustodyInterval.end_at > after,
        )
        .values(status="superseded")
    )
    return result.rowcount or 0


async def cancel_other_agreements(
    db: AsyncSession, family_file_id: str, keep_agreement_id: str, after: datetime
) -> int:
    """Cancel future handoffs from this family's other (replaced) agreements."""
    from app.models.agreement import Agreement

    others = [
        row[0]
        for row in (
            await db.execute(
                select(Agreement.id).where(
                    Agreement.family_file_id == family_file_id,
                    Agreement.id != keep_agreement_id,
                )
            )
        ).all()
    ]
    total = 0
    for agreement_id in others:
        total += await cancel_future_instances(db, agreement_id, after)
    return total
