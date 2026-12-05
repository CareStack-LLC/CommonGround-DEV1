"""Parent subscription plumbing: price resolution, tier mapping, gating."""
import types

import pytest

from app.api.v1.endpoints import webhook
from app.api.v1.endpoints.subscriptions import HARDCODED_PLANS
from app.services.feature_gate import _effective_tier_for_profile
from app.services.plan_prices import resolve_signup_price


class _EmptyDB:
    """AsyncSession stand-in whose queries find no subscription_plans rows."""

    async def execute(self, *_a, **_k):
        return types.SimpleNamespace(scalars=lambda: types.SimpleNamespace(first=lambda: None))


def test_fallback_catalogue_uses_current_stripe_account():
    for plan in HARDCODED_PLANS:
        for pid in (plan.stripe_price_id_monthly, plan.stripe_price_id_annual):
            assert pid is None or "B3EXvvERPf" in pid, (plan.plan_code, pid)


@pytest.mark.asyncio
async def test_signup_price_resolution_falls_back_to_catalogue():
    db = _EmptyDB()
    assert await resolve_signup_price(db, "plus", "monthly") == ("price_1T7WgnB3EXvvERPfcpZeMSSH", "plus")
    assert await resolve_signup_price(db, "complete", "annual") == ("price_1T7WgoB3EXvvERPfmDy9KtDh", "complete")
    assert await resolve_signup_price(db, "web_starter", "monthly") == (None, None)
    # An unknown legacy price id (e.g. from the old Stripe account) signs up free.
    assert await resolve_signup_price(db, None, None, "price_1TE0bXBJIivbOFX70Ysv656Q") == (None, None)


@pytest.mark.asyncio
async def test_tier_mapping_uses_product_and_keeps_tier_when_unknown():
    db = _EmptyDB()
    assert await webhook._get_tier_from_price_id(db, "price_1T7WgnB3EXvvERPfcpZeMSSH") == "plus"
    assert await webhook._get_tier_from_price_id(db, "price_new", "prod_U5i6lsgC2mOHxn") == "complete"
    assert await webhook._get_tier_from_price_id(db, "price_unknown", "prod_unknown", "plus") == "plus"


@pytest.mark.parametrize("status,expected", [
    ("active", "plus"), ("trialing", "plus"), ("cancelling", "plus"),
    ("incomplete", "web_starter"), ("past_due", "web_starter"),
])
def test_gating_by_status(status, expected):
    profile = types.SimpleNamespace(subscription_tier="plus", subscription_status=status, active_grant_id=None)
    assert _effective_tier_for_profile(profile) == expected
