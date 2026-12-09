"""
Plans and feature gates: the single source of truth for what each plan includes.

Three plans (codes are what Stripe and `user_profiles.subscription_tier` hold):

* ``web_starter`` (free)  basic communication and tracking, minimal server cost.
* ``plus``                automation, and parents and kids talking (KidSpace).
* ``complete``            everything, including people outside the family
                          (Circle), supervised visits, court-ready reports and
                          professional access.

``FEATURE_MATRIX`` maps every feature key to its value on each plan: a bool for
on/off features, an int for numeric limits, a string for enumerated limits.
``frontend/lib/plans/plan-matrix.json`` mirrors ``plan_matrix()``; a backend
test fails if the two differ. Regenerate the JSON with::

    python -m app.services.feature_gate > ../frontend/lib/plans/plan-matrix.json

Whose plan applies
------------------
A family is covered by the best plan either parent holds: one subscription
unlocks the family's shared features for both parents and the children. So a
check about a family (``family_file_id`` known) resolves to
``max(user's own plan, either parent's plan on that family)``. A check with no
family in play (e.g. creating a new family file) uses the user's own plan.

Per-family feature flags (``services/feature_flags``) apply on top: a flag can
only further restrict, never grant beyond the plan.

Enforcement
-----------
Server-side, always. Endpoints use ``require_feature(key)`` (a FastAPI
dependency for user-scoped checks) or ``await ensure_family_feature(db, user,
family_file_id, key)`` / ``await ensure_family_plan(db, family_file_id, key)``
(for child and Circle surfaces with no parent user). A refusal is HTTP 402 with
``code = "plan_upgrade_required"`` plus ``feature`` and ``required_plan``.
"""

from __future__ import annotations

import json
import time
from collections import defaultdict
from typing import TYPE_CHECKING, Any, Dict, Iterable, List, Optional, Union

from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

if TYPE_CHECKING:
    from app.models.user import User


# ── KidSpace / Circle call caps ────────────────────────────────────────────
# Enforced in the circle_call service.
KIDSPACE_MAX_CALL_MINUTES = 120   # Hard 2-hour ceiling per call
KIDSPACE_DAILY_CALL_LIMIT = 5     # Default calls/day per contact-child pair

PLAN_UPGRADE_REQUIRED = "plan_upgrade_required"

# ── Plans (prices are config; changing them is the owner's decision) ───────
PLAN_ORDER: List[str] = ["web_starter", "plus", "complete"]

PLANS: List[Dict[str, Any]] = [
    {
        "code": "web_starter",
        "name": "Web Starter",
        "price_monthly": 0.0,
        "price_annual": 0.0,
        "trial_days": 0,
    },
    {
        "code": "plus",
        "name": "Plus",
        "price_monthly": 17.99,
        "price_annual": 199.99,
        "trial_days": 14,
    },
    {
        "code": "complete",
        "name": "Complete",
        "price_monthly": 34.99,
        "price_annual": 349.99,
        "trial_days": 14,
    },
]

# Older plan codes still found on some rows.
LEGACY_TIER_ALIASES: Dict[str, str] = {
    "starter": "web_starter",
    "free": "web_starter",
    "essential": "web_starter",
    "family_plus": "complete",
}

TIER_HIERARCHY: Dict[str, int] = {code: i for i, code in enumerate(PLAN_ORDER)}
TIER_DISPLAY_NAMES: Dict[str, str] = {p["code"]: p["name"] for p in PLANS}
for _legacy, _canonical in LEGACY_TIER_ALIASES.items():
    TIER_HIERARCHY[_legacy] = TIER_HIERARCHY[_canonical]
    TIER_DISPLAY_NAMES[_legacy] = TIER_DISPLAY_NAMES[_canonical]


def _tiers(free: Any, plus: Any, complete: Any) -> Dict[str, Any]:
    return {"web_starter": free, "plus": plus, "complete": complete}


_FREE = _tiers(True, True, True)
_PLUS = _tiers(False, True, True)
_COMPLETE = _tiers(False, False, True)

# ── The matrix ─────────────────────────────────────────────────────────────
FEATURE_MATRIX: Dict[str, Dict[str, Any]] = {
    # Web Starter: basic communication and tracking
    "messaging": _FREE,                 # messages with the other parent
    "aria_safety_check": _FREE,         # pattern check on every message; threats blocked
    "manual_calendar": _FREE,
    "silent_handoff": _FREE,            # handoff GPS check-in
    "custody_tracker": _FREE,
    "clearfund_expense_log": _FREE,     # log and split expenses (no card payments)
    "agreement_builder": _FREE,         # build the agreement; the schedule and custody
                                        # tracker come from it (its PDF export is exports_pdf)
    # Plus: automation
    "aria_rewrites": _PLUS,             # AI-suggested rewrites of flagged messages
    "auto_scheduling": _PLUS,           # schedule from an agreement / court-order import
    "reminders": _PLUS,
    "clearfund_payments": _PLUS,        # card payments and payouts
    "expense_approval": _PLUS,
    "exports_pdf": _PLUS,
    "quick_accords": _PLUS,             # QuickAccords (short side agreements)
    "parent_calls": _PLUS,              # voice/video with the other parent
    # Plus: parents and kids talk (KidSpace)
    "kidspace": _PLUS,                  # child logins, chat with parents
    "kidspace_calls": _PLUS,            # monitored parent-child calls
    "kidspace_games": _PLUS,
    "kidspace_library": _PLUS,          # original shorts library
    "screen_time": _PLUS,
    # Complete: outside the family, and court
    "circle": _COMPLETE,                # approved outside adults: chat + monitored calls
    "watch_together": _COMPLETE,
    "supervised_visits": _COMPLETE,
    "court_reports": _COMPLETE,
    "professional_access": _COMPLETE,
    "priority_support": _COMPLETE,
    # Limits
    "circle_contacts_limit": _tiers(0, 0, 5),
    "family_files_limit": _tiers(1, 1, 3),
    "attachment_quota_mb": _tiers(25, 2048, 10240),
    "attachment_types": _tiers("images", "any", "any"),
    "messages_per_minute": _tiers(10, 30, 30),
    "uploads_per_day": _tiers(10, 100, 200),
}

# Feature keys used by older clients and call sites, mapped to today's keys.
LEGACY_FEATURE_ALIASES: Dict[str, str] = {
    "kidcoms_access": "kidspace",
    "theater_mode": "watch_together",
    "court_reporting": "court_reports",
    "pdf_summaries": "exports_pdf",
    "parent_voice_call": "parent_calls",
    "parent_video_call": "parent_calls",
    "aria_advanced": "aria_rewrites",
    "silent_handoff_gps": "silent_handoff",
    "timebridge_calendar": "manual_calendar",
    "custody_dashboard": "custody_tracker",
    "aria_manual_sentiment": "aria_safety_check",
}

# Kept for code that iterates the old name.
FEATURE_DEFINITIONS = FEATURE_MATRIX


def canonical_feature(feature: str) -> str:
    return LEGACY_FEATURE_ALIASES.get(feature, feature)


def canonical_tier(tier: Optional[str]) -> str:
    if not tier:
        return "web_starter"
    tier = LEGACY_TIER_ALIASES.get(tier, tier)
    return tier if tier in TIER_HIERARCHY else "web_starter"


def best_tier(tiers: Iterable[Optional[str]]) -> str:
    best = "web_starter"
    for t in tiers:
        t = canonical_tier(t)
        if TIER_HIERARCHY[t] > TIER_HIERARCHY[best]:
            best = t
    return best


def value_for(tier: Optional[str], feature: str) -> Any:
    """The value of ``feature`` on ``tier`` (False/0 for unknown features)."""
    definition = FEATURE_MATRIX.get(canonical_feature(feature))
    if definition is None:
        return False
    return definition[canonical_tier(tier)]


def tier_allows(tier: Optional[str], feature: str) -> bool:
    value = value_for(tier, feature)
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value > 0
    return bool(value)


def required_tier(feature: str) -> Optional[str]:
    """The lowest plan on which ``feature`` is on (or has a positive limit)."""
    if canonical_feature(feature) not in FEATURE_MATRIX:
        return None
    for code in PLAN_ORDER:
        if tier_allows(code, feature):
            return code
    return None


def features_for_tier(tier: Optional[str]) -> Dict[str, Any]:
    t = canonical_tier(tier)
    return {key: values[t] for key, values in FEATURE_MATRIX.items()}


def plan_matrix() -> Dict[str, Any]:
    """The matrix as served by GET /subscriptions/plans and mirrored in the frontend."""
    return {
        "plans": [dict(p) for p in PLANS],
        "features": {key: dict(values) for key, values in FEATURE_MATRIX.items()},
    }


def upgrade_message(feature: str) -> str:
    req = required_tier(feature)
    if not req:
        return "This feature is not available."
    plan = next(p for p in PLANS if p["code"] == req)
    return f"This is part of {plan['name']} (${plan['price_monthly']:.2f}/month). Upgrade to use it."


def next_tier(tier: Optional[str]) -> Optional[str]:
    """The plan above ``tier`` (None on the top plan)."""
    i = TIER_HIERARCHY[canonical_tier(tier)]
    return PLAN_ORDER[i + 1] if i + 1 < len(PLAN_ORDER) else None


def upgrade_error(
    feature: str,
    current_tier: Optional[str] = None,
    message: Optional[str] = None,
    required_plan: Optional[str] = None,
) -> HTTPException:
    """HTTP 402 ``plan_upgrade_required`` naming the plan that unlocks ``feature``.

    For limits (sizes, counts, types) pass ``required_plan``: the next plan up.
    """
    req = required_plan or required_tier(feature)
    return HTTPException(
        status_code=status.HTTP_402_PAYMENT_REQUIRED,
        detail={
            "code": PLAN_UPGRADE_REQUIRED,
            "message": message or upgrade_message(feature),
            "feature": canonical_feature(feature),
            "required_plan": req,
            "required_plan_name": TIER_DISPLAY_NAMES.get(req or "", None),
            "current_plan": canonical_tier(current_tier) if current_tier is not None else None,
        },
    )


# ── Tier resolution ────────────────────────────────────────────────────────

def _effective_tier_for_profile(profile: Any) -> str:
    """A profile's plan right now: paid statuses keep the plan, lapsed ones drop to free."""
    if profile is None:
        return "web_starter"
    status_ = getattr(profile, "subscription_status", None)
    tier = getattr(profile, "subscription_tier", None)
    if status_ == "grant" and getattr(profile, "active_grant_id", None):
        return canonical_tier(tier or "plus")
    if status_ in ("active", "trial", "trialing", "cancelling"):
        return canonical_tier(tier)
    # "incomplete": the first payment has not gone through (e.g. a declined
    # card or pending 3DS), so paid features must not unlock yet.
    if status_ in ("past_due", "cancelled", "canceled", "unpaid", "incomplete", "incomplete_expired"):
        return "web_starter"
    return canonical_tier(tier)


_UNLOADED = object()


def _loaded_profile(user: Any, default: Any = None) -> Any:
    """``user.profile`` without triggering a lazy load (which fails under asyncio)."""
    if user is None:
        return None
    try:
        from sqlalchemy import inspect as sa_inspect

        state = sa_inspect(user, raiseerr=False)
        if state is not None and "profile" in state.unloaded:
            return default
    except Exception:  # noqa: BLE001 - plain objects in tests
        pass
    return getattr(user, "profile", None)


async def family_tier(db: AsyncSession, family_file_id: Optional[str]) -> str:
    """The best plan held by either parent on the family file (free if none)."""
    if not family_file_id:
        return "web_starter"
    from app.models.family_file import FamilyFile
    from app.models.user import UserProfile

    fam = (
        await db.execute(
            select(FamilyFile.parent_a_id, FamilyFile.parent_b_id).where(FamilyFile.id == str(family_file_id))
        )
    ).first()
    if fam is None:
        return "web_starter"
    parent_ids = [str(p) for p in fam if p]
    if not parent_ids:
        return "web_starter"
    profiles = (
        await db.execute(select(UserProfile).where(UserProfile.user_id.in_(parent_ids)))
    ).scalars().all()
    return best_tier(_effective_tier_for_profile(p) for p in profiles)


class FeatureGate:
    """Plan checks. Stateless; ``feature_gate`` is the shared instance."""

    @staticmethod
    def get_effective_tier(user: "User") -> str:
        """The user's own plan (grants included; lapsed subscriptions are free).

        Needs ``user.profile`` loaded (``get_current_user`` eager-loads it); an
        unloaded profile counts as free here. ``resolve_tier`` loads it.
        """
        return _effective_tier_for_profile(_loaded_profile(user))

    @staticmethod
    async def own_tier(db: AsyncSession, user: Optional["User"]) -> str:
        """The user's own plan, loading the profile if it isn't loaded yet."""
        if user is None:
            return "web_starter"
        profile = _loaded_profile(user, default=_UNLOADED)
        if profile is _UNLOADED:
            from app.models.user import UserProfile

            profile = (
                await db.execute(select(UserProfile).where(UserProfile.user_id == str(user.id)))
            ).scalar_one_or_none()
        return _effective_tier_for_profile(profile)

    @staticmethod
    async def resolve_tier(db: AsyncSession, user: Optional["User"], family_file_id: Optional[str] = None) -> str:
        own = await FeatureGate.own_tier(db, user)
        if not family_file_id:
            return own
        return best_tier([own, await family_tier(db, family_file_id)])

    @staticmethod
    def has_feature(user: "User", feature: str) -> bool:
        return tier_allows(FeatureGate.get_effective_tier(user), feature)

    @staticmethod
    def get_limit(user: "User", feature: str) -> Union[int, bool, str]:
        value = value_for(FeatureGate.get_effective_tier(user), feature)
        return value

    @staticmethod
    def get_required_tier(feature: str) -> Optional[str]:
        return required_tier(feature)

    @staticmethod
    def get_upgrade_message(feature: str) -> str:
        return upgrade_message(feature)

    @staticmethod
    def compare_tiers(tier1: str, tier2: str) -> int:
        h1 = TIER_HIERARCHY[canonical_tier(tier1)]
        h2 = TIER_HIERARCHY[canonical_tier(tier2)]
        return (h1 > h2) - (h1 < h2)

    @staticmethod
    def is_paid_tier(tier: str) -> bool:
        return TIER_HIERARCHY[canonical_tier(tier)] > 0

    # ── Enforcement ──────────────────────────────────────────────────────

    @staticmethod
    async def ensure_family_feature(
        db: AsyncSession,
        user: Optional["User"],
        family_file_id: Optional[str],
        feature: str,
        flag: Optional[str] = None,
    ) -> str:
        """Raise 402 unless the family's plan (or the user's own) includes ``feature``.

        ``flag``: a per-family rollout flag that must also be on. The plan is
        checked first, so a flag never grants beyond the plan. Returns the
        resolved tier.
        """
        tier = await FeatureGate.resolve_tier(db, user, family_file_id)
        if not tier_allows(tier, feature):
            raise upgrade_error(feature, tier)
        if flag:
            from app.services import feature_flags

            if not await feature_flags.is_enabled(db, family_file_id, flag):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={"code": "feature_not_enabled", "message": "This feature is not turned on for this family yet."},
                )
        return tier

    @staticmethod
    async def ensure_family_plan(db: AsyncSession, family_file_id: Optional[str], feature: str) -> str:
        """For child and Circle callers (no parent user): the family's plan must include ``feature``."""
        return await FeatureGate.ensure_family_feature(db, None, family_file_id, feature)

    @staticmethod
    async def family_has_feature(db: AsyncSession, family_file_id: Optional[str], feature: str) -> bool:
        return tier_allows(await family_tier(db, family_file_id), feature)

    @staticmethod
    async def family_limit(db: AsyncSession, user: Optional["User"], family_file_id: Optional[str], feature: str) -> Any:
        return value_for(await FeatureGate.resolve_tier(db, user, family_file_id), feature)

    @staticmethod
    async def enforce_circle_contact_limit(db: AsyncSession, user: "User", family_file_id: str) -> None:
        """Raise 402 if the family's plan has no Circle, 409 if the family is at its limit."""
        from sqlalchemy import func

        from app.models.circle import CircleContact

        tier = await FeatureGate.resolve_tier(db, user, family_file_id)
        if not tier_allows(tier, "circle"):
            raise upgrade_error("circle", tier)
        limit = value_for(tier, "circle_contacts_limit")
        existing = (
            await db.execute(
                select(func.count(CircleContact.id)).where(
                    CircleContact.family_file_id == family_file_id,
                    CircleContact.is_active.is_(True),
                )
            )
        ).scalar() or 0
        if existing >= limit:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "plan_limit_reached",
                    "message": (
                        f"Your plan includes up to {limit} Circle contacts. "
                        "Remove one before adding another."
                    ),
                    "feature": "circle_contacts_limit",
                    "limit": limit,
                },
            )

    @staticmethod
    async def enforce_attachment_plan(
        db: AsyncSession,
        user: "User",
        family_file_id: str,
        file_category: Optional[str],
        file_size: int,
    ) -> str:
        """Check a message attachment against the family's plan before storing it.

        Web Starter: images only, 25 MB total per family, 10 uploads a day.
        Raises 429 (daily uploads), 402 (type or quota needs a higher plan) or
        409 (quota full on the top plan). Returns the resolved tier.
        """
        from sqlalchemy import func

        from app.models.message_attachment import MessageAttachment

        tier = await FeatureGate.resolve_tier(db, user, family_file_id)
        if value_for(tier, "attachment_types") == "images" and file_category != "image":
            raise upgrade_error(
                "attachment_types",
                tier,
                message="On Web Starter you can attach photos. Videos, audio and documents are part of Plus.",
                required_plan=next_tier(tier),
            )
        quota_bytes = int(value_for(tier, "attachment_quota_mb")) * 1024 * 1024
        used = (
            await db.execute(
                select(func.coalesce(func.sum(MessageAttachment.file_size), 0)).where(
                    MessageAttachment.family_file_id == family_file_id
                )
            )
        ).scalar() or 0
        if used + file_size > quota_bytes:
            quota_mb = int(value_for(tier, "attachment_quota_mb"))
            if tier != PLAN_ORDER[-1]:
                raise upgrade_error(
                    "attachment_quota_mb",
                    tier,
                    message=f"Your family has used its {quota_mb} MB of attachments. Upgrade for more space.",
                    required_plan=next_tier(tier),
                )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "plan_limit_reached",
                    "message": f"Your family has used its {quota_mb} MB of attachments.",
                    "feature": "attachment_quota_mb",
                    "limit": quota_mb,
                },
            )
        enforce_plan_rate(str(user.id), tier, "uploads_per_day")
        return tier

    @staticmethod
    async def enforce_family_file_limit(db: AsyncSession, user: "User") -> None:
        """Raise before creating a family file beyond the user's own plan limit.

        Counts the user's non-archived family files (as either parent).
        Joining a co-parent's family by invitation is never blocked.
        """
        from sqlalchemy import func, or_

        from app.models.family_file import FamilyFile

        tier = await FeatureGate.own_tier(db, user)
        limit = int(value_for(tier, "family_files_limit"))
        existing = (
            await db.execute(
                select(func.count(FamilyFile.id)).where(
                    or_(FamilyFile.parent_a_id == str(user.id), FamilyFile.parent_b_id == str(user.id)),
                    FamilyFile.status != "archived",
                )
            )
        ).scalar() or 0
        if existing < limit:
            return
        best = PLAN_ORDER[-1]
        best_limit = int(FEATURE_MATRIX["family_files_limit"][best])
        if limit < best_limit:
            plural = "s" if limit != 1 else ""
            raise HTTPException(
                status_code=status.HTTP_402_PAYMENT_REQUIRED,
                detail={
                    "code": PLAN_UPGRADE_REQUIRED,
                    "message": (
                        f"Your plan includes {limit} family file{plural}. "
                        f"{TIER_DISPLAY_NAMES[best]} includes up to {best_limit}."
                    ),
                    "feature": "family_files_limit",
                    "required_plan": best,
                    "required_plan_name": TIER_DISPLAY_NAMES[best],
                    "current_plan": tier,
                    "limit": limit,
                },
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "plan_limit_reached",
                "message": f"You have {existing} family files, the most any plan includes.",
                "feature": "family_files_limit",
                "limit": limit,
            },
        )

    @staticmethod
    async def check_feature_or_raise(user: "User", feature: str, error_class: type = None) -> None:
        if not FeatureGate.has_feature(user, feature):
            if error_class:
                raise error_class(upgrade_message(feature))
            raise upgrade_error(feature, FeatureGate.get_effective_tier(user))


feature_gate = FeatureGate()

CHILD_PAUSED_MESSAGE = "KidSpace is paused right now. Ask a grown-up to check the family plan."
CIRCLE_PAUSED_MESSAGE = "Circle isn't on for this family right now. The parents can turn it back on."


async def ensure_child_surface(db: AsyncSession, family_file_id: Optional[str], feature: str = "kidspace") -> None:
    """Child-authenticated requests: the family's plan must include KidSpace (fail closed)."""
    tier = await family_tier(db, family_file_id)
    if not tier_allows(tier, feature):
        raise upgrade_error(feature, tier, message=CHILD_PAUSED_MESSAGE)


async def ensure_circle_surface(db: AsyncSession, family_file_id: Optional[str]) -> None:
    """Circle-contact requests: the family's plan must include Circle (fail closed)."""
    tier = await family_tier(db, family_file_id)
    if not tier_allows(tier, "circle"):
        raise upgrade_error("circle", tier, message=CIRCLE_PAUSED_MESSAGE)


def require_feature(feature: str):
    """FastAPI dependency: the signed-in parent's own plan must include ``feature``.

    Use ``ensure_family_feature`` instead when the route names a family file,
    so a co-parent's plan counts.
    """
    if canonical_feature(feature) not in FEATURE_MATRIX:
        raise ValueError(f"Unknown feature: {feature}")

    from app.core.security import get_current_user

    async def _dep(current_user: "User" = Depends(get_current_user)) -> "User":
        tier = FeatureGate.get_effective_tier(current_user)
        if not tier_allows(tier, feature):
            raise upgrade_error(feature, tier)
        return current_user

    return _dep


# ── Per-user plan rate limits (free-tier cost control) ─────────────────────
# In-memory sliding windows per process. Good enough to cap cost per account
# on a single instance; with several instances each one enforces its own copy.
_RATE_WINDOWS: Dict[str, List[float]] = defaultdict(list)
_RATE_BUCKETS = {"messages_per_minute": 60, "uploads_per_day": 86400}


def enforce_plan_rate(user_id: str, tier: str, bucket: str) -> None:
    """Raise 429 ``plan_rate_limited`` when ``user_id`` exceeds the plan's ``bucket`` limit."""
    window = _RATE_BUCKETS[bucket]
    limit = int(value_for(tier, bucket))
    key = f"{bucket}:{user_id}"
    now = time.time()
    hits = [t for t in _RATE_WINDOWS[key] if t > now - window]
    if len(hits) >= limit:
        retry = max(1, int(hits[0] + window - now) + 1)
        _RATE_WINDOWS[key] = hits
        upgrade = "" if TIER_HIERARCHY[canonical_tier(tier)] > 0 else " Paid plans allow more."
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "code": "plan_rate_limited",
                "message": f"You've reached your plan's limit for now. Try again in {retry} seconds.{upgrade}",
                "bucket": bucket,
                "limit": limit,
            },
            headers={"Retry-After": str(retry)},
        )
    hits.append(now)
    _RATE_WINDOWS[key] = hits


def reset_plan_rates() -> None:
    """Tests only."""
    _RATE_WINDOWS.clear()


if __name__ == "__main__":  # pragma: no cover
    print(json.dumps(plan_matrix(), indent=2))
