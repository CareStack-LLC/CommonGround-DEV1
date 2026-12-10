"""Custody tracker v2: one record per child per day, planned and actual.

A day's custodial parent is whoever has the child OVERNIGHT (local 11 PM),
the usual measure for parenting-time reports.

- Planned: the active CustodyInterval covering that night.
- Actual: planned, adjusted by what happened at the handoffs. A completed
  handoff confirms the switch. A missed or one-party handoff means custody
  did NOT change: the child stays with the previous parent until the next
  completed handoff. A disputed handoff marks the affected days disputed.
  Future days are planned only.
- Manual overrides are evidence a parent entered; rebuilds never overwrite them.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone as _tz
from typing import Dict, List, Optional
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.custody_day_record import CustodyDayRecord, DeterminationMethod
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.custody_interval import CustodyInterval
from app.models.family_file import FamilyFile

OVERNIGHT = time(23, 0)
MAX_REPLAY_DAYS = 400
_NO_SWITCH = {"missed", "one_party_present"}


@dataclass
class DayView:
    day: date
    planned_parent_id: Optional[str]
    actual_parent_id: Optional[str]
    method: str
    disputed: bool
    confidence: int


def _utc(local: datetime, tz: ZoneInfo) -> datetime:
    return local.replace(tzinfo=tz).astimezone(_tz.utc).replace(tzinfo=None)


async def compute_days(
    db: AsyncSession, family: FamilyFile, start: date, end: date, now: Optional[datetime] = None
) -> List[DayView]:
    """Planned vs actual overnight custody for each day in [start, end)."""
    from app.services.schedule_engine import sync as schedule_sync

    now = now or datetime.utcnow()
    tz = ZoneInfo(await schedule_sync.resolve_family_timezone(db, family))
    lo = _utc(datetime.combine(start, time(0)), tz)
    hi = _utc(datetime.combine(end + timedelta(days=1), time(0)), tz)

    # Where to start replaying handoffs: a missed handoff keeps the child with
    # the other parent until the next COMPLETED one, however long ago that
    # was. Replaying only 30 days showed a long withholding as "on plan".
    last_completed = (
        await db.execute(
            select(CustodyExchangeInstance.scheduled_time)
            .join(CustodyExchange, CustodyExchange.id == CustodyExchangeInstance.exchange_id)
            .where(
                CustodyExchange.family_file_id == family.id,
                CustodyExchangeInstance.status == "completed",
                CustodyExchangeInstance.scheduled_time < lo - timedelta(days=30),
            )
            .order_by(CustodyExchangeInstance.scheduled_time.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    replay_from = min(lo - timedelta(days=30), last_completed or lo - timedelta(days=MAX_REPLAY_DAYS))
    replay_from = max(replay_from, lo - timedelta(days=MAX_REPLAY_DAYS))

    intervals = (
        await db.execute(
            select(CustodyInterval)
            .where(
                CustodyInterval.family_file_id == family.id,
                CustodyInterval.status == "active",
                CustodyInterval.end_at > replay_from - timedelta(days=1),
                CustodyInterval.start_at < hi,
            )
            .order_by(CustodyInterval.start_at)
        )
    ).scalars().all()

    def planned_at(t: datetime) -> Optional[str]:
        for iv in intervals:
            if iv.start_at <= t < iv.end_at:
                return iv.custodial_parent_id
        return None

    rows = (
        await db.execute(
            select(CustodyExchangeInstance, CustodyExchange)
            .join(CustodyExchange, CustodyExchange.id == CustodyExchangeInstance.exchange_id)
            .where(
                CustodyExchange.family_file_id == family.id,
                CustodyExchangeInstance.scheduled_time >= replay_from,
                CustodyExchangeInstance.scheduled_time < hi,
                CustodyExchangeInstance.status != "cancelled",
            )
            .order_by(CustodyExchangeInstance.scheduled_time)
        )
    ).all()

    days: List[DayView] = []
    holder: Optional[str] = None  # actual holder while deviating from plan
    deviating = disputed = False
    i = 0
    d = min(start - timedelta(days=30), replay_from.replace(tzinfo=_tz.utc).astimezone(tz).date())
    while d < end:
        t = _utc(datetime.combine(d, OVERNIGHT), tz)
        method, confidence = DeterminationMethod.SCHEDULED.value, 80
        while i < len(rows) and rows[i][0].scheduled_time <= t:
            inst, series = rows[i]
            if inst.scheduled_time <= now:
                if inst.status == "completed":
                    holder, deviating, disputed = series.to_parent_id, False, False
                    method, confidence = DeterminationMethod.EXCHANGE_COMPLETED.value, 100
                elif inst.status in _NO_SWITCH:
                    if not deviating:
                        # Custody did not change: the child stays with whoever
                        # had them just before (the plan says who; the series'
                        # "from" is only a fallback - legacy rows always say A).
                        holder = planned_at(inst.scheduled_time - timedelta(seconds=1)) or series.from_parent_id
                    deviating = True
                    method, confidence = DeterminationMethod.MISSED_EXCHANGE.value, 90
                elif inst.status == "disputed":
                    disputed = True
            i += 1
        planned = planned_at(t)
        if d >= start:
            future = t > now
            actual = planned if (future or not deviating) else holder
            if deviating and not future:
                method, confidence = DeterminationMethod.MISSED_EXCHANGE.value, 90
            days.append(DayView(d, planned, actual, method, disputed and not future, confidence))
        d += timedelta(days=1)
    return days


async def rebuild_day_records(
    db: AsyncSession, family: FamilyFile, child_ids: List[str], start: date, end: date
) -> int:
    """Upsert CustodyDayRecord rows for [start, end). Manual overrides are kept."""
    views = await compute_days(db, family, start, end)
    existing: Dict[tuple, CustodyDayRecord] = {
        (r.child_id, r.record_date): r
        for r in (
            await db.execute(
                select(CustodyDayRecord).where(
                    CustodyDayRecord.family_file_id == family.id,
                    CustodyDayRecord.record_date >= start,
                    CustodyDayRecord.record_date < end,
                )
            )
        ).scalars().all()
    }
    written = 0
    for child_id in child_ids:
        for v in views:
            if v.actual_parent_id is None:
                continue
            rec = existing.get((child_id, v.day))
            if rec is not None and rec.determination_method == DeterminationMethod.MANUAL_OVERRIDE.value:
                continue
            if rec is None:
                rec = CustodyDayRecord(family_file_id=family.id, child_id=child_id, record_date=v.day)
                db.add(rec)
            rec.custodial_parent_id = v.actual_parent_id
            rec.determination_method = v.method
            rec.confidence_score = v.confidence
            rec.is_disputed = v.disputed
            written += 1
    await db.flush()
    return written


def summarize(views: List[DayView], parent_a: str, parent_b: Optional[str], until: Optional[date] = None) -> dict:
    """Overnight counts per parent, planned vs actual (actual only up to `until`)."""
    out = {"planned": {parent_a: 0, parent_b: 0}, "actual": {parent_a: 0, parent_b: 0},
           "missed_days": 0, "disputed_days": 0}
    for v in views:
        if v.planned_parent_id in out["planned"]:
            out["planned"][v.planned_parent_id] += 1
        if until is None or v.day <= until:
            if v.actual_parent_id in out["actual"]:
                out["actual"][v.actual_parent_id] += 1
            out["missed_days"] += v.method == DeterminationMethod.MISSED_EXCHANGE.value
            out["disputed_days"] += int(v.disputed)
    return out


async def refresh_after_exchange(db: AsyncSession, exchange: CustodyExchange, instance) -> None:
    """Rebuild the days a handoff affects (flagged families only). Never raises."""
    import logging

    from app.models.child import Child
    from app.services import feature_flags

    log = logging.getLogger(__name__)
    try:
        if not exchange.family_file_id:
            return
        if not await feature_flags.is_enabled(db, exchange.family_file_id, "custody_tracker_v2"):
            return
        family = (
            await db.execute(select(FamilyFile).where(FamilyFile.id == exchange.family_file_id))
        ).scalar_one_or_none()
        if family is None:
            return
        child_ids = [
            str(c.id)
            for c in (
                await db.execute(
                    select(Child).where(Child.family_file_id == family.id, Child.status == "active")
                )
            ).scalars().all()
        ]
        day = instance.scheduled_time.date()
        await rebuild_day_records(db, family, child_ids, day - timedelta(days=1), day + timedelta(days=21))
        await db.commit()
    except Exception as exc:  # the handoff itself must never fail because of this
        log.warning("custody tracker refresh failed for instance %s: %s", getattr(instance, "id", "?"), exc)
        try:
            await db.rollback()
        except Exception:
            pass
