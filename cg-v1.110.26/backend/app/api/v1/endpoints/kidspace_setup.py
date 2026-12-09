"""KidSpace guided setup (PAR-03): where each child is in setting up KidSpace.

The steps themselves live on their existing pages (consent and the child's
sign-in on My Circle, contacts on My Circle, screen time and titles in
KidSpace settings). This only reports, per child and in order, which steps
are done, so the parent page can walk the parent through them.
"""

from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.child import Child
from app.models.circle import ApprovalMode, CircleContact
from app.models.family_file import FamilyFile
from app.models.kidcoms import ChildUser, KidComsSettings
from app.models.user import User
from app.services.parental_consent import has_active_consent

router = APIRouter()

# In the order a parent should do them. Optional steps never block "done".
STEPS = [
    ("consent", "Give permission for KidSpace", False),
    ("login", "Create a sign-in name and PIN", False),
    ("screen_time", "Set a daily screen-time limit", False),
    ("contacts", "Approve people who may call and message", True),
    ("content", "Check the movies and books", True),
]


class SetupStepOut(BaseModel):
    key: str
    title: str
    done: bool
    optional: bool
    detail: Optional[str] = None


class ChildSetupOut(BaseModel):
    child_id: str
    first_name: str
    complete: bool
    next_step: Optional[str]
    steps: List[SetupStepOut]


class SetupOut(BaseModel):
    family_file_id: str
    children: List[ChildSetupOut]


@router.get("/{family_file_id}", response_model=SetupOut)
async def get_setup_status(
    family_file_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SetupOut:
    """Setup progress for each child on the family file. Parents only."""
    family = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))
    ).scalar_one_or_none()
    if not family or str(current_user.id) not in (
        str(family.parent_a_id), str(family.parent_b_id or "")
    ):
        raise HTTPException(status_code=404, detail="Family file not found")

    settings = (
        await db.execute(
            select(KidComsSettings).where(KidComsSettings.family_file_id == family.id)
        )
    ).scalar_one_or_none()
    mode = ApprovalMode(settings.circle_approval_mode) if settings else ApprovalMode.BOTH_PARENTS
    limit = settings.media_daily_minutes if settings else None
    hidden = len((settings.blocked_media_ids or []) if settings else [])

    children = (
        await db.execute(
            select(Child)
            .where(Child.family_file_id == family.id, Child.is_active == True)  # noqa: E712
            .order_by(Child.first_name)
        )
    ).scalars().all()
    logins = {
        str(u.child_id)
        for u in (
            await db.execute(
                select(ChildUser).where(
                    ChildUser.family_file_id == family.id, ChildUser.is_active == True  # noqa: E712
                )
            )
        ).scalars()
    }
    contacts = (
        await db.execute(
            select(CircleContact).where(
                CircleContact.family_file_id == family.id, CircleContact.is_active == True  # noqa: E712
            )
        )
    ).scalars().all()

    out: List[ChildSetupOut] = []
    for child in children:
        cid = str(child.id)
        approved = [
            c for c in contacts
            if (c.child_id is None or str(c.child_id) == cid) and c.can_communicate(mode)
        ]
        state = {
            "consent": (await has_active_consent(db, cid), None),
            "login": (cid in logins, None),
            "screen_time": (
                limit is not None,
                f"{limit} minutes a day" if limit is not None else None,
            ),
            "contacts": (
                bool(approved),
                f"{len(approved)} approved" if approved else "Parents can always call; add others any time",
            ),
            "content": (
                hidden > 0,
                f"{hidden} hidden" if hidden else "Every title is already age-checked",
            ),
        }
        steps = [
            SetupStepOut(key=k, title=t, optional=opt, done=state[k][0], detail=state[k][1])
            for k, t, opt in STEPS
        ]
        required_left = [s.key for s in steps if not s.optional and not s.done]
        out.append(ChildSetupOut(
            child_id=cid,
            first_name=child.first_name or "Child",
            complete=not required_left,
            next_step=required_left[0] if required_left else None,
            steps=steps,
        ))
    return SetupOut(family_file_id=str(family.id), children=out)
