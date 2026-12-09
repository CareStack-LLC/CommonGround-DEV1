"""
Schedule Roller — daily maintenance that rolls recurring records forward
so calendars and ClearFund stay populated without manual intervention.

Two jobs:
    roll_custody_exchanges(db)
        For every active recurring CustodyExchange, ensure that
        CustodyExchangeInstance rows exist from `now` through
        `now + EXCHANGE_WINDOW_DAYS` (default 8 weeks = 56 days).

    roll_obligations(db)
        For every active recurring Obligation *template*
        (is_recurring=True AND parent_obligation_id IS NULL), ensure a
        child obligation exists covering the next cycle, up to
        OBLIGATION_WINDOW_DAYS ahead (default 180 days / ~6 months).

Both jobs are **idempotent** — running twice in one day is safe. We
check for existing rows on the target date and skip if they exist.

Recurrence semantics
--------------------
CustodyExchange:
    - recurrence_pattern: "weekly" | "biweekly" | "monthly" | "custom"
    - recurrence_days: list[int] 0=Sunday .. 6=Saturday
    - recurrence_end_date: optional cap
    - recurrence_exceptions: list[str] ISO dates to skip

Obligation:
    - recurrence_rule: free-form string. We support these prefixes:
        "FREQ=MONTHLY"   -> next cycle = last_due_date + 30 days
        "FREQ=WEEKLY"    -> next cycle = last_due_date + 7 days
        "FREQ=BIWEEKLY"  -> next cycle = last_due_date + 14 days
      Anything else falls back to monthly.

Safety rails
------------
- A per-exchange cap prevents runaway generation (MAX_INSTANCES_PER_ROLL).
- Obligation child creation only fires when the previous child's due_date
  is within OBLIGATION_WINDOW_DAYS of `now` — avoids year-ahead creation.
- Everything writes in a single transaction per entity so partial failure
  rolls back cleanly.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import List, Optional

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.clearfund import Obligation
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance

logger = logging.getLogger(__name__)

EXCHANGE_WINDOW_DAYS = 56  # 8 weeks
OBLIGATION_WINDOW_DAYS = 180  # ~6 months
MAX_INSTANCES_PER_ROLL = 200  # per-exchange safety cap


@dataclass
class RollSummary:
    exchanges_scanned: int = 0
    exchange_instances_created: int = 0
    obligations_scanned: int = 0
    obligation_children_created: int = 0
    errors: List[str] = None

    def __post_init__(self) -> None:
        if self.errors is None:
            self.errors = []


# ───────────────────────────── Exchange helpers ───────────────────────────

_WEEKDAY_TO_PY = {0: 6, 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5}
# App convention: 0=Sunday .. 6=Saturday. Python date.weekday() is 0=Monday..6=Sunday.


def _matches_recurrence(exchange: CustodyExchange, day: date) -> bool:
    """Same day rule the creation path uses (CustodyExchangeService).

    The roller used to find "the next matching weekday after today" and step
    from there, so a biweekly series was restarted in whatever week the
    roller ran (handoffs every week instead of every other week) and a
    monthly series drifted by 30-day steps off its day of the month.
    """
    pattern = (exchange.recurrence_pattern or "weekly").lower()
    anchor = exchange.scheduled_time.date()
    days = [d for d in (exchange.recurrence_days or []) if d in _WEEKDAY_TO_PY]
    weekdays = {_WEEKDAY_TO_PY[d] for d in days}
    if pattern == "biweekly":
        diff = (day - anchor).days
        return diff >= 0 and diff % 14 == 0
    if pattern == "monthly":
        return day.day == anchor.day
    if pattern == "custom":
        return day.weekday() in weekdays
    # weekly and unknown
    return day.weekday() in (weekdays or {anchor.weekday()})


async def _generate_exchange_instances(
    db: AsyncSession,
    exchange: CustodyExchange,
    horizon: datetime,
) -> int:
    """Materialize instances for one exchange up to `horizon`. Returns count created."""
    if not exchange.is_recurring or exchange.status != "active":
        return 0

    from app.services.custody_exchange import CustodyExchangeService

    end_cap = exchange.recurrence_end_date or horizon
    target = min(horizon, end_cap)
    exceptions = {s[:10] for s in (exchange.recurrence_exceptions or [])}
    w_before, w_after = CustodyExchangeService._window_minutes(exchange)

    # One handoff per series per day (as regenerate_future_instances does):
    # an existing row on that day, in any status, means the day is covered.
    existing_rows = await db.execute(
        select(CustodyExchangeInstance.scheduled_time).where(
            CustodyExchangeInstance.exchange_id == exchange.id
        )
    )
    existing_days = {row[0].date() for row in existing_rows.all()}

    now = datetime.utcnow()
    anchor = exchange.scheduled_time
    day = max(anchor, now).date()
    created = 0
    while day <= target.date() and created < MAX_INSTANCES_PER_ROLL:
        when = datetime.combine(day, anchor.time()).replace(second=0, microsecond=0)
        if (
            when > now
            and when <= target
            and day not in existing_days
            and day.isoformat() not in exceptions
            and _matches_recurrence(exchange, day)
        ):
            db.add(
                CustodyExchangeInstance(
                    id=str(uuid.uuid4()),
                    exchange_id=exchange.id,
                    scheduled_time=when,
                    status="scheduled",
                    # Without a window the check-in enforcement and the
                    # auto-closer have to guess it; set it like creation does.
                    window_start=when - timedelta(minutes=w_before),
                    window_end=when + timedelta(minutes=w_after),
                )
            )
            existing_days.add(day)
            created += 1
        day += timedelta(days=1)

    return created


async def roll_custody_exchanges(db: AsyncSession) -> RollSummary:
    """Ensure all active recurring exchanges are materialized through +56d."""
    summary = RollSummary()
    horizon = datetime.utcnow() + timedelta(days=EXCHANGE_WINDOW_DAYS)

    result = await db.execute(
        select(CustodyExchange).where(
            and_(
                CustodyExchange.is_recurring.is_(True),
                CustodyExchange.status == "active",
            )
        )
    )
    exchanges = list(result.scalars().all())
    summary.exchanges_scanned = len(exchanges)

    for ex in exchanges:
        try:
            created = await _generate_exchange_instances(db, ex, horizon)
            summary.exchange_instances_created += created
        except Exception as exc:
            logger.exception("schedule_roller: exchange %s failed: %s", ex.id, exc)
            summary.errors.append(f"exchange:{ex.id}:{type(exc).__name__}")

    await db.commit()
    return summary


# ─────────────────────────── Obligation helpers ───────────────────────────


def _cycle_length_days(rule: Optional[str]) -> int:
    if not rule:
        return 30
    rule_upper = rule.upper()
    if "FREQ=WEEKLY" in rule_upper:
        return 7
    if "FREQ=BIWEEKLY" in rule_upper or "INTERVAL=2" in rule_upper:
        return 14
    # Default to monthly for FREQ=MONTHLY and anything else.
    return 30


async def _maybe_create_next_obligation(
    db: AsyncSession, template: Obligation, horizon: datetime
) -> bool:
    """Create one child obligation covering the next cycle, if needed."""
    cycle_days = _cycle_length_days(template.recurrence_rule)

    # Find the latest child obligation spawned from this template.
    latest = await db.execute(
        select(Obligation)
        .where(Obligation.parent_obligation_id == template.id)
        .order_by(Obligation.due_date.desc().nullslast())
        .limit(1)
    )
    latest_child: Optional[Obligation] = latest.scalar_one_or_none()

    now = datetime.utcnow()
    last_due: Optional[datetime] = (
        latest_child.due_date if latest_child else template.due_date
    )
    if last_due is None:
        # No due date anywhere — can't advance a cycle deterministically.
        return False

    next_due = last_due + timedelta(days=cycle_days)
    # Only create the next child if it falls inside the rolling window.
    if next_due > horizon:
        return False
    # And only if we don't already have a child for this cycle.
    if latest_child and latest_child.due_date and latest_child.due_date >= next_due:
        return False

    child = Obligation(
        case_id=template.case_id,
        family_file_id=template.family_file_id,
        agreement_id=template.agreement_id,
        source_type=template.source_type,
        source_id=template.source_id,
        purpose_category=template.purpose_category,
        title=template.title,
        description=template.description,
        child_ids=list(template.child_ids or []),
        total_amount=template.total_amount,
        petitioner_share=template.petitioner_share,
        respondent_share=template.respondent_share,
        petitioner_percentage=template.petitioner_percentage,
        split_from_agreement=template.split_from_agreement,
        due_date=next_due,
        status="open",
        amount_funded=0,
        amount_spent=0,
        amount_verified=0,
        verification_required=template.verification_required,
        receipt_required=template.receipt_required,
        receipt_deadline_hours=template.receipt_deadline_hours,
        allowed_vendor_categories=template.allowed_vendor_categories,
        allowed_vendors=template.allowed_vendors,
        is_recurring=False,  # children are one-off
        recurrence_rule=None,
        parent_obligation_id=template.id,
        created_by=template.created_by,
    )
    db.add(child)
    return True


async def roll_obligations(db: AsyncSession) -> RollSummary:
    """Ensure recurring obligation templates have a child within the next 6mo."""
    summary = RollSummary()
    horizon = datetime.utcnow() + timedelta(days=OBLIGATION_WINDOW_DAYS)

    result = await db.execute(
        select(Obligation).where(
            and_(
                Obligation.is_recurring.is_(True),
                Obligation.parent_obligation_id.is_(None),
                Obligation.status.in_(("open", "funded", "verified", "completed")),
            )
        )
    )
    templates = list(result.scalars().all())
    summary.obligations_scanned = len(templates)

    for tpl in templates:
        try:
            created = await _maybe_create_next_obligation(db, tpl, horizon)
            if created:
                summary.obligation_children_created += 1
        except Exception as exc:
            logger.exception("schedule_roller: obligation %s failed: %s", tpl.id, exc)
            summary.errors.append(f"obligation:{tpl.id}:{type(exc).__name__}")

    await db.commit()
    return summary


async def roll_schedule_v2(db: AsyncSession) -> RollSummary:
    """Keep the schedule-engine horizon 12 weeks ahead for flagged families.

    Regenerates [today, today + HORIZON) from each active agreement's stored
    ScheduleRules; materialize() is idempotent, so existing handoffs are kept.
    """
    from datetime import date as _date, timedelta as _td

    from app.models.agreement import Agreement
    from app.models.child import Child
    from app.models.family_file import FamilyFile
    from app.services import feature_flags
    from app.services.schedule_engine import sync as schedule_sync

    summary = RollSummary()
    agreements = (
        await db.execute(
            select(Agreement).where(
                Agreement.status == "active", Agreement.family_file_id.isnot(None)
            )
        )
    ).scalars().all()
    today = _date.today()
    for agreement in agreements:
        rules = schedule_sync.load_rules(agreement)
        if rules is None:
            continue
        if not await feature_flags.is_enabled(db, agreement.family_file_id, "schedule_v2"):
            continue
        # Plan: rolling the schedule forward is automatic scheduling (Plus).
        from app.services.feature_gate import feature_gate

        if not await feature_gate.family_has_feature(db, agreement.family_file_id, "auto_scheduling"):
            continue
        summary.exchanges_scanned += 1
        try:
            family = (
                await db.execute(select(FamilyFile).where(FamilyFile.id == agreement.family_file_id))
            ).scalar_one()
            child_ids = [
                str(c.id)
                for c in (
                    await db.execute(
                        select(Child).where(
                            Child.family_file_id == family.id, Child.status == "active"
                        )
                    )
                ).scalars().all()
            ]
            result = await schedule_sync.materialize(
                db, family, agreement, rules, child_ids, family.parent_a_id,
                start=today, end=today + _td(days=schedule_sync.HORIZON_DAYS),
            )
            summary.exchange_instances_created += result.exchanges_created
            if await feature_flags.is_enabled(db, family.id, "custody_tracker_v2"):
                from app.services.schedule_engine import tracker

                await tracker.rebuild_day_records(
                    db, family, child_ids, today - _td(days=14), today + _td(days=schedule_sync.HORIZON_DAYS)
                )
            await db.commit()
        except Exception as exc:  # one family's failure must not stop the rest
            await db.rollback()
            logger.error("schedule v2 roll failed for agreement %s: %s", agreement.id, exc)
            summary.errors.append(f"agreement {agreement.id}: {exc}")
    return summary


async def run_schedule_roller(db: AsyncSession) -> dict:
    """Run all rollers. Safe to call multiple times per day."""
    ex_summary = await roll_custody_exchanges(db)
    ob_summary = await roll_obligations(db)
    v2_summary = await roll_schedule_v2(db)
    payouts_sent = 0
    try:
        from app.services.wallet_service import wallet_service

        payouts_sent = await wallet_service.retry_pending_payouts(db)
    except Exception as exc:
        logger.error("payout retry failed: %s", exc)
    return {
        "payouts_retried": payouts_sent,
        "exchanges_scanned": ex_summary.exchanges_scanned,
        "exchange_instances_created": ex_summary.exchange_instances_created,
        "obligations_scanned": ob_summary.obligations_scanned,
        "obligation_children_created": ob_summary.obligation_children_created,
        "schedule_v2_agreements": v2_summary.exchanges_scanned,
        "schedule_v2_instances_created": v2_summary.exchange_instances_created,
        "errors": ex_summary.errors + ob_summary.errors + v2_summary.errors,
    }
