"""Per-family ARIA settings: what each parent chose, and what applies.

Each parent keeps their own row (``FamilyAriaSettings``). Both parents can see
both rows. When they disagree on a safety setting, the STRICTER choice applies
to the whole family:

* strictness        strict if either parent chose strict
* topics watched    a topic is watched if either parent watches it
* child signal      on unless both parents turned it off

The weekly digest and notification channels are personal: each parent's own
row decides what that parent receives. A change by one parent is told to the
other parent.

Also here: ``notify_parent``, the one way ARIA family features tell a parent
something (in-app always; push and email by that parent's preferences).
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import asdict, dataclass
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.family_aria_settings import FamilyAriaSettings
from app.models.family_file import FamilyFile

logger = logging.getLogger(__name__)

STANDARD = "standard"
STRICT = "strict"
STRICTNESS_VALUES = (STANDARD, STRICT)

# Safety settings (merged, stricter wins) and personal settings (per parent).
SAFETY_FIELDS = (
    "strictness", "watch_court_talk", "watch_disparaging", "watch_adult_topics",
    "child_wellbeing_signal",
)
PERSONAL_FIELDS = ("weekly_digest", "notify_push", "notify_email")
ALL_FIELDS = SAFETY_FIELDS + PERSONAL_FIELDS

DEFAULTS: Dict[str, Any] = {
    "strictness": STANDARD,
    "watch_court_talk": True,
    "watch_disparaging": True,
    "watch_adult_topics": True,
    "child_wellbeing_signal": True,
    "weekly_digest": True,
    "notify_push": True,
    "notify_email": True,
}

FIELD_LABELS = {
    "strictness": "how strict ARIA is",
    "watch_court_talk": "watching for court or legal talk on calls",
    "watch_disparaging": "watching for talking down a parent on calls",
    "watch_adult_topics": "watching for adult topics on calls",
    "child_wellbeing_signal": "the child wellbeing signal",
}

# Parent-child call policy rule -> the setting that switches it on.
# ``threat_or_abuse`` is always watched and has no switch.
TOPIC_RULES = {
    "court_pressure": "watch_court_talk",
    "disparaging_other_parent": "watch_disparaging",
    "adult_topics": "watch_adult_topics",
}


@dataclass(frozen=True)
class Effective:
    """The settings that apply to the family right now."""

    strictness: str = STANDARD
    watch_court_talk: bool = True
    watch_disparaging: bool = True
    watch_adult_topics: bool = True
    child_wellbeing_signal: bool = True

    @property
    def strict(self) -> bool:
        return self.strictness == STRICT

    def watches(self, rule: str) -> bool:
        field = TOPIC_RULES.get(rule)
        return True if field is None else bool(getattr(self, field))


DEFAULT_EFFECTIVE = Effective()


def _value(row: Optional[FamilyAriaSettings], field: str) -> Any:
    if row is None:
        return DEFAULTS[field]
    v = getattr(row, field, None)
    return DEFAULTS[field] if v is None else v


def merge(rows: List[Optional[FamilyAriaSettings]]) -> Effective:
    """Stricter wins. A parent with no row counts as the defaults."""
    rows = list(rows) or [None]
    return Effective(
        strictness=STRICT if any(_value(r, "strictness") == STRICT for r in rows) else STANDARD,
        watch_court_talk=any(_value(r, "watch_court_talk") for r in rows),
        watch_disparaging=any(_value(r, "watch_disparaging") for r in rows),
        watch_adult_topics=any(_value(r, "watch_adult_topics") for r in rows),
        child_wellbeing_signal=any(_value(r, "child_wellbeing_signal") for r in rows),
    )


def as_dict(row: Optional[FamilyAriaSettings]) -> Dict[str, Any]:
    return {f: _value(row, f) for f in ALL_FIELDS}


# ---------------------------------------------------------------------------
# Reading
# ---------------------------------------------------------------------------

# family_file_id -> (expires_at, Effective). Lets the chat guard apply the
# family's strictness without a database session of its own.
_CACHE: Dict[str, Tuple[float, Effective]] = {}
_CACHE_TTL_S = 60.0


def _remember(family_file_id: str, eff: Effective) -> None:
    _CACHE[str(family_file_id)] = (time.monotonic() + _CACHE_TTL_S, eff)


def forget(family_file_id: str) -> None:
    _CACHE.pop(str(family_file_id), None)


async def _family(db: AsyncSession, family_file_id: str) -> Optional[FamilyFile]:
    return (await db.execute(
        select(FamilyFile).where(FamilyFile.id == str(family_file_id))
    )).scalar_one_or_none()


def parent_ids(fam: FamilyFile) -> List[str]:
    return [str(p) for p in (fam.parent_a_id, fam.parent_b_id) if p]


async def rows_for_family(db: AsyncSession, family_file_id: str) -> Dict[str, FamilyAriaSettings]:
    rows = (await db.execute(
        select(FamilyAriaSettings).where(FamilyAriaSettings.family_file_id == str(family_file_id))
    )).scalars().all()
    return {str(r.user_id): r for r in rows}


async def effective(db: AsyncSession, family_file_id: str) -> Effective:
    """What applies to the family. Any error -> the defaults (never weaker)."""
    try:
        fam = await _family(db, family_file_id)
        rows = await rows_for_family(db, family_file_id)
        parents = parent_ids(fam) if fam is not None else list(rows)
        eff = merge([rows.get(p) for p in parents] or [None])
    except Exception as exc:  # noqa: BLE001 - defaults are the standard protection
        logger.warning("aria settings: lookup failed for %s: %s", family_file_id, exc)
        return DEFAULT_EFFECTIVE
    _remember(family_file_id, eff)
    return eff


async def cached_effective(family_file_id: str) -> Effective:
    """For callers without a session (the chat guard). Cache, then a short
    lookup on its own session; on any failure, the defaults."""
    hit = _CACHE.get(str(family_file_id))
    if hit and hit[0] > time.monotonic():
        return hit[1]
    try:
        from app.core.database import AsyncSessionLocal

        async def _load() -> Effective:
            async with AsyncSessionLocal() as db:
                return await effective(db, family_file_id)

        return await asyncio.wait_for(_load(), timeout=1.5)
    except Exception as exc:  # noqa: BLE001
        logger.info("aria settings: no session for cached lookup (%s); using defaults", exc)
        return DEFAULT_EFFECTIVE


async def personal(db: AsyncSession, family_file_id: str, user_id: str) -> Dict[str, Any]:
    row = (await rows_for_family(db, family_file_id)).get(str(user_id))
    return as_dict(row)


# ---------------------------------------------------------------------------
# Writing
# ---------------------------------------------------------------------------

def _clean(changes: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for key, value in changes.items():
        if key not in ALL_FIELDS or value is None:
            continue
        if key == "strictness":
            if value not in STRICTNESS_VALUES:
                raise ValueError("strictness must be 'standard' or 'strict'")
            out[key] = value
        else:
            out[key] = bool(value)
    return out


async def update(
    db: AsyncSession, fam: FamilyFile, user_id: str, changes: Dict[str, Any]
) -> FamilyAriaSettings:
    """Save one parent's choices and tell the other parent about safety changes."""
    if str(user_id) not in parent_ids(fam):
        raise PermissionError("Only a parent on this family file can change these settings")
    clean = _clean(changes)
    rows = await rows_for_family(db, fam.id)
    row = rows.get(str(user_id))
    if row is None:
        row = FamilyAriaSettings(family_file_id=str(fam.id), user_id=str(user_id), **DEFAULTS)
        db.add(row)
    before = as_dict(row)
    for key, value in clean.items():
        setattr(row, key, value)
    await db.flush()
    forget(fam.id)

    changed = [k for k in SAFETY_FIELDS if before[k] != _value(row, k)]
    if changed:
        await _tell_other_parent(db, fam, str(user_id), changed)
    await db.commit()
    return row


async def _tell_other_parent(db: AsyncSession, fam: FamilyFile, user_id: str, changed: List[str]) -> None:
    others = [p for p in parent_ids(fam) if p != user_id]
    if not others:
        return
    what = "; ".join(FIELD_LABELS[k] for k in changed)
    body = (
        f"The other parent changed ARIA's call and message settings ({what}). "
        "When your choices differ, the stricter one applies. You can see both "
        "parents' choices in ARIA settings."
    )
    for other in others:
        await notify_parent(
            db, user_id=other, family_file_id=str(fam.id),
            title="ARIA settings changed", body=body,
            action_url=f"/family-files/{fam.id}/aria",
            metadata={"kind": "aria_settings_changed", "fields": changed},
            notification_type="other", push=False,
        )


# ---------------------------------------------------------------------------
# Telling a parent
# ---------------------------------------------------------------------------

async def notify_parent(
    db: AsyncSession, *, user_id: str, family_file_id: str, title: str, body: str,
    action_url: Optional[str], metadata: Optional[dict] = None,
    notification_type: str = "aria_intervention", push: bool = True, email: bool = True,
    push_tag: Optional[str] = None,
) -> bool:
    """In-app always; push and email when this parent allows them. Best-effort:
    returns False (and logs) when the in-app notification could not be saved."""
    try:
        prefs = await personal(db, family_file_id, user_id)
    except Exception:  # noqa: BLE001
        prefs = dict(DEFAULTS)
    try:
        from app.services.notification_service import NotificationService

        await NotificationService().create(
            db, user_id=str(user_id), notification_type=notification_type, title=title,
            body=body, action_url=action_url, family_file_id=str(family_file_id),
            metadata=metadata or {}, send_email=bool(email and prefs["notify_email"]),
        )
    except Exception as exc:  # noqa: BLE001
        logger.error("aria family: notification failed: %s", exc)
        return False
    if push and prefs["notify_push"]:
        try:
            from app.services.push import push_service

            if push_service.is_configured:
                await push_service.send_notification(
                    db, str(user_id), title, body, url=action_url, tag=push_tag,
                    data={k: v for k, v in (metadata or {}).items() if isinstance(v, (str, int, bool))},
                )
        except Exception as exc:  # noqa: BLE001
            logger.warning("aria family: push failed: %s", exc)
    return True


def public_view(eff: Effective) -> Dict[str, Any]:
    return asdict(eff)
