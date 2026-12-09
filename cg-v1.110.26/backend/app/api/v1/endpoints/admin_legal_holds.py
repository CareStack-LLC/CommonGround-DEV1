"""Super admin: the legal-hold register.

Place or release a hold on a family file (all of its data, or one record
type). Nightly retention skips anything an active hold covers; see
``app/services/retention.py``. Holds are never deleted: releasing one keeps
the row with who released it, when and why.
"""

from __future__ import annotations

import logging
from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_super_admin_user
from app.models.family_file import FamilyFile
from app.models.legal_hold import LegalHold
from app.models.user import User
from app.services.retention import HOLDABLE_RECORD_TYPES

logger = logging.getLogger(__name__)
router = APIRouter()


class LegalHoldCreate(BaseModel):
    family_file_id: str
    record_type: Optional[str] = Field(None, description="One retention record type, or empty for the whole family file")
    reason: str = Field(..., min_length=3, max_length=2000)
    review_date: Optional[date] = None


class LegalHoldRelease(BaseModel):
    reason: str = Field(..., min_length=3, max_length=2000)


def _out(h: LegalHold, fam: Optional[FamilyFile] = None) -> dict:
    return {
        "id": h.id,
        "family_file_id": h.family_file_id,
        "family_file_number": getattr(fam, "family_file_number", None),
        "family_title": getattr(fam, "title", None),
        "record_type": h.record_type,
        "reason": h.reason,
        "placed_by": h.placed_by,
        "placed_at": h.placed_at.isoformat() if h.placed_at else None,
        "review_date": h.review_date.isoformat() if h.review_date else None,
        "released_at": h.released_at.isoformat() if h.released_at else None,
        "released_by": h.released_by,
        "release_reason": h.release_reason,
        "is_active": h.released_at is None,
        "review_overdue": bool(h.released_at is None and h.review_date and h.review_date < date.today()),
    }


@router.get("/record-types")
async def list_record_types(admin: User = Depends(get_current_super_admin_user)) -> dict:
    return {"record_types": list(HOLDABLE_RECORD_TYPES)}


@router.get("")
async def list_legal_holds(
    family_file_id: Optional[str] = Query(None),
    include_released: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_super_admin_user),
) -> dict:
    q = select(LegalHold, FamilyFile).join(FamilyFile, FamilyFile.id == LegalHold.family_file_id)
    if family_file_id:
        q = q.where(LegalHold.family_file_id == family_file_id)
    if not include_released:
        q = q.where(LegalHold.released_at.is_(None))
    rows = (await db.execute(q.order_by(LegalHold.placed_at.desc()))).all()
    return {"items": [_out(h, f) for h, f in rows]}


@router.post("", status_code=status.HTTP_201_CREATED)
async def place_legal_hold(
    body: LegalHoldCreate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_super_admin_user),
) -> dict:
    record_type = (body.record_type or "").strip() or None
    if record_type and record_type not in HOLDABLE_RECORD_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown record type. Use one of: {', '.join(HOLDABLE_RECORD_TYPES)}.",
        )
    fam = (await db.execute(select(FamilyFile).where(FamilyFile.id == body.family_file_id))).scalar_one_or_none()
    if not fam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family file not found")
    hold = LegalHold(
        family_file_id=fam.id, record_type=record_type, reason=body.reason.strip(),
        placed_by=str(admin.id), placed_at=datetime.utcnow(), review_date=body.review_date,
    )
    db.add(hold)
    await db.commit()
    await db.refresh(hold)
    logger.info("legal hold %s placed on family %s (%s) by %s", hold.id, fam.id, record_type or "all", admin.id)
    return _out(hold, fam)


@router.post("/{hold_id}/release")
async def release_legal_hold(
    hold_id: str,
    body: LegalHoldRelease,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_super_admin_user),
) -> dict:
    hold = (await db.execute(select(LegalHold).where(LegalHold.id == hold_id))).scalar_one_or_none()
    if not hold:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hold not found")
    if hold.released_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This hold was already released.")
    hold.released_at = datetime.utcnow()
    hold.released_by = str(admin.id)
    hold.release_reason = body.reason.strip()
    await db.commit()
    await db.refresh(hold)
    logger.info("legal hold %s released by %s", hold.id, admin.id)
    return _out(hold)
