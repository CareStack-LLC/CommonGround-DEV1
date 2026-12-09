"""Handoff reminders: 24 hours and 2 hours before, to both parents.

In-app notification + email (via NotificationService) + web push. Each
reminder is recorded on the instance, so it goes out exactly once even when
Redis is unavailable. Times are shown in the family's timezone (they were
shown in UTC: a 6 PM Pacific handoff read "02:00 AM").
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Optional
from zoneinfo import ZoneInfo

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.family_file import FamilyFile

logger = logging.getLogger(__name__)

WINDOWS = (
    ("reminder_24h_sent_at", timedelta(hours=24), "Handoff tomorrow"),
    ("reminder_2h_sent_at", timedelta(hours=2), "Handoff in 2 hours"),
)


def _local(dt: datetime, tz: str) -> str:
    local = dt.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(tz))
    return local.strftime("%a %b %-d at %-I:%M %p")


def _day_heading(now: datetime, when: datetime, tz: str) -> str:
    zone = ZoneInfo(tz)
    today = now.replace(tzinfo=ZoneInfo("UTC")).astimezone(zone).date()
    day = when.replace(tzinfo=ZoneInfo("UTC")).astimezone(zone).date()
    if day == today:
        return "Handoff today"
    if (day - today).days == 1:
        return "Handoff tomorrow"
    return "Upcoming handoff"


async def send_due_reminders(db: AsyncSession, now: Optional[datetime] = None) -> int:
    from app.models.notification import NotificationType
    from app.services.notification_service import notification_service
    from app.services.push import push_service
    from app.services.schedule_engine import sync as schedule_sync

    now = now or datetime.utcnow()
    sent = 0
    tz_cache: dict = {}
    rows = (
        await db.execute(
            select(CustodyExchangeInstance, CustodyExchange)
            .join(CustodyExchange, CustodyExchangeInstance.exchange_id == CustodyExchange.id)
            .where(
                and_(
                    CustodyExchangeInstance.status == "scheduled",
                    CustodyExchangeInstance.scheduled_time > now,
                    CustodyExchangeInstance.scheduled_time <= now + timedelta(hours=24),
                    or_(
                        CustodyExchangeInstance.reminder_24h_sent_at.is_(None),
                        CustodyExchangeInstance.reminder_2h_sent_at.is_(None),
                    ),
                )
            )
        )
    ).all()

    for inst, series in rows:
        lead = inst.scheduled_time - now
        # The most specific reminder that is due and not yet sent.
        due = None
        if lead <= timedelta(hours=2) and inst.reminder_2h_sent_at is None:
            due = WINDOWS[1]
        elif lead > timedelta(hours=2) and inst.reminder_24h_sent_at is None:
            due = WINDOWS[0]
        if due is None:
            continue
        field, _, heading = due

        tz = "America/Los_Angeles"
        if series.family_file_id:
            if series.family_file_id not in tz_cache:
                fam = (
                    await db.execute(select(FamilyFile).where(FamilyFile.id == series.family_file_id))
                ).scalar_one_or_none()
                tz_cache[series.family_file_id] = (
                    await schedule_sync.resolve_family_timezone(db, fam) if fam else tz
                )
            tz = tz_cache[series.family_file_id]
        if field == "reminder_24h_sent_at":
            # The day-ahead reminder can fire up to 24h out: say "today" when
            # the handoff is later the same local day.
            heading = _day_heading(now, inst.scheduled_time, tz)
        where = f" at {series.location}" if series.location else ""
        body = f"Handoff {_local(inst.scheduled_time, tz)}{where}."

        # Exchanges made in the web form had no from/to parent (nobody was
        # reminded); fill them from the family file first.
        from app.services.custody_exchange import _ensure_exchange_parents

        await _ensure_exchange_parents(db, series)
        for pid in {series.from_parent_id, series.to_parent_id}:
            if not pid:
                continue
            try:
                await notification_service.create(
                    db=db, user_id=str(pid),
                    notification_type=NotificationType.EXCHANGE_REMINDER.value,
                    title=heading, body=body, action_url="/schedule",
                    family_file_id=str(series.family_file_id) if series.family_file_id else None,
                )
                await push_service.send_notification(
                    db=db, user_id=str(pid), title=heading, body=body, url="/schedule",
                    tag=f"handoff-{inst.id}",
                )
                sent += 1
            except Exception as exc:
                logger.warning("handoff reminder failed for %s: %s", pid, exc)
        setattr(inst, field, now)
        if field == "reminder_2h_sent_at" and inst.reminder_24h_sent_at is None:
            inst.reminder_24h_sent_at = now  # don't send a stale "tomorrow" afterwards
        await db.commit()
    return sent
