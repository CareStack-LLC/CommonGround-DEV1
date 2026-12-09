"""Per-category notification preferences (Settings > Notifications).

Stored on ``UserProfile.notification_categories`` as
``{"email": {category: bool}, "push": {category: bool}}``. A missing key means
"on" (the default), so existing users keep getting everything until they
change a toggle. ``notification_email`` / ``notification_push`` stay as the
"any category on" summary other code already reads.

Honoured by NotificationService (email) and PushNotificationService (push).
A child's help alert (``child_sos``) is a safety message and is ALWAYS
delivered, whatever the preferences say.
"""

from __future__ import annotations

from typing import Any, Optional
from urllib.parse import urlparse

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

CATEGORIES: tuple[str, ...] = (
    "messages",      # co-parent messages
    "schedule",      # schedule events, swaps / change requests
    "exchanges",     # custody exchanges / handoffs
    "payments",      # ClearFund
    "agreements",
    "kidspace",      # KidSpace / child: kid messages, calls, circle, chores
    "aria",          # ARIA weekly digest and tips
    "marketing",
)
CHANNELS: tuple[str, ...] = ("email", "push")

ALWAYS_DELIVERED_TYPES = frozenset({"child_sos"})

_TYPE_CATEGORY = {
    "coparent_message": "messages",
    "parent_child_message": "kidspace",
    "circle_contact_message": "kidspace",
    "kidcoms_call": "kidspace",
    "circle_invite": "kidspace",
    "wallet_gift": "kidspace",
    "circle_contribution": "kidspace",
    "chore_completed": "kidspace",
    "reward_redeemed": "kidspace",
    "aria_intervention": "aria",
    "agreement_change": "agreements",
    "exchange_reminder": "exchanges",
}

# First matching path prefix wins (checked against the URL path).
_PATH_CATEGORY: tuple[tuple[str, str], ...] = (
    ("/messages", "messages"),
    ("/exchanges", "exchanges"),
    ("/custody", "exchanges"),
    ("/handoff", "exchanges"),
    ("/check-in", "exchanges"),
    ("/schedule", "schedule"),
    ("/calendar", "schedule"),
    ("/events", "schedule"),
    ("/swaps", "schedule"),
    ("/payments", "payments"),
    ("/clearfund", "payments"),
    ("/expenses", "payments"),
    ("/wallet", "payments"),
    ("/agreements", "agreements"),
    ("/quick-accords", "agreements"),
    ("/kidspace", "kidspace"),
    ("/kids", "kidspace"),
    ("/my-circle", "kidspace"),
    ("/circle", "kidspace"),
    ("/kidcoms", "kidspace"),
    ("/chores", "kidspace"),
    ("/rewards", "kidspace"),
)


def category_for(
    notification_type: Optional[str] = None,
    url: Optional[str] = None,
    metadata: Optional[dict[str, Any]] = None,
) -> Optional[str]:
    """Best category for a notification; None = uncategorised (master switch only)."""
    meta = metadata or {}
    explicit = meta.get("category")
    if explicit in CATEGORIES:
        return explicit
    if meta.get("kind") == "weekly_digest":
        return "aria"
    if notification_type in _TYPE_CATEGORY:
        return _TYPE_CATEGORY[notification_type]
    if url:
        path = urlparse(url).path if "://" in url else url.split("?", 1)[0]
        path = "/" + path.lstrip("/")
        if "/aria" in path:
            return "aria"
        for prefix, cat in _PATH_CATEGORY:
            if path == prefix or path.startswith(prefix + "/") or path.startswith(prefix + "?"):
                return cat
        # /family-files/{id}/<area>
        parts = [p for p in path.split("/") if p]
        if len(parts) >= 3 and parts[0] == "family-files":
            return category_for(url="/" + "/".join(parts[2:]))
    return None


# Marketing is opt-in: off until the parent turns it on. Everything else
# about their family is on by default.
OPT_IN_CATEGORIES = frozenset({"marketing"})


def resolve(stored: Optional[dict], channel: str, category: str) -> bool:
    """Read one toggle from the stored JSON (default on, except opt-in ones)."""
    default = category not in OPT_IN_CATEGORIES
    if not isinstance(stored, dict):
        return default
    chan = stored.get(channel)
    if not isinstance(chan, dict):
        return default
    val = chan.get(category)
    return default if val is None else bool(val)


async def allows(
    db: AsyncSession,
    user_id: str,
    channel: str,
    notification_type: Optional[str] = None,
    url: Optional[str] = None,
    metadata: Optional[dict[str, Any]] = None,
) -> bool:
    """May we deliver this notification to ``user_id`` over ``channel``?"""
    if notification_type in ALWAYS_DELIVERED_TYPES or (metadata or {}).get("always_deliver"):
        return True
    from app.models.user import UserProfile

    row = (
        await db.execute(
            select(
                UserProfile.notification_email,
                UserProfile.notification_push,
                UserProfile.notification_categories,
            ).where(UserProfile.user_id == user_id)
        )
    ).first()
    category = category_for(notification_type, url, metadata)
    if row is None:
        return category not in OPT_IN_CATEGORIES
    master = row[0] if channel == "email" else row[1]
    if master is False:
        return False
    if category is None:
        return True
    return resolve(row[2], channel, category)
