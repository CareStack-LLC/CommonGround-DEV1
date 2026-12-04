"""A parent's rights over their child's data: see it, download it, delete it.

    GET    /child-data/{child_id}/summary          what we hold + retention schedule
    GET    /child-data/{child_id}/export           ZIP (or 202 + notification when large)
    POST   /child-data/{child_id}/deletion-token   step 1 of deletion: preview + token
    DELETE /child-data/{child_id}                  step 2: token + the child's first name

Either parent on the child's family file may use these. Deletion needs a
short-lived token from step 1 and the child's first name typed back, both
checked here on the server. The other parent is told when it happens.
"""

from __future__ import annotations

import logging
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.child import Child
from app.models.family_file import FamilyFile
from app.models.user import User
from app.services import child_data, retention

logger = logging.getLogger(__name__)
router = APIRouter()

Scope = Literal["all", "kidspace"]


async def child_for_parent(db: AsyncSession, child_id: str, user: User) -> tuple[Child, FamilyFile]:
    """The child and family file, if ``user`` is a parent on it (404 otherwise)."""
    child = (await db.execute(select(Child).where(Child.id == child_id))).scalar_one_or_none()
    fam = None
    if child is not None and child.family_file_id:
        fam = (await db.execute(
            select(FamilyFile).where(FamilyFile.id == child.family_file_id)
        )).scalar_one_or_none()
    if fam is None or str(user.id) not in (str(fam.parent_a_id), str(fam.parent_b_id)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Child not found")
    return child, fam


@router.get("/{child_id}/summary")
async def child_data_summary(
    child_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    child, _ = await child_for_parent(db, child_id, current_user)
    collected = await child_data.collect(db, child)
    held = child_data.held_ids(collected)
    return {
        "child_id": child.id,
        "first_name": child.first_name,
        "records": {t: len(collected.rows.get(t, [])) for t in child_data.EXPORT_TABLES},
        "files": len(child_data.files_for(collected)),
        "on_legal_hold": sum(len(v) for v in held.values()),
        "retention": retention.summary(),
    }


@router.get("/{child_id}/export")
async def export_child_data(
    child_id: str,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Everything about the child as a ZIP (JSON per table + 24h media links)."""
    child, _ = await child_for_parent(db, child_id, current_user)
    if await child_data.export_size(db, child) > child_data.EXPORT_SYNC_ROW_LIMIT:
        background.add_task(child_data.export_in_background, child.id, current_user.id)
        return JSONResponse(status_code=status.HTTP_202_ACCEPTED, content={
            "status": "processing",
            "message": "We're preparing the download. You'll get a notification with the link.",
        })
    data, _ = await child_data.build_export(db, child)
    return Response(
        content=data, media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="child-data-{child.id}.zip"',
            "Cache-Control": "no-store",
        },
    )


class DeletionTokenIn(BaseModel):
    scope: Scope = "all"


@router.post("/{child_id}/deletion-token")
async def child_deletion_token(
    child_id: str,
    body: DeletionTokenIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Step 1: what would be deleted, and a 15-minute confirmation token."""
    child, _ = await child_for_parent(db, child_id, current_user)
    preview = await child_data.preview_deletion(db, child, scope=body.scope)
    return {
        "token": child_data.make_deletion_token(child.id, current_user.id, settings.SECRET_KEY),
        "expires_in_seconds": child_data.TOKEN_SECONDS,
        "confirm_with": "the child's first name",
        "preview": preview,
    }


class DeleteChildDataIn(BaseModel):
    confirmation_token: str = Field(..., max_length=200)
    confirm_name: str = Field(..., max_length=100)
    scope: Scope = "all"


@router.delete("/{child_id}")
async def delete_child_data(
    child_id: str,
    body: DeleteChildDataIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Step 2: delete the child's data. Returns what was deleted, kept and held."""
    child, fam = await child_for_parent(db, child_id, current_user)
    if not child_data.check_deletion_token(
        body.confirmation_token, child.id, current_user.id, settings.SECRET_KEY
    ):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="This confirmation has expired. Please start again.")
    if body.confirm_name.strip().casefold() != (child.first_name or "").strip().casefold():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="The name you typed doesn't match.")
    return await run_deletion(db, child, fam, current_user, scope=body.scope)


async def run_deletion(db: AsyncSession, child: Child, fam: FamilyFile, user: User, *, scope: str) -> dict:
    """Delete, then tell the other parent. Shared with the old KidComs route."""
    name = child.first_name
    report = await child_data.delete_child_data(db, child, scope=scope, requested_by=str(user.id))
    other = fam.parent_b_id if str(fam.parent_a_id) == str(user.id) else fam.parent_a_id
    if other:
        try:
            from app.services.notification_service import NotificationService

            what = "all of the data" if scope == "all" else "the KidSpace data"
            await NotificationService().create(
                db, user_id=str(other), notification_type="other",
                title="Child data deleted",
                body=f"The other parent deleted {what} CommonGround held about {name}.",
                family_file_id=fam.id,
                metadata={"kind": "child_data_deleted", "child_id": child.id, "scope": scope},
            )
        except Exception as e:  # noqa: BLE001
            logger.warning("child data: other-parent notification failed: %s", e)
    return report
