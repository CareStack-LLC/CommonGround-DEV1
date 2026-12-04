"""What happens to a family when a parent's plan changes.

Nothing is deleted on a downgrade. Family features are enforced at request
time from the family's current plan (see ``feature_gate``), so a family that
drops below a tier is paused, not wiped:

* KidSpace (Plus): child logins, chats and calls are refused with
  ``plan_upgrade_required``; children's accounts, messages and settings are
  kept and work again as soon as either parent is back on Plus or Complete.
* Circle (Complete): Circle contacts can't sign in, chat or call; the contacts
  stay on the family file (not deleted, not marked inactive) and come back on
  upgrade.
* Supervised visits, watch-together: refused at start; history kept.
* Family files over the new limit stay readable; only creating more is refused.

This module tells the parents what changed. ``on_plan_change`` adds an in-app
notice for each parent on each affected family file. It does not commit: the
caller (Stripe webhook / subscription endpoints) commits with the plan change.
"""

from __future__ import annotations

import logging
from typing import List, Optional

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.feature_gate import (
    TIER_DISPLAY_NAMES,
    _effective_tier_for_profile,
    best_tier,
    canonical_tier,
    tier_allows,
)

logger = logging.getLogger(__name__)

# Family features whose loss the parents are told about, with the notice text.
PAUSE_NOTICES = {
    "kidspace": (
        "KidSpace is paused",
        "Your family is no longer on a plan with KidSpace, so your children can't sign in "
        "for now. Nothing is deleted: their accounts, chats and settings are kept and "
        "switch back on when either parent is on Plus or Complete.",
    ),
    "circle": (
        "Circle is paused",
        "Your family is no longer on Complete, so Circle contacts can't chat with or call "
        "your children for now. The contacts are kept, not deleted, and come back when "
        "either parent is on Complete.",
    ),
    "supervised_visits": (
        "Supervised visits are paused",
        "New supervised visits need the Complete plan. Past visit reports are kept.",
    ),
}


async def _families_for(db: AsyncSession, user_id: str):
    from app.models.family_file import FamilyFile

    return (
        await db.execute(
            select(FamilyFile).where(
                or_(FamilyFile.parent_a_id == user_id, FamilyFile.parent_b_id == user_id)
            )
        )
    ).scalars().all()


async def _profile_tier(db: AsyncSession, user_id: Optional[str]) -> str:
    if not user_id:
        return "web_starter"
    from app.models.user import UserProfile

    profile = (
        await db.execute(select(UserProfile).where(UserProfile.user_id == str(user_id)))
    ).scalar_one_or_none()
    return _effective_tier_for_profile(profile)


async def on_plan_change(db: AsyncSession, user_id: str, old_tier: Optional[str]) -> List[str]:
    """Notify parents of features their families lost. Returns the lost feature keys.

    ``old_tier`` is the user's effective plan before the change; the new plan is
    read from the (already updated) profile.
    """
    from app.models.notification import Notification, NotificationType

    old_tier = canonical_tier(old_tier)
    new_tier = await _profile_tier(db, user_id)
    if old_tier == new_tier:
        return []

    lost_all: List[str] = []
    for fam in await _families_for(db, str(user_id)):
        other_id = fam.parent_b_id if str(fam.parent_a_id) == str(user_id) else fam.parent_a_id
        other_tier = await _profile_tier(db, other_id)
        before = best_tier([old_tier, other_tier])
        after = best_tier([new_tier, other_tier])
        lost = [f for f in PAUSE_NOTICES if tier_allows(before, f) and not tier_allows(after, f)]
        if not lost:
            continue
        lost_all.extend(lost)
        logger.info(
            "plan change paused %s for family %s (%s -> %s)",
            ",".join(lost), fam.id, TIER_DISPLAY_NAMES[before], TIER_DISPLAY_NAMES[after],
        )
        for parent_id in [p for p in (fam.parent_a_id, fam.parent_b_id) if p]:
            for feature in lost:
                title, body = PAUSE_NOTICES[feature]
                db.add(
                    Notification(
                        user_id=str(parent_id),
                        family_file_id=str(fam.id),
                        notification_type=NotificationType.OTHER.value,
                        title=title,
                        body=body,
                        action_url="/settings/billing",
                        metadata_json={"kind": "plan_paused", "feature": feature, "plan": after},
                    )
                )
    return lost_all


async def safe_on_plan_change(db: AsyncSession, user_id: Optional[str], old_tier: Optional[str]) -> None:
    """``on_plan_change`` that never breaks the caller (billing must still sync)."""
    if not user_id:
        return
    try:
        await on_plan_change(db, str(user_id), old_tier)
    except Exception as exc:  # noqa: BLE001
        logger.warning("plan change notices failed for user %s: %s", user_id, exc)
