"""Resolve a consumer plan to the Stripe price of the account in use."""
from typing import Optional, Tuple

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.subscription import SubscriptionPlan

PAID_CONSUMER_PLANS = ("plus", "complete")


def _normalise_period(billing_cycle: Optional[str]) -> str:
    return "annual" if (billing_cycle or "").lower() in ("annual", "annually", "year", "yearly") else "monthly"


async def resolve_signup_price(
    db: AsyncSession,
    plan_code: Optional[str],
    billing_cycle: Optional[str] = None,
    legacy_price_id: Optional[str] = None,
) -> Tuple[Optional[str], Optional[str]]:
    """Return (price_id, plan_code) for a paid sign-up, or (None, None) for free.

    Prices come from the subscription_plans table, falling back to the
    hardcoded catalogue. A legacy price id from an old client is only honoured
    if it belongs to a known paid plan; anything else signs up free rather than
    sending an unknown price to Stripe.
    """
    if plan_code:
        if plan_code not in PAID_CONSUMER_PLANS:
            return None, None
        period = _normalise_period(billing_cycle)
        row = (await db.execute(
            select(SubscriptionPlan).where(SubscriptionPlan.plan_code == plan_code)
        )).scalars().first()
        price = None
        if row:
            price = row.stripe_price_id_annual if period == "annual" else row.stripe_price_id_monthly
        if not price:
            from app.api.v1.endpoints.subscriptions import HARDCODED_PLANS
            fallback = next((p for p in HARDCODED_PLANS if p.plan_code == plan_code), None)
            if fallback:
                price = fallback.stripe_price_id_annual if period == "annual" else fallback.stripe_price_id_monthly
        return (price, plan_code) if price else (None, None)

    if legacy_price_id:
        row = (await db.execute(
            select(SubscriptionPlan).where(
                (SubscriptionPlan.stripe_price_id_monthly == legacy_price_id)
                | (SubscriptionPlan.stripe_price_id_annual == legacy_price_id)
            )
        )).scalars().first()
        if row and row.plan_code in PAID_CONSUMER_PLANS:
            return legacy_price_id, row.plan_code
    return None, None
