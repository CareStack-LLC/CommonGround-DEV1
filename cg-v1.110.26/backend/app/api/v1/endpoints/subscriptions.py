"""
Subscription management endpoints.

Handles:
- Listing subscription plans
- Getting current subscription status
- Creating Stripe Checkout sessions
- Creating Stripe Customer Portal sessions
- Cancelling and reactivating subscriptions
"""

import asyncio
import logging
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user, block_in_production
from app.models.user import User
from app.models.subscription import SubscriptionPlan, GrantRedemption
from app.schemas.subscription import (
    PlanResponse,
    PlansListResponse,
    SubscriptionStatusResponse,
    CheckoutRequest,
    CheckoutSessionResponse,
    PortalSessionRequest,
    PortalSessionResponse,
    CancelSubscriptionRequest,
    CancelSubscriptionResponse,
    ReactivateSubscriptionResponse,
    FeatureAccessResponse,
    FeaturesListResponse,
)
from app.services.feature_gate import (
    FEATURE_MATRIX,
    PLANS,
    TIER_DISPLAY_NAMES,
    canonical_feature,
    feature_gate,
    features_for_tier,
    plan_matrix,
    required_tier,
    tier_allows,
    value_for,
)
from app.services.stripe_service import stripe_service

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)

router = APIRouter()

# Outdated Stripe Price ID that must be bypassed if found in DB
OLD_PRICE_ID = "price_1SpxbpBQiJH5qPMu2hVbTv2F"

# Fallback Stripe IDs (used when a subscription_plans row is missing) for the
# account production uses: acct_1T7SY5B3EXvvERPf ("CommonGround").
_PLAN_COPY = {
    "web_starter": dict(
        id="plan_web_starter_001",
        description="Talk and keep track, free.",
        badge=None,
        stripe_price_id_monthly="price_1T7WgnB3EXvvERPfyu40gtfE",
        stripe_price_id_annual=None,
        stripe_product_id="prod_U5i6vWb4ktGrTN",
    ),
    "plus": dict(
        id="plan_plus_001",
        description="Automation, and time with your kids in KidSpace.",
        badge="Most Popular",
        stripe_price_id_monthly="price_1T7WgnB3EXvvERPfcpZeMSSH",
        stripe_price_id_annual="price_1T7WgnB3EXvvERPfe7NNFlru",
        stripe_product_id="prod_U5i6Efw49ipfb3",
    ),
    "complete": dict(
        id="plan_complete_001",
        description="Everything, including Circle, supervised visits and printable reports.",
        badge="Best Value",
        stripe_price_id_monthly="price_1T7WgoB3EXvvERPfDm7qKpBN",
        stripe_price_id_annual="price_1T7WgoB3EXvvERPfmDy9KtDh",
        stripe_product_id="prod_U5i6lsgC2mOHxn",
    ),
}

# Stripe IDs live here; names, prices and features come from feature_gate.
HARDCODED_PLANS = [
    PlanResponse(
        plan_code=p["code"],
        display_name=p["name"],
        price_monthly=p["price_monthly"],
        price_annual=p["price_annual"],
        features=features_for_tier(p["code"]),
        trial_days=p["trial_days"],
        display_order=i,
        **_PLAN_COPY[p["code"]],
    )
    for i, p in enumerate(PLANS)
]


# =============================================================================
# Plan Listing
# =============================================================================


@router.get("/plans", response_model=PlansListResponse)
async def list_subscription_plans(
    db: AsyncSession = Depends(get_db)
):
    """
    List the plans and the full plan matrix.

    Names, prices and features always come from feature_gate (the single
    source of truth); a DB plan row only supplies Stripe IDs, badge and copy.
    """
    plans = list(HARDCODED_PLANS)
    try:
        result = await db.execute(
            select(SubscriptionPlan)
            .where(SubscriptionPlan.is_active == True)  # noqa: E712
            .order_by(SubscriptionPlan.display_order)
        )
        rows = {row.plan_code: row for row in result.scalars().all()}
        merged = []
        for plan in plans:
            row = rows.get(plan.plan_code)
            if row is not None:
                plan = plan.model_copy(update={
                    "id": str(row.id),
                    "description": row.description or plan.description,
                    "badge": row.badge,
                    "stripe_price_id_monthly": row.stripe_price_id_monthly or plan.stripe_price_id_monthly,
                    "stripe_price_id_annual": row.stripe_price_id_annual or plan.stripe_price_id_annual,
                    "stripe_product_id": row.stripe_product_id or plan.stripe_product_id,
                })
            merged.append(plan)
        plans = merged
    except Exception as e:
        logger.warning(f"Failed to fetch plans from database: {e}")

    return PlansListResponse(plans=plans, matrix=plan_matrix())


# =============================================================================
# Current Subscription Status
# =============================================================================


@router.get("/current", response_model=SubscriptionStatusResponse)
async def get_current_subscription(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get the current user's subscription status.

    Returns tier, status, features, and any active grant information.
    """
    profile = current_user.profile
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found"
        )

    # =========================================================================
    # Proactive Stripe Synchronization
    # =========================================================================
    # If the user has a Stripe Customer ID, check Stripe to ensure local DB is sync'd.
    # This ensures that after a successful checkout, the dashboard updates immediately.
    if profile.stripe_customer_id:
        try:
            logger.info(f"Proactively syncing subscription for customer {profile.stripe_customer_id}")
            existing_subs = await stripe_service.get_customer_subscriptions(profile.stripe_customer_id)
            
            # Find the most relevant active/trialing subscription
            active_subs = [s for s in existing_subs if s["status"] in ("active", "trialing", "past_due")]
            
            if active_subs:
                sub = active_subs[0]
                stripe_sub_id = sub["id"]
                stripe_status = sub["status"]
                stripe_price_id = sub.get("price_id")
                
                # Update local DB if Stripe has new information
                needs_update = False
                
                # Check status/ID sync
                if profile.stripe_subscription_id != stripe_sub_id:
                    profile.stripe_subscription_id = stripe_sub_id
                    needs_update = True
                
                if profile.subscription_status != stripe_status:
                    profile.subscription_status = stripe_status
                    needs_update = True
                
                # Map Stripe price/product back to our plan code (same resolver
                # as the webhook, so every path agrees).
                from datetime import datetime
                from app.api.v1.endpoints.webhook import _get_tier_from_price_id
                new_tier = await _get_tier_from_price_id(
                    db, stripe_price_id, sub.get("product_id"), profile.subscription_tier
                )
                
                if new_tier and profile.subscription_tier != new_tier:
                    logger.info(f"Sync: Updating user {current_user.id} tier from {profile.subscription_tier} to {new_tier}")
                    profile.subscription_tier = new_tier
                    needs_update = True
                
                # Sync dates if available
                # Stripe gives unix timestamps; the columns are naive-UTC DateTime.
                if sub.get("current_period_start"):
                    start = datetime.utcfromtimestamp(sub["current_period_start"])
                    if profile.subscription_period_start != start:
                        profile.subscription_period_start = start
                        needs_update = True

                if sub.get("current_period_end"):
                    end = datetime.utcfromtimestamp(sub["current_period_end"])
                    if profile.subscription_period_end != end:
                        profile.subscription_period_end = end
                        needs_update = True

                if needs_update:
                    await db.commit()
                    logger.info(f"Successfully sync'd Stripe state for user {current_user.id}")
            else:
                # No active subscriptions in Stripe, but we have one locally?
                if profile.stripe_subscription_id:
                    logger.info(f"Sync: Clearing inactive subscription {profile.stripe_subscription_id} for user {current_user.id}")
                    profile.stripe_subscription_id = None
                    profile.subscription_status = "cancelled"
                    profile.subscription_tier = "web_starter"
                    await db.commit()

        except Exception as e:
            logger.error(f"Failed proactive Stripe sync for user {current_user.id}: {e}")
            capture_error(e)
            # Non-blocking, continue with local data if sync fails
            pass

    # Get effective tier (accounting for grants)
    effective_tier = feature_gate.get_effective_tier(current_user)

    # Build feature access map
    features = features_for_tier(effective_tier)

    # Check for active grant
    has_active_grant = False
    grant_nonprofit_name = None
    grant_expires_at = None

    if profile.active_grant_id:
        try:
            result = await db.execute(
                select(GrantRedemption)
                .where(GrantRedemption.id == profile.active_grant_id)
            )
            grant = result.scalar_one_or_none()
            if grant and grant.is_valid:
                has_active_grant = True
                # Load grant code for nonprofit name
                await db.refresh(grant, ["grant_code"])
                if grant.grant_code:
                    grant_nonprofit_name = grant.grant_code.nonprofit_name
                grant_expires_at = grant.expires_at
        except Exception as e:
            # Model-DB drift on grant_redemptions / grant_codes shouldn't
            # take down /subscriptions/current for every authenticated
            # request — it just means we can't surface grant details.
            # Log so we can fix the column later without a user-facing 500.
            logger.warning(
                "Grant lookup for active_grant_id=%s failed: %s",
                profile.active_grant_id, e,
            )
            capture_error(e)

    # Required pydantic fields on SubscriptionStatusResponse — `tier`,
    # `tier_display_name`, and `status` are non-optional. Any of them being
    # None (stale row from before the column gained a default, or a manual
    # INSERT that bypassed the ORM) used to 500 the whole endpoint with a
    # Pydantic ValidationError. Coerce to sensible defaults so the parent
    # dashboard still loads.
    safe_tier = effective_tier or "web_starter"
    safe_status = profile.subscription_status or "trial"

    return SubscriptionStatusResponse(
        tier=safe_tier,
        tier_display_name=TIER_DISPLAY_NAMES.get(safe_tier, safe_tier),
        status=safe_status,
        stripe_subscription_id=profile.stripe_subscription_id,
        period_start=profile.subscription_period_start,
        period_end=profile.subscription_period_end,
        has_active_grant=has_active_grant,
        grant_nonprofit_name=grant_nonprofit_name,
        grant_expires_at=grant_expires_at,
        features=features,
        is_trial=safe_status == "trial",
        trial_ends_at=profile.subscription_period_end if safe_status == "trial" else None,
    )


# =============================================================================
# Checkout
# =============================================================================


class SubscribeResponse(BaseModel):
    """Response for subscribe/checkout endpoint."""
    action: str  # "checkout" or "upgraded"
    checkout_url: Optional[str] = None
    session_id: Optional[str] = None
    new_tier: Optional[str] = None
    message: Optional[str] = None


@router.post("/checkout")
async def create_checkout_session(
    request: CheckoutRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> SubscribeResponse:
    """
    Subscribe to a plan or upgrade existing subscription.

    - If user has NO subscription: Creates Stripe Checkout session
    - If user HAS subscription: Updates it directly (no checkout needed)
    """
    from datetime import datetime

    profile = current_user.profile
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found"
        )

    # No Stripe configured (e.g. a misconfigured deploy): say so, don't 500.
    from app.core.config import settings as _settings
    if not _settings.STRIPE_SECRET_KEY and request.plan_code != "web_starter":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Upgrades aren't available right now. Please try again later.",
        )

    # Validate plan code
    if request.plan_code not in ("web_starter", "plus", "complete"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid plan code. Must be 'web_starter', 'plus', or 'complete'"
        )

    # Get plan for price ID — fall back to HARDCODED_PLANS if DB is empty
    result = await db.execute(
        select(SubscriptionPlan)
        .where(SubscriptionPlan.plan_code == request.plan_code)
    )
    plan = result.scalar_one_or_none()

    fallback_plan = next((p for p in HARDCODED_PLANS if p.plan_code == request.plan_code), None)

    if plan:
        price_id = (
            plan.stripe_price_id_annual if request.period == "annual"
            else plan.stripe_price_id_monthly
        )
        # If DB has outdated price ID, use hardcoded fallback
        if price_id == OLD_PRICE_ID or not price_id:
            logger.warning(f"Outdated or missing price ID in DB for {request.plan_code}. Using fallback.")
            if fallback_plan:
                price_id = (
                    fallback_plan.stripe_price_id_annual if request.period == "annual"
                    else fallback_plan.stripe_price_id_monthly
                )
    elif fallback_plan:
        logger.warning(f"Plan '{request.plan_code}' not in DB. Using hardcoded fallback.")
        price_id = (
            fallback_plan.stripe_price_id_annual if request.period == "annual"
            else fallback_plan.stripe_price_id_monthly
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Plan '{request.plan_code}' not found"
        )

    if not price_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Stripe price not configured for this plan"
        )

    # Ensure customer exists in Stripe (a saved id may belong to another
    # Stripe account or a deleted customer; replace it rather than 500).
    if not await stripe_service.customer_exists(profile.stripe_customer_id):
        if profile.stripe_customer_id:
            logger.warning(
                "Stripe customer %s not found for user %s; creating a new one",
                profile.stripe_customer_id, current_user.id,
            )
            profile.stripe_subscription_id = None
        customer = await stripe_service.create_customer(
            email=current_user.email,
            name=profile.full_name,
            user_id=str(current_user.id),
        )
        profile.stripe_customer_id = customer["id"]
        await db.commit()

    # =========================================================================
    # CRITICAL: Check Stripe directly for existing subscriptions
    # =========================================================================
    existing_subscription_id = None

    logger.info(
        f"Checking subscriptions for customer {profile.stripe_customer_id} "
        f"(user {current_user.id}, email {current_user.email})"
    )

    try:
        existing_subs = await stripe_service.get_customer_subscriptions(
            profile.stripe_customer_id
        )
        logger.info(f"Found {len(existing_subs)} subscriptions for customer: {existing_subs}")

        # Include past_due since that's still an active subscription
        active_subs = [s for s in existing_subs if s["status"] in ("active", "trialing", "past_due")]
        logger.info(f"Active subscriptions (active/trialing/past_due): {len(active_subs)}")

        if active_subs:
            existing_subscription_id = active_subs[0]["id"]
            current_price_id = active_subs[0].get("price_id")

            logger.info(
                f"User has active subscription {existing_subscription_id} "
                f"with price_id {current_price_id}, requested price_id {price_id}"
            )

            # Sync to our DB if needed
            if not profile.stripe_subscription_id:
                profile.stripe_subscription_id = existing_subscription_id
                profile.subscription_status = active_subs[0]["status"]

            # Check if already on this plan
            if current_price_id == price_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"You are already subscribed to the {request.plan_code} plan"
                )

            logger.info(
                f"Will UPGRADE subscription {existing_subscription_id} from "
                f"{current_price_id} to {price_id}"
            )
        else:
            logger.info(f"No active subscriptions found, will create new checkout session")

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"CRITICAL: Failed to check existing subscriptions: {e}", exc_info=True)
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to check subscription status."
        )

    # =========================================================================
    # If user has existing subscription: UPDATE IT (don't create new)
    # =========================================================================
    if existing_subscription_id:
        try:
            updated_sub = await stripe_service.update_subscription_price(
                subscription_id=existing_subscription_id,
                new_price_id=price_id,
                proration_behavior="create_prorations",
            )

            # Update our database
            profile.subscription_tier = request.plan_code
            profile.subscription_status = updated_sub["status"]
            profile.stripe_subscription_id = existing_subscription_id

            if updated_sub.get("current_period_start"):
                profile.subscription_period_start = datetime.fromtimestamp(
                    updated_sub["current_period_start"]
                )
            if updated_sub.get("current_period_end"):
                profile.subscription_period_end = datetime.fromtimestamp(
                    updated_sub["current_period_end"]
                )

            await db.commit()

            logger.info(
                f"UPGRADED subscription {existing_subscription_id} to {request.plan_code} "
                f"for user {current_user.id}"
            )

            return SubscribeResponse(
                action="upgraded",
                new_tier=request.plan_code,
                message=f"Successfully upgraded to {(plan or fallback_plan).display_name}!"
            )

        except Exception as e:
            logger.error(f"Failed to upgrade subscription: {e}")
            capture_error(e)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to upgrade subscription."
            )

    # =========================================================================
    # No existing subscription: Create Stripe Checkout session
    # =========================================================================
    trial_days = (
        (plan or fallback_plan).trial_days or 0
        if profile.subscription_status == "trial" and (plan or fallback_plan)
        else 0
    )

    logger.info(
        f"Creating NEW checkout session: customer={profile.stripe_customer_id}, "
        f"price={price_id}, plan={request.plan_code}"
    )

    try:
        checkout_data = await stripe_service.create_subscription_checkout(
            customer_id=profile.stripe_customer_id,
            price_id=price_id,
            success_url=request.success_url,
            cancel_url=request.cancel_url,
            trial_days=trial_days,
            metadata={"user_id": str(current_user.id), "plan_code": request.plan_code},
        )

        logger.info(
            f"Checkout session created: id={checkout_data['id']}, "
            f"url={checkout_data['url'][:50]}..."
        )

        return SubscribeResponse(
            action="checkout",
            checkout_url=checkout_data["url"],
            session_id=checkout_data["id"]
        )
    except Exception as e:
        logger.error(f"Failed to create checkout session: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create checkout session."
        )


# =============================================================================
# Upgrade/Change Plan
# =============================================================================


class UpgradeRequest(BaseModel):
    """Request to upgrade/change subscription plan."""
    plan_code: str = Field(..., description="Plan to switch to: 'plus' or 'complete'")
    period: str = Field(default="monthly", description="Billing period: 'monthly' or 'annual'")


class UpgradeResponse(BaseModel):
    """Response after plan upgrade."""
    success: bool
    new_tier: str
    message: str


@router.post("/upgrade", response_model=UpgradeResponse)
async def upgrade_subscription(
    request: UpgradeRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Upgrade or change an existing subscription's plan.

    This updates the existing subscription to a new price instead of
    creating a new subscription. Prorations are applied automatically.
    """
    from datetime import datetime

    profile = current_user.profile
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found"
        )

    # No Stripe configured (e.g. a misconfigured deploy): say so, don't 500.
    from app.core.config import settings as _settings
    if not _settings.STRIPE_SECRET_KEY and request.plan_code != "web_starter":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Upgrades aren't available right now. Please try again later.",
        )

    # Validate plan code
    if request.plan_code not in ("web_starter", "plus", "complete"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid plan code. Must be 'web_starter', 'plus', or 'complete'"
        )

    # Must have an existing subscription to upgrade
    subscription_id = profile.stripe_subscription_id

    # If no subscription in DB, check Stripe directly
    if not subscription_id and profile.stripe_customer_id:
        try:
            existing_subs = await stripe_service.get_customer_subscriptions(
                profile.stripe_customer_id
            )
            active_subs = [s for s in existing_subs if s["status"] in ("active", "trialing")]
            if active_subs:
                subscription_id = active_subs[0]["id"]
                profile.stripe_subscription_id = subscription_id
        except Exception as e:
            logger.warning(f"Failed to check existing subscriptions: {e}")

    if not subscription_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active subscription found. Use checkout to subscribe first."
        )

    # Get the new plan's price ID — fall back to HARDCODED_PLANS if DB is empty
    result = await db.execute(
        select(SubscriptionPlan)
        .where(SubscriptionPlan.plan_code == request.plan_code)
    )
    plan = result.scalar_one_or_none()

    fallback_plan = next((p for p in HARDCODED_PLANS if p.plan_code == request.plan_code), None)

    if plan:
        price_id = (
            plan.stripe_price_id_annual if request.period == "annual"
            else plan.stripe_price_id_monthly
        )
        if price_id == OLD_PRICE_ID or not price_id:
            logger.warning(f"Outdated or missing price ID in DB for {request.plan_code}. Using fallback.")
            if fallback_plan:
                price_id = (
                    fallback_plan.stripe_price_id_annual if request.period == "annual"
                    else fallback_plan.stripe_price_id_monthly
                )
    elif fallback_plan:
        logger.warning(f"Plan '{request.plan_code}' not in DB for upgrade. Using hardcoded fallback.")
        price_id = (
            fallback_plan.stripe_price_id_annual if request.period == "annual"
            else fallback_plan.stripe_price_id_monthly
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Plan '{request.plan_code}' not found"
        )

    if not price_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Stripe price not configured for this plan"
        )

    # Update the subscription in Stripe
    try:
        updated_sub = await stripe_service.update_subscription_price(
            subscription_id=subscription_id,
            new_price_id=price_id,
            proration_behavior="create_prorations",  # Charge/credit difference
        )

        # Update our database
        profile.subscription_tier = request.plan_code
        profile.subscription_status = updated_sub["status"]

        if updated_sub.get("current_period_start"):
            profile.subscription_period_start = datetime.fromtimestamp(
                updated_sub["current_period_start"]
            )
        if updated_sub.get("current_period_end"):
            profile.subscription_period_end = datetime.fromtimestamp(
                updated_sub["current_period_end"]
            )

        await db.commit()

        logger.info(
            f"Upgraded subscription {subscription_id} to {request.plan_code} "
            f"for user {current_user.id}"
        )

        return UpgradeResponse(
            success=True,
            new_tier=request.plan_code,
            message=f"Successfully upgraded to {(plan or fallback_plan).display_name}!"
        )

    except Exception as e:
        logger.error(f"Failed to upgrade subscription: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to upgrade subscription."
        )


# =============================================================================
# Customer Portal
# =============================================================================


@router.post("/portal", response_model=PortalSessionResponse)
async def create_customer_portal(
    request: PortalSessionRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Create a Stripe Customer Portal session.

    Allows users to manage their subscription, update payment methods, etc.
    """
    profile = current_user.profile
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found"
        )

    if not profile.stripe_customer_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No Stripe customer found. Subscribe to a plan first."
        )

    portal_url = await stripe_service.create_customer_portal_session(
        customer_id=profile.stripe_customer_id,
        return_url=request.return_url,
    )

    return PortalSessionResponse(portal_url=portal_url)


# =============================================================================
# Cancel & Reactivate
# =============================================================================


@router.post("/cancel", response_model=CancelSubscriptionResponse)
async def cancel_subscription(
    request: CancelSubscriptionRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Cancel the current subscription.

    By default, cancels at period end. Set immediate=true to cancel immediately.
    """
    profile = current_user.profile
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found"
        )

    if not profile.stripe_subscription_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active subscription to cancel"
        )

    result = await stripe_service.cancel_subscription(
        subscription_id=profile.stripe_subscription_id,
        at_period_end=not request.immediate,
    )

    # Update local status
    if request.immediate:
        old_effective_tier = feature_gate.get_effective_tier(current_user)
        profile.subscription_status = "cancelled"
        profile.subscription_tier = "web_starter"
        from app.services.plan_changes import safe_on_plan_change
        await safe_on_plan_change(db, current_user.id, old_effective_tier)
    # Note: If cancelling at period end, Stripe webhook will update status

    await db.commit()

    return CancelSubscriptionResponse(
        cancelled=True,
        cancel_at=result.get("cancel_at"),
        message="Subscription will be cancelled at the end of the billing period."
        if not request.immediate
        else "Subscription cancelled immediately."
    )


@router.post("/reactivate", response_model=ReactivateSubscriptionResponse)
async def reactivate_subscription(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Reactivate a cancelled subscription before it ends.

    Only works if subscription was cancelled to end at period end.
    """
    profile = current_user.profile
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found"
        )

    if not profile.stripe_subscription_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No subscription to reactivate"
        )

    result = await stripe_service.reactivate_subscription(
        subscription_id=profile.stripe_subscription_id,
    )

    if result.get("status") == "active":
        profile.subscription_status = "active"
        await db.commit()

        return ReactivateSubscriptionResponse(
            reactivated=True,
            message="Subscription reactivated successfully."
        )

    return ReactivateSubscriptionResponse(
        reactivated=False,
        message="Unable to reactivate subscription."
    )


# =============================================================================
# Feature Access
# =============================================================================


@router.get("/features/{feature}", response_model=FeatureAccessResponse)
async def check_feature_access(
    feature: str,
    family_file_id: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Check one feature for the current user (and, if given, their family file)."""
    tier = await _tier_for_request(db, current_user, family_file_id)
    has_access = tier_allows(tier, feature)
    return FeatureAccessResponse(
        feature=canonical_feature(feature),
        has_access=has_access,
        current_tier=tier,
        required_tier=required_tier(feature),
        limit=value_for(tier, feature),
        upgrade_message=None if has_access else feature_gate.get_upgrade_message(feature),
    )


@router.get("/features", response_model=FeaturesListResponse)
async def list_features(
    family_file_id: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Every feature's value on the current user's plan.

    With ``family_file_id`` (the user must be a parent on it) the plan is the
    best plan either parent holds, which is what the server enforces for that
    family's features.
    """
    tier = await _tier_for_request(db, current_user, family_file_id)
    return FeaturesListResponse(
        tier=tier,
        own_tier=feature_gate.get_effective_tier(current_user),
        features=features_for_tier(tier),
        required_tiers={key: required_tier(key) for key in FEATURE_MATRIX},
    )


async def _tier_for_request(db: AsyncSession, user: User, family_file_id: Optional[str]) -> str:
    if not family_file_id:
        return feature_gate.get_effective_tier(user)
    from app.models.family_file import FamilyFile

    fam = (
        await db.execute(
            select(FamilyFile.parent_a_id, FamilyFile.parent_b_id).where(FamilyFile.id == family_file_id)
        )
    ).first()
    if fam is None or str(user.id) not in [str(p) for p in fam if p]:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family file not found")
    return await feature_gate.resolve_tier(db, user, family_file_id)


# =============================================================================
# Debug / Verify Stripe Setup
# =============================================================================


@router.get("/debug/stripe-status", dependencies=[Depends(block_in_production)])
async def debug_stripe_status(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Debug endpoint to verify Stripe configuration.

    Returns information about prices, customer, and subscriptions.
    """
    import stripe
    from app.core.config import settings

    stripe.api_key = settings.STRIPE_SECRET_KEY

    profile = current_user.profile
    result = {
        "stripe_configured": bool(settings.STRIPE_SECRET_KEY),
        "customer_id": profile.stripe_customer_id if profile else None,
        "prices": {},
        "customer_subscriptions": [],
        "checkout_sessions": [],
    }

    # Check prices in database
    plans_result = await db.execute(
        select(SubscriptionPlan).where(SubscriptionPlan.is_active == True)
    )
    plans = plans_result.scalars().all()

    for plan in plans:
        price_id = plan.stripe_price_id_monthly
        result["prices"][plan.plan_code] = {
            "price_id": price_id,
            "exists_in_stripe": False,
            "is_recurring": False,
            "error": None,
        }

        if price_id:
            try:
                price = await asyncio.to_thread(stripe.Price.retrieve, price_id)
                result["prices"][plan.plan_code]["exists_in_stripe"] = True
                result["prices"][plan.plan_code]["is_recurring"] = price.type == "recurring"
                result["prices"][plan.plan_code]["unit_amount"] = price.unit_amount
                result["prices"][plan.plan_code]["currency"] = price.currency
            except stripe.error.InvalidRequestError as e:
                result["prices"][plan.plan_code]["error"] = str(e)
            except Exception as e:
                result["prices"][plan.plan_code]["error"] = str(e)

    # Check customer subscriptions
    if profile and profile.stripe_customer_id:
        try:
            subscriptions = await asyncio.to_thread(
                stripe.Subscription.list,
                customer=profile.stripe_customer_id,
                limit=5
            )
            for sub in subscriptions.data:
                # Access items via dict-style (sub["items"]) not attribute (sub.items)
                items_data = sub.get("items", {}).get("data", [])
                price_id = items_data[0]["price"]["id"] if items_data else None
                result["customer_subscriptions"].append({
                    "id": sub.id,
                    "status": sub.status,
                    "price_id": price_id,
                })
        except Exception as e:
            result["customer_subscriptions_error"] = str(e)

        # Check recent checkout sessions
        try:
            sessions = await asyncio.to_thread(
                stripe.checkout.Session.list,
                customer=profile.stripe_customer_id,
                limit=5
            )
            result["checkout_sessions"] = [
                {
                    "id": sess.id,
                    "status": sess.status,
                    "mode": sess.mode,
                    "payment_status": sess.payment_status,
                    "subscription": sess.subscription,
                }
                for sess in sessions.data
            ]
        except Exception as e:
            result["checkout_sessions_error"] = str(e)

        # Test price mapping for first subscription
        if result["customer_subscriptions"]:
            test_price_id = result["customer_subscriptions"][0].get("price_id")
            if test_price_id:
                try:
                    plan_result = await db.execute(
                        select(SubscriptionPlan).where(
                            (SubscriptionPlan.stripe_price_id_monthly == test_price_id) |
                            (SubscriptionPlan.stripe_price_id_annual == test_price_id)
                        )
                    )
                    plan = plan_result.scalar_one_or_none()
                    result["price_mapping_test"] = {
                        "price_id": test_price_id,
                        "mapped_plan_code": plan.plan_code if plan else None,
                        "plan_found": plan is not None,
                    }
                except Exception as e:
                    result["price_mapping_error"] = str(e)

    return result


# =============================================================================
# Sync from Stripe
# =============================================================================


@router.post("/sync", response_model=SubscriptionStatusResponse)
async def sync_subscription_from_stripe(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Sync subscription status from Stripe.

    This is a fallback endpoint to pull subscription status directly from Stripe
    when webhooks are delayed or not working. Call this after checkout success.
    """
    from datetime import datetime

    profile = current_user.profile
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found"
        )

    if not profile.stripe_customer_id:
        # No Stripe customer - return current status
        return await get_current_subscription(current_user, db)

    try:
        # Get subscriptions from Stripe
        logger.info(f"Sync: Getting subscriptions for customer {profile.stripe_customer_id}")
        subscriptions = await stripe_service.get_customer_subscriptions(
            profile.stripe_customer_id
        )
        logger.info(f"Sync: Found {len(subscriptions)} subscriptions: {subscriptions}")

        if not subscriptions:
            # No subscriptions found - return current status
            logger.info("Sync: No subscriptions found, returning current status")
            return await get_current_subscription(current_user, db)

        # Find the most recent active/trialing subscription
        active_sub = None
        for sub in subscriptions:
            logger.info(f"Sync: Checking subscription {sub['id']} with status {sub['status']}")
            if sub["status"] in ("active", "trialing"):
                active_sub = sub
                logger.info(f"Sync: Found active subscription: {active_sub}")
                break

        if not active_sub:
            logger.info("Sync: No active subscription found")
            # No active subscription - might be cancelled
            for sub in subscriptions:
                if sub["status"] in ("canceled", "cancelled"):
                    # Subscription was cancelled
                    profile.subscription_tier = "web_starter"
                    profile.subscription_status = "cancelled"
                    profile.stripe_subscription_id = None
                    await db.commit()
                    break
            return await get_current_subscription(current_user, db)

        # Map price/product to tier (shared with the webhook; an unknown price
        # keeps the current tier instead of silently dropping to free).
        from app.api.v1.endpoints.webhook import _get_tier_from_price_id
        price_id = active_sub.get("price_id")
        tier = await _get_tier_from_price_id(
            db, price_id, active_sub.get("product_id"), profile.subscription_tier
        )
        logger.info(f"Sync: price_id {price_id} -> tier {tier}")

        # Update profile
        logger.info(f"Sync: Updating profile to tier={tier}, subscription_id={active_sub['id']}")
        profile.subscription_tier = tier
        profile.subscription_status = active_sub["status"]
        profile.stripe_subscription_id = active_sub["id"]

        if active_sub.get("current_period_start"):
            profile.subscription_period_start = datetime.fromtimestamp(
                active_sub["current_period_start"]
            )
        if active_sub.get("current_period_end"):
            profile.subscription_period_end = datetime.fromtimestamp(
                active_sub["current_period_end"]
            )
            profile.subscription_ends_at = datetime.fromtimestamp(
                active_sub["current_period_end"]
            )

        # Handle cancel_at_period_end
        if active_sub.get("cancel_at_period_end") and active_sub["status"] == "active":
            profile.subscription_status = "cancelling"

        await db.commit()
        await db.refresh(profile)

        logger.info(
            f"Synced subscription for user {current_user.id}: "
            f"tier={tier}, status={profile.subscription_status}"
        )

    except Exception as e:
        logger.error(f"Failed to sync subscription from Stripe: {e}", exc_info=True)
        capture_error(e)
        # Don't raise - return current status

    return await get_current_subscription(current_user, db)


@router.post("/debug/sync", dependencies=[Depends(block_in_production)])
async def debug_sync_subscription(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Debug version of sync that returns detailed error info instead of swallowing errors.
    """
    from datetime import datetime

    profile = current_user.profile
    if not profile:
        return {"error": "User profile not found"}

    if not profile.stripe_customer_id:
        return {"error": "No Stripe customer ID", "profile_tier": profile.subscription_tier}

    result = {
        "customer_id": profile.stripe_customer_id,
        "before_sync": {
            "tier": profile.subscription_tier,
            "status": profile.subscription_status,
            "subscription_id": profile.stripe_subscription_id,
        },
        "steps": [],
    }

    try:
        # Step 1: Get subscriptions
        result["steps"].append("1. Getting subscriptions from Stripe...")
        subscriptions = await stripe_service.get_customer_subscriptions(
            profile.stripe_customer_id
        )
        result["subscriptions_found"] = len(subscriptions)
        result["subscriptions"] = subscriptions

        if not subscriptions:
            result["steps"].append("2. No subscriptions found")
            return result

        # Step 2: Find active subscription
        result["steps"].append("2. Looking for active subscription...")
        active_sub = None
        for sub in subscriptions:
            if sub["status"] in ("active", "trialing"):
                active_sub = sub
                break

        if not active_sub:
            result["steps"].append("3. No active subscription found")
            return result

        result["active_subscription"] = active_sub
        result["steps"].append(f"3. Found active subscription: {active_sub['id']}")

        # Step 3: Map price to tier
        price_id = active_sub.get("price_id")
        result["price_id"] = price_id
        result["steps"].append(f"4. Mapping price_id {price_id} to tier...")

        if price_id:
            plan_result = await db.execute(
                select(SubscriptionPlan).where(
                    (SubscriptionPlan.stripe_price_id_monthly == price_id) |
                    (SubscriptionPlan.stripe_price_id_annual == price_id)
                )
            )
            plan = plan_result.scalar_one_or_none()
            tier = plan.plan_code if plan else "web_starter"
            result["plan_found"] = plan is not None
            result["tier"] = tier
            result["steps"].append(f"5. Mapped to tier: {tier}")
        else:
            tier = "web_starter"
            result["tier"] = tier
            result["steps"].append("5. No price_id, defaulting to starter")

        # Step 4: Update profile
        result["steps"].append("6. Updating profile...")
        profile.subscription_tier = tier
        profile.subscription_status = active_sub["status"]
        profile.stripe_subscription_id = active_sub["id"]

        if active_sub.get("current_period_start"):
            profile.subscription_period_start = datetime.fromtimestamp(
                active_sub["current_period_start"]
            )
        if active_sub.get("current_period_end"):
            profile.subscription_period_end = datetime.fromtimestamp(
                active_sub["current_period_end"]
            )

        result["steps"].append("7. Committing to database...")
        await db.commit()
        await db.refresh(profile)

        result["after_sync"] = {
            "tier": profile.subscription_tier,
            "status": profile.subscription_status,
            "subscription_id": profile.stripe_subscription_id,
        }
        result["steps"].append("8. Sync complete!")
        result["success"] = True

    except Exception as e:
        import traceback
        result["error"] = str(e)
        result["traceback"] = traceback.format_exc()
        result["success"] = False

    return result
