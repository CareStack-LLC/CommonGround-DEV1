"""Switch an existing (v1) family over to the schedule engine, safely.

Families created before schedule_v2 became the default have v1 data only:
an active agreement whose activation made legacy recurring CustodyExchange
series (+ instances), or recurring handoffs a parent typed in by hand, and no
ScheduleRules. With the flag on, their custody tracker and swaps would have
nothing to work from. `ensure_v2_schedule` derives ScheduleRules:

  1. from the active agreement's parenting-time section, anchored on the day
     the legacy handoffs started (not "today": that would move every handoff),
     with the builder holidays; else
  2. from the family's recurring handoffs, when they form a clean repeating
     two-week rotation (same time of day, directions alternating).

and then, in one transaction:
  * stores the rules (on the agreement, or on the family when there is none);
  * writes the plan (custody intervals) back to when the legacy handoffs
    started, so tracker history isn't blank, but creates NO past handoffs -
    completed / missed legacy handoffs stay exactly as they are (evidence);
  * stops the legacy series it replaces (recurrence ends now; their future,
    untouched instances are cancelled) and creates the v2 handoffs from now,
    so nothing is duplicated;
  * cancels future agreement-derived legacy exchange *events* (the v2
    handoffs replace them) and moves future legacy holiday events onto the
    real date (Easter, Thanksgiving, ...).

Idempotent: a family that already has rules is left alone; the outcome is
recorded in FamilyFile.smart_config["schedule_v2_backfill"], so a family that
can't be derived isn't retried on every page load (the script can force it).
Runs lazily on first v2 access, from the nightly roller, and from
scripts/backfill_schedule_v2.py (dry run by default).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import List, Optional, Tuple
from zoneinfo import ZoneInfo

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.family_file import FamilyFile
from app.services.schedule_engine import sync as schedule_sync
from app.services.schedule_engine.rules import PATTERN_CYCLES, ScheduleRules

logger = logging.getLogger(__name__)

MARKER = "schedule_v2_backfill"
HISTORY_DAYS = 400  # how far back the plan is written for the tracker


@dataclass
class BackfillResult:
    family_file_id: str
    status: str  # already | backfilled | would_backfill | skipped
    source: str = ""  # agreement | recurring_exchanges
    reason: str = ""
    rules: Optional[ScheduleRules] = None
    history_from: Optional[date] = None
    legacy_series_stopped: int = 0
    legacy_instances_cancelled: int = 0
    legacy_events_cancelled: int = 0
    holiday_events_redated: int = 0
    handoffs_created: int = 0
    intervals_written: int = 0
    warnings: List[str] = field(default_factory=list)

    def line(self) -> str:
        r = self.rules
        desc = (f"{r.pattern} anchor={r.anchor_date} at {r.exchange_time:%H:%M} {r.timezone}"
                f"{' first=' + r.first_parent if r.first_parent != 'A' else ''}"
                f"{' holidays=' + str(len(r.holidays)) if r.holidays else ''}") if r else ""
        return (f"{self.family_file_id} {self.status:<15} {self.source:<19} {desc} "
                f"history_from={self.history_from or '-'} stop_series={self.legacy_series_stopped} "
                f"cancel_instances={self.legacy_instances_cancelled} cancel_events={self.legacy_events_cancelled} "
                f"redate_holidays={self.holiday_events_redated} new_handoffs={self.handoffs_created}"
                + (f" reason={self.reason}" if self.reason else "")
                + (f" warnings={self.warnings}" if self.warnings else ""))


def _local(dt_utc: datetime, tz: str) -> datetime:
    from datetime import timezone as _tz

    return dt_utc.replace(tzinfo=_tz.utc).astimezone(ZoneInfo(tz)).replace(tzinfo=None)


async def _active_agreement(db: AsyncSession, fam: FamilyFile):
    from app.models.agreement import Agreement

    return (
        await db.execute(
            select(Agreement)
            .where(Agreement.family_file_id == fam.id, Agreement.status == "active")
            .order_by(Agreement.effective_date.desc().nullslast())
        )
    ).scalars().first()


async def _recurring_series(db: AsyncSession, fam: FamilyFile, agreement_id: Optional[str]) -> List[CustodyExchange]:
    q = select(CustodyExchange).where(
        CustodyExchange.family_file_id == fam.id,
        CustodyExchange.status == "active",
        CustodyExchange.is_recurring.is_(True),
    )
    if agreement_id is not None:
        q = q.where(CustodyExchange.agreement_id == agreement_id)
    return list((await db.execute(q)).scalars().all())


async def _from_agreement(db, fam, agreement, tz) -> Tuple[Optional[ScheduleRules], List[CustodyExchange], List[str]]:
    from app.services.agreement_activation import AgreementActivationService

    svc = AgreementActivationService(db)
    parenting = await svc._extract_parenting_time(agreement)
    if parenting is None:
        return None, [], ["the agreement has no parenting-time schedule"]
    series = await _recurring_series(db, fam, agreement.id)
    # Anchor where the family's handoffs actually happen: the legacy series'
    # own occurrences (day + local time), not "today" or the builder text -
    # legacy activation could differ from both (week-on/week-off always handed
    # off on Sundays; "after school" was 3:30 there, 3:00 in the engine).
    from app.services.custody_exchange import recurrence_occurrences

    occ = sorted(
        at
        for s in series
        for at in recurrence_occurrences(s.scheduled_time, s.recurrence_pattern, s.recurrence_days,
                                         s.recurrence_exceptions, tz, s.scheduled_time,
                                         s.scheduled_time + timedelta(days=42))
    )
    if occ:
        first_local = _local(occ[0], tz)
        first = first_local.date()
        update = {"transition_time": first_local.strftime("%H:%M")}
        key = schedule_sync._PATTERN_ALIASES.get((parenting.schedule_pattern or "").strip().lower())
        if key == "week_on_week_off":
            update["transition_day"] = first_local.strftime("%A")
        elif key == "2-2-3":
            update["transition_day"] = "Monday"  # legacy: Mon / Wed / Fri
        parenting = parenting.model_copy(update=update)
    elif agreement.effective_date:
        first = _local(agreement.effective_date, tz).date()
    else:
        first = schedule_sync.local_today(tz)
    mapping = schedule_sync.rules_from_parenting(parenting, tz, first)
    if mapping.rules is None:
        return None, series, mapping.warnings
    rules = mapping.rules
    hol, hol_warn = schedule_sync.builder_holiday_rules(await svc._extract_holiday_schedule(agreement))
    if hol:
        rules = rules.model_copy(update={"holidays": hol})
    return rules, series, mapping.warnings + hol_warn


async def _from_recurring(db, fam, tz, now) -> Tuple[Optional[ScheduleRules], List[CustodyExchange], List[str]]:
    """A two-week rotation from the family's own recurring handoffs, if clean."""
    from app.services.custody_exchange import recurrence_occurrences

    series = [
        s for s in await _recurring_series(db, fam, None)
        if s.from_parent_id and s.to_parent_id and s.from_parent_id != s.to_parent_id
        and {s.from_parent_id, s.to_parent_id} == {fam.parent_a_id, fam.parent_b_id}
    ]
    if not series:
        return None, [], ["no schedule: no active agreement and no recurring handoffs between the parents"]
    if any((s.recurrence_pattern or "weekly").lower() == "monthly" for s in series):
        return None, series, ["a monthly recurring handoff can't be turned into a rotation"]
    occ = []
    for s in series:
        for at in recurrence_occurrences(s.scheduled_time, s.recurrence_pattern, s.recurrence_days,
                                         s.recurrence_exceptions, tz, now, now + timedelta(days=42)):
            occ.append((at, s.from_parent_id, s.to_parent_id))
    occ.sort()
    if len(occ) < 2:
        return None, series, ["too few recurring handoffs to see a rotation"]
    times = {_local(at, tz).time() for at, _, _ in occ}
    if len(times) != 1:
        return None, series, ["recurring handoffs are at different times of day"]
    if any(a[2] != b[1] for a, b in zip(occ, occ[1:])):
        return None, series, ["recurring handoffs don't alternate between the parents"]
    ex_time = times.pop()
    anchor = _local(occ[0][0], tz).date()
    label = {fam.parent_a_id: "A", fam.parent_b_id: "B"}
    by_day = {_local(at, tz).date(): label[to] for at, _, to in occ}
    days, holder = [], label[occ[0][2]]
    for k in range(28):
        holder = by_day.get(anchor + timedelta(days=k), holder)
        days.append(holder)
    cycle = days[:14]
    if days[14:] != cycle:
        return None, series, ["recurring handoffs don't repeat every two weeks"]
    named = next((n for n, c in PATTERN_CYCLES.items() if c == cycle), None)
    flipped = ["B" if p == "A" else "A" for p in cycle]
    named_b = next((n for n, c in PATTERN_CYCLES.items() if c == flipped), None)
    if named:
        rules = ScheduleRules(pattern=named, anchor_date=anchor, timezone=tz, exchange_time=ex_time)
    elif named_b:
        rules = ScheduleRules(pattern=named_b, anchor_date=anchor, timezone=tz, exchange_time=ex_time,
                              first_parent="B")
    else:
        rules = ScheduleRules(pattern="custom", anchor_date=anchor, timezone=tz, exchange_time=ex_time,
                              custom_cycle=cycle)
    return rules, series, []


def _mark(fam: FamilyFile, result: BackfillResult) -> None:
    cfg = dict(fam.smart_config or {})
    cfg[MARKER] = {"status": result.status, "source": result.source, "reason": result.reason,
                   "at": datetime.utcnow().isoformat(timespec="seconds")}
    fam.smart_config = cfg


async def ensure_v2_schedule(
    db: AsyncSession, fam: FamilyFile, *, dry_run: bool = False, force: bool = False,
) -> BackfillResult:
    """Derive + materialize v2 rules for a v1 family. Never commits."""
    res = BackfillResult(fam.id, "skipped")
    agreement = await _active_agreement(db, fam)
    if (agreement is not None and schedule_sync.load_rules(agreement) is not None) or \
            schedule_sync.load_family_rules(fam) is not None:
        res.status = "already"
        if not dry_run and not (fam.smart_config or {}).get(MARKER):
            _mark(fam, res)
        return res
    marker = (fam.smart_config or {}).get(MARKER) or {}
    if marker.get("status") == "skipped" and not force:
        res.reason = marker.get("reason", "")
        return res
    if not fam.parent_b_id:
        res.reason = "the other parent hasn't joined"
        return res

    tz = await schedule_sync.resolve_family_timezone(db, fam)
    now = datetime.utcnow()
    rules, series, warnings = None, [], []
    if agreement is not None:
        rules, series, warnings = await _from_agreement(db, fam, agreement, tz)
        res.source = "agreement"
    if rules is None:
        rules2, series2, warnings2 = await _from_recurring(db, fam, tz, now)
        if rules2 is not None:
            rules, series, warnings, agreement = rules2, series2, warnings2, None
            res.source = "recurring_exchanges"
        else:
            warnings += warnings2
    res.rules, res.warnings = rules, warnings
    if rules is None:
        res.reason = "; ".join(warnings) or "nothing to derive from"
        if not dry_run:
            _mark(fam, res)
        return res

    today = schedule_sync.local_today(tz)
    started = [s.scheduled_time for s in series]
    if agreement is not None and agreement.effective_date:
        started.append(agreement.effective_date)
    first = _local(min(started), tz).date() if started else today
    res.history_from = max(min(first, today), today - timedelta(days=HISTORY_DAYS))

    from app.models.schedule import ScheduleEvent

    future_events = []
    holiday_events = []
    if agreement is not None:
        future_events = list((await db.execute(
            select(ScheduleEvent).where(
                ScheduleEvent.agreement_id == agreement.id,
                ScheduleEvent.is_agreement_derived.is_(True),
                ScheduleEvent.is_exchange.is_(True),
                ScheduleEvent.status == "scheduled",
                ScheduleEvent.start_time >= now,
            ))).scalars().all())
        holiday_events = list((await db.execute(
            select(ScheduleEvent).where(
                ScheduleEvent.agreement_id == agreement.id,
                ScheduleEvent.is_agreement_derived.is_(True),
                ScheduleEvent.event_type == "holiday",
                ScheduleEvent.status == "scheduled",
                ScheduleEvent.start_time >= now,
            ))).scalars().all())
    series_ids = [s.id for s in series]
    stale = []
    if series_ids:
        stale = list((await db.execute(
            select(CustodyExchangeInstance).where(
                CustodyExchangeInstance.exchange_id.in_(series_ids),
                CustodyExchangeInstance.status == "scheduled",
                CustodyExchangeInstance.scheduled_time >= now,
            ))).scalars().all())
    res.legacy_series_stopped = len(series)
    res.legacy_instances_cancelled = len(stale)
    res.legacy_events_cancelled = len(future_events)

    if dry_run:
        res.status = "would_backfill"
        res.holiday_events_redated = len(holiday_events)
        return res

    # 1. Stop the legacy series (kept for audit; past instances untouched).
    for s in series:
        s.recurrence_end_date = now
    for inst in stale:
        inst.status = "cancelled"
        inst.notes = "Replaced by the new schedule"
    for ev in future_events:
        ev.status = "cancelled"
        ev.cancellation_reason = "Replaced by the new schedule's handoffs"
    # 2. Legacy holiday events onto their real date (same local time of day).
    if holiday_events:
        from app.services.agreement_activation import AgreementActivationService, _local_to_utc

        svc = AgreementActivationService(db)
        for ev in holiday_events:
            local = _local(ev.start_time, tz)
            real = svc._get_holiday_date(ev.title or "", local.year)
            if real is None:
                continue
            new_start = _local_to_utc(datetime.combine(real.date(), local.time()), tz)
            if new_start != ev.start_time:
                span = ev.end_time - ev.start_time
                ev.start_time, ev.end_time = new_start, new_start + span
                res.holiday_events_redated += 1
    # 3. Store the rules and write the plan.
    if agreement is not None:
        schedule_sync.store_rules(agreement, rules)
    else:
        schedule_sync.store_family_rules(fam, rules)
    if not fam.timezone:
        fam.timezone = tz
    from app.models.child import Child

    child_ids = [str(c.id) for c in (await db.execute(
        select(Child).where(Child.family_file_id == fam.id, Child.status == "active"))).scalars().all()]
    hist_lo = datetime.combine(res.history_from, time(0)).replace(tzinfo=ZoneInfo(tz))
    from datetime import timezone as _tz

    summary = await schedule_sync.materialize(
        db, fam, agreement, rules, child_ids, fam.parent_a_id,
        start=res.history_from, end=today + timedelta(days=schedule_sync.HORIZON_DAYS),
        location=fam.default_exchange_location if hasattr(fam, "default_exchange_location") else None,
        intervals_from=hist_lo.astimezone(_tz.utc).replace(tzinfo=None),
        handoffs_from=now,
    )
    res.handoffs_created = summary.exchanges_created
    res.intervals_written = summary.intervals
    from app.services import feature_flags

    if await feature_flags.is_enabled(db, fam.id, "custody_tracker_v2"):
        from app.services.schedule_engine import tracker

        await tracker.rebuild_day_records(db, fam, child_ids, today - timedelta(days=14),
                                          today + timedelta(days=schedule_sync.HORIZON_DAYS))
    res.status = "backfilled"
    _mark(fam, res)
    return res


async def ensure_for_request(db: AsyncSession, fam: FamilyFile) -> None:
    """Lazy hook for v2 endpoints: backfill once, commit, never raise."""
    from app.services import feature_flags

    try:
        if not await feature_flags.is_enabled(db, fam.id, "schedule_v2"):
            return
        if (fam.smart_config or {}).get(MARKER):
            return  # already decided (done or skipped)
        res = await ensure_v2_schedule(db, fam)
        await db.commit()
        if res.status == "backfilled":
            logger.info("schedule v2 backfill: %s", res.line())
    except Exception as exc:  # a page view must not fail because of this
        logger.warning("schedule v2 backfill failed for family %s: %s", fam.id, exc)
        try:
            await db.rollback()
            await db.refresh(fam)  # rollback expired it; the caller keeps using it
        except Exception:
            pass
