"""Admin: view and set per-family feature flags."""

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_admin_user
from app.models.family_file import FamilyFile
from app.models.user import User
from app.services import feature_flags

router = APIRouter()


class FlagUpdate(BaseModel):
    enabled: bool


async def _family_or_404(db: AsyncSession, family_file_id: str) -> FamilyFile:
    fam = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))
    ).scalar_one_or_none()
    if not fam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family file not found")
    return fam


@router.get("/{family_file_id}")
async def get_family_flags(
    family_file_id: str,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_admin_user),
) -> dict:
    await _family_or_404(db, family_file_id)
    return {"family_file_id": family_file_id, "flags": await feature_flags.flags_for(db, family_file_id)}


@router.put("/{family_file_id}/{flag}")
async def set_family_flag(
    family_file_id: str,
    flag: str,
    body: FlagUpdate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_admin_user),
) -> dict:
    await _family_or_404(db, family_file_id)
    try:
        await feature_flags.set_flag(db, family_file_id, flag, body.enabled, str(admin.id))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return {"family_file_id": family_file_id, "flag": flag, "enabled": body.enabled}
