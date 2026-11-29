"""Feature flags resolved per family.

    if await feature_flags.is_enabled(db, family_file_id, "schedule_v2"):
        ...

Resolution order: a `family_feature_flags` row for (family, flag) wins;
otherwise the global default below (overridable by env var
`FLAG_DEFAULT_<NAME>=true|false`). Unknown flags are off.
"""

from __future__ import annotations

import os
from datetime import datetime
from typing import Dict, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.family_feature_flag import FamilyFeatureFlag

# Global defaults. New behaviour starts OFF and is enabled per family first.
DEFAULTS: Dict[str, bool] = {
    "schedule_v2": False,            # Phase 1: ScheduleRules + new generator
    "custody_tracker_v2": False,     # Phase 2: interval-derived day records
    "checkin_enforcement": False,    # Phase 2: window + geofence enforcement
    "supervised_visits": False,      # Phase 4: AI-supervised parent-child calls
    "kidspace_v2": False,            # Phase 5: new kid space
    "expense_approval": False,       # Phase 3: the other parent approves new expenses
}


def default_for(flag: str) -> bool:
    env = os.environ.get(f"FLAG_DEFAULT_{flag.upper()}")
    if env is not None:
        return env.strip().lower() in ("1", "true", "yes", "on")
    return DEFAULTS.get(flag, False)


async def is_enabled(db: AsyncSession, family_file_id: Optional[str], flag: str) -> bool:
    if family_file_id:
        row = (
            await db.execute(
                select(FamilyFeatureFlag.enabled).where(
                    FamilyFeatureFlag.family_file_id == family_file_id,
                    FamilyFeatureFlag.flag == flag,
                )
            )
        ).first()
        if row is not None:
            return bool(row[0])
    return default_for(flag)


async def flags_for(db: AsyncSession, family_file_id: str) -> Dict[str, bool]:
    result = {name: default_for(name) for name in DEFAULTS}
    rows = (
        await db.execute(
            select(FamilyFeatureFlag).where(FamilyFeatureFlag.family_file_id == family_file_id)
        )
    ).scalars().all()
    for row in rows:
        result[row.flag] = bool(row.enabled)
    return result


async def set_flag(
    db: AsyncSession, family_file_id: str, flag: str, enabled: bool, updated_by: Optional[str]
) -> None:
    if flag not in DEFAULTS:
        raise ValueError(f"Unknown flag: {flag}")
    row = (
        await db.execute(
            select(FamilyFeatureFlag).where(
                FamilyFeatureFlag.family_file_id == family_file_id,
                FamilyFeatureFlag.flag == flag,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        row = FamilyFeatureFlag(family_file_id=family_file_id, flag=flag, enabled=enabled)
        db.add(row)
    row.enabled = enabled
    row.updated_by = updated_by
    row.updated_at = datetime.utcnow()
    await db.commit()
