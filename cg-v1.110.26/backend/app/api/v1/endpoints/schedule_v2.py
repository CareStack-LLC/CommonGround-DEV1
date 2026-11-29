"""Schedule engine API: preview a schedule before approval, read planned custody.

- POST /schedule-v2/agreements/{agreement_id}/preview
    12 weeks (default) of who-has-the-children and handoffs, in the family's
    local time. Uses rules from the request body if given (so the review screen
    can show "what if" edits), else the agreement's stored rules, else rules
    mapped from its parenting-time section. Writes nothing.
- GET /schedule-v2/family-files/{family_file_id}/intervals?start=&end=
    The stored plan (custody intervals) for a date range.

Both require the caller to be a parent in the family.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import List, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.agreement import Agreement
from app.models.custody_interval import CustodyInterval
from app.models.family_file import FamilyFile
from app.models.user import User
from app.services.schedule_engine import ScheduleRules, generate
from app.services.schedule_engine import sync as schedule_sync

router = APIRouter()

MAX_PREVIEW_DAYS = 400


class PreviewBlock(BaseModel):
    parent: str  # "A" | "B"
    parent_id: Optional[str]
    start_local: datetime
    end_local: datetime
    source: str


class PreviewHandoff(BaseModel):
    at_local: datetime
    from_parent_id: Optional[str]
    to_parent_id: Optional[str]
    source: str


class PreviewResponse(BaseModel):
    timezone: str
    rules: ScheduleRules
    rules_origin: str  # request | stored | agreement_section
    blocks: List[PreviewBlock]
    handoffs: List[PreviewHandoff]
    parent_a_days: float
    parent_b_days: float
    warnings: List[str]


class IntervalOut(BaseModel):
    custodial_parent_id: str
    start_at: datetime  # UTC
    end_at: datetime  # UTC
    source: str


async def _family_for_parent(db: AsyncSession, family_file_id: str, user: User) -> FamilyFile:
    fam = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))
    ).scalar_one_or_none()
    if not fam or user.id not in (fam.parent_a_id, fam.parent_b_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return fam


def _local(dt_utc: datetime, tz: str) -> datetime:
    return dt_utc.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(tz)).replace(tzinfo=None)


@router.post("/agreements/{agreement_id}/preview", response_model=PreviewResponse)
async def preview_schedule(
    agreement_id: str,
    rules: Optional[ScheduleRules] = Body(None),
    start: Optional[date] = Query(None),
    days: int = Query(84, ge=1, le=MAX_PREVIEW_DAYS),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PreviewResponse:
    agreement = (
        await db.execute(select(Agreement).where(Agreement.id == agreement_id))
    ).scalar_one_or_none()
    if not agreement or not agreement.family_file_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    fam = await _family_for_parent(db, agreement.family_file_id, current_user)
    tz = await schedule_sync.resolve_family_timezone(db, fam)

    warnings: List[str] = []
    origin = "request"
    if rules is None:
        rules = schedule_sync.load_rules(agreement)
        origin = "stored"
    if rules is None:
        from app.services.agreement_activation import AgreementActivationService

        parenting = await AgreementActivationService(db)._extract_parenting_time(agreement)
        if parenting is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="This agreement has no parenting-time schedule yet.",
            )
        mapping = schedule_sync.rules_from_parenting(parenting, tz, date.today())
        warnings.extend(mapping.warnings)
        if mapping.rules is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=" ".join(warnings))
        rules, origin = mapping.rules, "agreement_section"

    first = start or date.today()
    sched = generate(rules, first, first + timedelta(days=days))
    ids = {"A": fam.parent_a_id, "B": fam.parent_b_id}
    totals = {"A": timedelta(), "B": timedelta()}
    for iv in sched.intervals:
        totals[iv.parent] += iv.end - iv.start

    return PreviewResponse(
        timezone=rules.timezone,
        rules=rules,
        rules_origin=origin,
        blocks=[
            PreviewBlock(
                parent=iv.parent, parent_id=ids[iv.parent],
                start_local=_local(iv.start, rules.timezone),
                end_local=_local(iv.end, rules.timezone), source=iv.source,
            )
            for iv in sched.intervals
        ],
        handoffs=[
            PreviewHandoff(
                at_local=_local(ex.at, rules.timezone),
                from_parent_id=ids[ex.from_parent], to_parent_id=ids[ex.to_parent],
                source=ex.source,
            )
            for ex in sched.exchanges
        ],
        parent_a_days=round(totals["A"].total_seconds() / 86400, 1),
        parent_b_days=round(totals["B"].total_seconds() / 86400, 1),
        warnings=warnings,
    )


@router.get("/family-files/{family_file_id}/intervals", response_model=List[IntervalOut])
async def list_intervals(
    family_file_id: str,
    start: date = Query(...),
    end: date = Query(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[IntervalOut]:
    if end <= start or (end - start).days > MAX_PREVIEW_DAYS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid date range")
    await _family_for_parent(db, family_file_id, current_user)
    lo, hi = datetime.combine(start, datetime.min.time()), datetime.combine(end, datetime.min.time())
    rows = (
        await db.execute(
            select(CustodyInterval)
            .where(
                CustodyInterval.family_file_id == family_file_id,
                CustodyInterval.status == "active",
                CustodyInterval.end_at > lo,
                CustodyInterval.start_at < hi,
            )
            .order_by(CustodyInterval.start_at)
        )
    ).scalars().all()
    return [
        IntervalOut(
            custodial_parent_id=r.custodial_parent_id, start_at=r.start_at,
            end_at=r.end_at, source=r.source,
        )
        for r in rows
    ]
