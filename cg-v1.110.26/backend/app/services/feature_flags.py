"""Feature flags: per-family rollout flags and platform-wide kill-switches.

    if await feature_flags.is_enabled(db, family_file_id, "schedule_v2"):
        ...
    if not await feature_flags.is_enabled(db, family_file_id, "kidcoms_calls_enabled"):
        raise HTTPException(503, ...)

Resolution order for `is_enabled(db, family_file_id, flag)`:

1. a `family_feature_flags` row for (family, flag);
2. for platform flags (FEATURE_FLAGS), the value an admin set under
   /admin/platform/feature-flags (stored in `admin_kv`, shared by every
   backend instance, so it applies at once);
3. env var `FLAG_DEFAULT_<NAME>=true|false`;
4. the built-in default below. Unknown flags are off.

Two registries:

* DEFAULTS       per-family rollout flags (admin: /admin/family-flags).
* FEATURE_FLAGS  platform kill-switches, default ON unless noted. An earlier
                 rewrite of this module dropped them, which broke the admin
                 page and the KidSpace call kill-switch; they are back.
"""

from __future__ import annotations

import logging
import os
from datetime import datetime
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.admin_kv import AdminKV
from app.models.family_feature_flag import FamilyFeatureFlag

logger = logging.getLogger(__name__)

# Per-family flags. New behaviour starts OFF and is enabled per family first.
# schedule_v2 + custody_tracker_v2 are ON for everyone from the closed beta
# (owner decision, Dec 2026); an admin can still turn them off per family.
# Families created before that keep working: their v2 schedule is derived from
# the active agreement / recurring handoffs on first use
# (schedule_engine.backfill).
DEFAULTS: Dict[str, bool] = {
    "schedule_v2": True,             # Phase 1: ScheduleRules + new generator
    "custody_tracker_v2": True,      # Phase 2: interval-derived day records
    "checkin_enforcement": False,    # Phase 2: window + geofence enforcement
    "supervised_visits": False,      # Phase 4: AI-supervised parent-child calls
    "kidspace_v2": False,            # Phase 5: new kid space
    "expense_approval": False,       # Phase 3: the other parent approves new expenses
    # Default ON: live speech checks on ordinary parent <-> child calls.
    "call_monitoring": True,
}

# Shared (not per-admin) scope in admin_kv for platform-wide flags.
GLOBAL_SCOPE = "__global__"

# Platform-wide flags an admin can flip for everyone.
FEATURE_FLAGS: Dict[str, Dict[str, Any]] = {
    "maintenance_mode": {
        "default": False,
        "description": "Show a maintenance banner across the app.",
    },
    "kidcoms_calls_enabled": {
        "default": True,
        "description": "Master switch for starting new KidSpace/Circle video & voice calls.",
    },
    "kidcoms_messaging_enabled": {
        "default": True,
        "description": "Master switch for KidSpace/Circle text messaging.",
    },
    "new_user_registration_enabled": {
        "default": True,
        "description": "Allow new account sign-ups.",
    },
    "professional_signups_enabled": {
        "default": True,
        "description": "Allow new professional/firm onboarding.",
    },
}


def default_for(flag: str) -> bool:
    env = os.environ.get(f"FLAG_DEFAULT_{flag.upper()}")
    if env is not None:
        return env.strip().lower() in ("1", "true", "yes", "on")
    if flag in DEFAULTS:
        return DEFAULTS[flag]
    if flag in FEATURE_FLAGS:
        return bool(FEATURE_FLAGS[flag]["default"])
    return False


def _stored_value(raw: Any) -> Optional[bool]:
    if raw is None:
        return None
    if isinstance(raw, dict):
        return bool(raw["value"]) if "value" in raw else None
    return bool(raw)


async def _global_value(db: AsyncSession, flag: str) -> Optional[bool]:
    """The admin-set value of a platform flag, or None if never set.

    A lookup error falls back to the default (None here) rather than taking
    the request down; it is logged.
    """
    try:
        raw = (
            await db.execute(
                select(AdminKV.value_json).where(AdminKV.user_id == GLOBAL_SCOPE, AdminKV.key == flag)
            )
        ).scalar_one_or_none()
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning("feature_flags: global lookup for %s failed: %s", flag, exc)
        return None
    return _stored_value(raw)


async def is_enabled(db: AsyncSession, family_file_id: Optional[str], flag: str) -> bool:
    """Is `flag` on for this family (pass None for the platform-wide answer)?

    The argument order is (db, family_file_id, flag). A flag name where the
    family id belongs raises, so the old `is_enabled(db, "flag", default=True)`
    shape fails in tests instead of at a child's first call.
    """
    if not isinstance(flag, str) or not flag:
        raise TypeError("is_enabled(db, family_file_id, flag): flag must be a flag name")
    if family_file_id is not None and (
        str(family_file_id) in DEFAULTS or str(family_file_id) in FEATURE_FLAGS
    ):
        raise TypeError(
            f"is_enabled(db, family_file_id, flag): got flag name {family_file_id!r} "
            "where the family file id belongs"
        )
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
    if flag in FEATURE_FLAGS:
        stored = await _global_value(db, flag)
        if stored is not None:
            return stored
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


async def set_family_flag(
    db: AsyncSession, family_file_id: str, flag: str, enabled: bool, updated_by: Optional[str]
) -> None:
    """Set a per-family flag (commits)."""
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


async def set_global_flag(db: AsyncSession, key: str, value: bool) -> None:
    """Upsert a platform flag. The caller writes the audit log and commits."""
    if key not in FEATURE_FLAGS:
        raise ValueError(f"Unknown flag: {key}")
    row = (
        await db.execute(select(AdminKV).where(AdminKV.user_id == GLOBAL_SCOPE, AdminKV.key == key))
    ).scalar_one_or_none()
    if row is None:
        from uuid import uuid4

        db.add(AdminKV(id=str(uuid4()), user_id=GLOBAL_SCOPE, key=key, value_json={"value": bool(value)}))
    else:
        row.value_json = {"value": bool(value)}
    await db.flush()


async def set_flag(db: AsyncSession, *args) -> None:
    """Both callers in the codebase, one name.

    set_flag(db, key, value)                                    platform flag
    set_flag(db, family_file_id, flag, enabled, updated_by)     per-family flag
    """
    if len(args) == 2:
        await set_global_flag(db, *args)
    elif len(args) == 4:
        await set_family_flag(db, *args)
    else:
        raise TypeError(
            "set_flag(db, key, value) or set_flag(db, family_file_id, flag, enabled, updated_by)"
        )


async def all_flags(db: AsyncSession) -> List[Dict[str, Any]]:
    """Every platform flag with its effective value, for the admin page."""
    stored = {
        k: v for k, v in (
            await db.execute(
                select(AdminKV.key, AdminKV.value_json).where(AdminKV.user_id == GLOBAL_SCOPE)
            )
        ).all()
    }
    out = []
    for key, meta in FEATURE_FLAGS.items():
        value = _stored_value(stored.get(key))
        out.append({
            "key": key,
            "value": default_for(key) if value is None else value,
            "default": bool(meta["default"]),
            "description": meta["description"],
            "is_set": value is not None,
        })
    return out
