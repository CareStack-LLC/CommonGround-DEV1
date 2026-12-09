"""Shared activity history for parents (see app.services.activity_history)."""

from __future__ import annotations

from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.family_file import FamilyFile
from app.models.user import User
from app.services import activity_history as svc

router = APIRouter()


class ActivityItemOut(BaseModel):
    id: str
    kind: str
    title: str
    child_id: str
    child_name: str
    at: datetime
    duration_seconds: Optional[int] = None


class ParentHistoryOut(BaseModel):
    parent_id: str
    first_name: str
    is_me: bool
    items: List[ActivityItemOut]


class SharedHistoryOut(BaseModel):
    family_file_id: str
    window_days: int
    parents: List[ParentHistoryOut]


@router.get("/family/{family_file_id}", response_model=SharedHistoryOut)
async def get_shared_activity_history(
    family_file_id: str,
    child_id: Optional[str] = Query(None, max_length=36),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Both parents' lists of time spent together with the child (last 90 days)."""
    family = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))
    ).scalar_one_or_none()
    if not family:
        raise HTTPException(status_code=404, detail="Family file not found")
    if str(current_user.id) not in (str(family.parent_a_id), str(family.parent_b_id or "")):
        raise HTTPException(status_code=403, detail="You do not have access to this family file")

    histories = await svc.shared_history(db, family, child_id=child_id)
    me = str(current_user.id)
    # The viewer's own list first; no ordering by how much anyone did.
    histories.sort(key=lambda h: h.parent_id != me)
    return SharedHistoryOut(
        family_file_id=str(family.id),
        window_days=svc.HISTORY_DAYS,
        parents=[
            ParentHistoryOut(
                parent_id=h.parent_id,
                first_name=h.first_name,
                is_me=h.parent_id == me,
                items=[ActivityItemOut(**i.__dict__) for i in h.items],
            )
            for h in histories
        ],
    )


# ---------------------------------------------------------------------------
# One child's activity (PAR-04): what they watched, read and who they called
# ---------------------------------------------------------------------------


class ChildActivityItemOut(BaseModel):
    id: str
    kind: str  # movie | book | call
    title: str
    at: datetime
    duration_seconds: Optional[int] = None
    with_whom: Optional[str] = None
    call_type: Optional[str] = None


class ChildActivityOut(BaseModel):
    child_id: str
    child_name: str
    family_file_id: str
    window_days: int
    items: List[ChildActivityItemOut]


@router.get("/children/{child_id}", response_model=ChildActivityOut)
async def get_child_activity(
    child_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """A child's movies, books and calls over the last 90 days.

    Parents on the child's family file only. Children (whose sessions are not
    user tokens) and anyone else are refused.
    """
    from app.models.child import Child
    from app.services import kidspace_activity

    child = (await db.execute(select(Child).where(Child.id == child_id))).scalar_one_or_none()
    family = None
    if child is not None and child.family_file_id:
        family = (
            await db.execute(select(FamilyFile).where(FamilyFile.id == child.family_file_id))
        ).scalar_one_or_none()
    parent_ids = (
        [str(p) for p in (family.parent_a_id, family.parent_b_id) if p] if family else []
    )
    if str(current_user.id) not in parent_ids:
        # Same answer whether the child exists or not.
        raise HTTPException(status_code=404, detail="Child not found")

    items = await kidspace_activity.child_history(
        db, child_id=str(child.id), family_file_id=str(family.id), parent_ids=parent_ids
    )
    return ChildActivityOut(
        child_id=str(child.id),
        child_name=child.first_name or "Child",
        family_file_id=str(family.id),
        window_days=kidspace_activity.HISTORY_DAYS,
        items=[ChildActivityItemOut(**i.__dict__) for i in items],
    )
