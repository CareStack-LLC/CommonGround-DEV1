"""
Authentication service for user registration, login, and token management.
"""

import httpx
from supabase_auth.errors import AuthApiError, AuthRetryableError
import logging
from datetime import date, datetime
from typing import Tuple, Optional

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    revocation_boundary,
    token_issued_before_revocation,
)
from app.core.supabase import get_supabase_client
from app.models.user import User, UserProfile
from app.utils.sentry_helpers import capture_error, metric_increment, metric_set

logger = logging.getLogger(__name__)
from app.schemas.auth import RegisterRequest, LoginRequest, OAuthSyncRequest
import logging

logger = logging.getLogger(__name__)


ADULT_AGE = 18

# A recovery session older than this can no longer reset the password.
RECOVERY_MAX_AGE_SECONDS = 60 * 60


def _unverified_claims(token: str) -> Optional[dict]:
    """Read a JWT's claims WITHOUT verifying it (caller must verify separately)."""
    import jwt

    try:
        return jwt.decode(token, options={"verify_signature": False, "verify_exp": False})
    except Exception:
        return None


def _is_recent_recovery(claims: dict) -> bool:
    """True if a Supabase token's ``amr`` shows a recovery sign-in within the window.

    Supabase sets ``amr`` to a list of ``{"method": ..., "timestamp": ...}``
    entries; a session started from a password-reset link has method
    ``"recovery"``.
    """
    import time

    now = time.time()
    for entry in claims.get("amr") or []:
        if isinstance(entry, dict):
            method, ts = entry.get("method"), entry.get("timestamp")
        else:
            method, ts = entry, None
        if method != "recovery":
            continue
        if ts is None:
            # No timestamp: fall back to the token's own issue time.
            ts = claims.get("iat")
        try:
            if ts is not None and now - float(ts) <= RECOVERY_MAX_AGE_SECONDS:
                return True
        except (TypeError, ValueError):
            continue
    return False


def require_adult(age_attested: bool, date_of_birth: Optional[date]) -> None:
    """Age gate for parent accounts. Refuse anyone who hasn't confirmed they
    are 18+ or whose date of birth makes them under 18. The date of birth is
    only checked here; it is never stored.

    Children never register themselves: child access is a ChildUser the
    parent creates (PIN login).
    """
    if not age_attested:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Confirm you are 18 or older to create an account.",
        )
    if date_of_birth is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enter your date of birth to create an account.",
        )
    today = date.today()
    if date_of_birth > today or date_of_birth.year < today.year - 120:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Check your date of birth and try again.",
        )
    age = today.year - date_of_birth.year - (
        (today.month, today.day) < (date_of_birth.month, date_of_birth.day)
    )
    if age < ADULT_AGE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be 18 or older to create a CommonGround account.",
        )



def _login_http_error(err: AuthApiError) -> HTTPException:
    """Map a Supabase Auth rejection to the right client-facing status.

    A wrong password is a normal 401, not a server error: before this mapping
    it surfaced as a 500 "Something went wrong" toast with a support reference.
    """
    code = str(getattr(err, "code", "") or "")
    message = str(getattr(err, "message", "") or err)
    http_status = getattr(err, "status", 0) or 0
    if code == "email_not_confirmed" or "not confirmed" in message.lower():
        metric_increment("auth.login.failure", tags={"reason": "email_not_confirmed"})
        return HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Please confirm your email address before signing in.",
        )
    if http_status == 429 or code in ("over_request_rate_limit", "over_email_send_rate_limit"):
        metric_increment("auth.login.failure", tags={"reason": "rate_limited"})
        return HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many sign-in attempts. Please wait a few minutes and try again.",
        )
    if 400 <= http_status < 500:
        metric_increment("auth.login.failure", tags={"reason": "invalid_credentials"})
        return HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    metric_increment("auth.login.failure", tags={"reason": "auth_provider_error"})
    return HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Sign-in is taking longer than usual. Please try again in a moment.",
        headers={"Retry-After": "15"},
    )

class AuthService:
    """Service for handling authentication operations."""

    def __init__(self, db: AsyncSession):
        """
        Initialize auth service.

        Args:
            db: Database session
        """
        self.db = db
        self.supabase = get_supabase_client()

    async def register_user(self, request: RegisterRequest) -> Tuple[User, str, str, Optional[str]]:
        """
        Register a new user.

        Creates user in Supabase Auth and syncs to local database.
        Also creates a Stripe customer and initiates checkout if needed.

        Args:
            request: Registration request data

        Returns:
            Tuple of (User, access_token, refresh_token, checkout_url)

        Raises:
            HTTPException: If registration fails
        """
        # Age gate before anything is created at Supabase or Stripe.
        require_adult(request.age_attested, request.date_of_birth)

        try:
            logger.info(f"Starting registration for: {request.email}")
            
            # Check if user already exists
            result = await self.db.execute(
                select(User).where(User.email == request.email)
            )
            existing_user = result.scalar_one_or_none()

            if existing_user:
                logger.warning(f"Registration failed: Email {request.email} already exists")
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Email already registered"
                )

            # Create user in Supabase Auth
            logger.info(f"Creating Supabase Auth account for {request.email}")
            auth_response = self.supabase.auth.sign_up({
                "email": request.email,
                "password": request.password,
                "options": {
                    "data": {
                        "first_name": request.first_name,
                        "last_name": request.last_name,
                    }
                }
            })

            if not auth_response.user:
                logger.error(f"Supabase Auth failed for {request.email}: No user in response")
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail="Failed to create user in Supabase"
                )

            supabase_user = auth_response.user
            logger.info(f"Supabase User created: {supabase_user.id}")

            # 1. Create Stripe Customer
            logger.info(f"Creating Stripe customer for {request.email}")
            from app.services.stripe_service import StripeService
            stripe_service = StripeService()
            
            stripe_customer = await stripe_service.create_customer(
                email=request.email,
                name=f"{request.first_name} {request.last_name}",
                user_id=supabase_user.id
            )
            logger.info(f"Stripe Customer created: {stripe_customer['id']}")

            # Create user in local database
            user = User(
                id=supabase_user.id,
                supabase_id=supabase_user.id,
                email=request.email,
                email_verified=supabase_user.email_confirmed_at is not None,
                first_name=request.first_name,
                last_name=request.last_name,
                phone=request.phone,
                is_active=True,
                age_attested_at=datetime.utcnow(),
            )
            self.db.add(user)

            from app.services.plan_prices import resolve_signup_price
            paid_price_id, paid_plan_code = await resolve_signup_price(
                self.db,
                request.plan_code,
                request.billing_cycle,
                request.subscription_price_id,
            )

            # Create user profile with terms acceptance
            profile = UserProfile(
                user_id=user.id,
                first_name=request.first_name,
                last_name=request.last_name,
                stripe_customer_id=stripe_customer["id"],
                subscription_tier="web_starter",
                subscription_status="trial" if paid_price_id else "active",
                terms_accepted_at=datetime.utcnow(),
                terms_version="1.0",
                privacy_policy_accepted_at=datetime.utcnow(),
                # Accepting the platform Terms includes consent for assigned
                # legal professionals to view this parent's messages.
                professional_message_consent_at=datetime.utcnow(),
            )
            self.db.add(profile)
            logger.info(f"Local database records prepared for {user.id}")

            # 2. Paid plan chosen at sign-up: start Stripe Checkout. A Stripe
            # failure must not fail registration (the Supabase user and Stripe
            # customer already exist); the account stays on the free plan and
            # the parent can upgrade from Settings > Billing.
            checkout_url = None
            if paid_price_id:
                try:
                    checkout = await stripe_service.create_subscription_checkout(
                        customer_id=stripe_customer["id"],
                        price_id=paid_price_id,
                        success_url=f"{settings.FRONTEND_URL}/settings/billing?success=true",
                        cancel_url=f"{settings.FRONTEND_URL}/settings/billing?cancelled=true",
                        metadata={"user_id": user.id, "plan_code": paid_plan_code or ""},
                    )
                    checkout_url = checkout["url"]
                    logger.info("Checkout session created for new user %s", user.id)
                except Exception as e:
                    logger.error("Sign-up checkout failed for %s: %s", user.id, e)
                    capture_error(e)
                    profile.subscription_status = "active"

            await self.db.commit()
            logger.info(f"Database transaction committed for {user.id}")
            await self.db.refresh(user)

            # Create JWT tokens
            access_token = create_access_token(data={"sub": user.id})
            refresh_token = create_refresh_token(data={"sub": user.id})

            logger.info(f"Registration successful for {request.email}")

            # Send welcome email (non-blocking — don't fail registration if email fails)
            try:
                from app.services.email import email_service
                await email_service.send_welcome_email(
                    to_email=user.email,
                    user_name=request.first_name or "there",
                    dashboard_url=f"{settings.FRONTEND_URL}/dashboard",
                )
            except Exception as e:
                logger.warning(f"Failed to send welcome email to {user.email}: {e}")

            # Add to Resend contacts (Registered Users segment)
            # Non-blocking: don't fail registration if Resend is down
            try:
                from app.services.email import email_service as _email_svc
                user_list_ids = []
                if settings.RESEND_SEGMENT_USERS:
                    user_list_ids = [settings.RESEND_SEGMENT_USERS]
                await _email_svc.add_marketing_contact(
                    email=user.email,
                    first_name=request.first_name or "",
                    last_name=request.last_name or "",
                    list_ids=user_list_ids if user_list_ids else None,
                    custom_fields={
                        "e1_T": "registration",        # signup_source
                        "e2_T": "parent",               # user_type
                        "e4_T": request.last_name or "",  # last_name
                        "e6_T": getattr(request, 'referral_source', '') or "organic",  # referral_source
                        "e7_T": "activated",            # lifecycle_stage
                    },
                )
            except Exception as e:
                logger.warning(f"Failed to add {user.email} to marketing contacts: {e}")

            # Notify growth team of new registration
            try:
                from app.services.email import email_service as _email_svc
                await _email_svc.send_growth_notification(
                    event_type="New User Registration",
                    email=user.email,
                    name=f"{request.first_name or ''} {request.last_name or ''}".strip(),
                    details={
                        "Plan": request.subscription_price_id or "Free",
                    },
                )
            except Exception as e:
                logger.warning(f"Failed to send growth notification for {user.email}: {e}")

            # Notify onboarding team of new registration for follow-up
            try:
                from app.services.email import email_service as _email_svc2
                user_full_name = f"{request.first_name or ''} {request.last_name or ''}".strip()
                await _email_svc2.send_contact_form_notification(
                    name=user_full_name or "New User",
                    email=user.email,
                    inquiry_type="onboarding",
                    subject=f"New Registration: {user_full_name or user.email}",
                    message=f"A new user just registered.\n\nName: {user_full_name or 'Not provided'}\nEmail: {user.email}\nPlan: {request.subscription_price_id or 'Free'}",
                    internal_email="onboarding@find-commonground.com",
                )
            except Exception as e:
                logger.warning(f"Failed to send onboarding notification for {user.email}: {e}")

            return user, access_token, refresh_token, checkout_url

        except HTTPException as e:
            logger.warning(f"Registration HTTP error for {request.email}: {e.detail}")
            metric_increment("auth.register.failure", tags={"reason": "http_error"})
            raise
        except Exception as e:
            logger.error(f"Unexpected registration error for {request.email}: {str(e)}", exc_info=True)
            capture_error(e, context={"email": request.email}, tags={"service": "auth", "operation": "register"})
            metric_increment("auth.register.failure", tags={"reason": "unexpected"})
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Registration failed. Please try again."
            ) from e

    async def login_user(self, request: LoginRequest) -> Tuple[User, str, str]:
        """
        Login a user.

        Authenticates with Supabase and returns JWT tokens.

        Args:
            request: Login request data

        Returns:
            Tuple of (User, access_token, refresh_token)

        Raises:
            HTTPException: If login fails
        """
        try:
            logger.debug(f"Attempting login for email: {request.email}")
            # Authenticate with Supabase
            try:
                # Sync SDK call: run it in a thread so a slow Supabase can't freeze
                # every other request on this worker while we wait.
                import asyncio

                auth_response = await asyncio.to_thread(
                    self.supabase.auth.sign_in_with_password,
                    {"email": request.email, "password": request.password},
                )
                logger.debug("Supabase auth successful")
            except AuthApiError as auth_error:
                raise _login_http_error(auth_error) from auth_error
            except AuthRetryableError as auth_error:
                # Network-level failure talking to Supabase Auth.
                raise httpx.ConnectError(str(auth_error)) from auth_error
            except Exception as supabase_error:
                logger.error(f"Supabase auth failed: {supabase_error}")
                raise supabase_error

            if not auth_response.user:
                logger.debug("No user in auth response")
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid credentials"
                )

            supabase_user = auth_response.user
            logger.debug(f"Supabase user found: {supabase_user.id}")

            # First, try to get user by supabase_id
            try:
                result = await self.db.execute(
                    select(User).where(User.supabase_id == supabase_user.id)
                )
                user = result.scalar_one_or_none()
                logger.debug(f"Local user by ID search result: {user}")
            except Exception as db_error:
                logger.error(f"Database query by ID failed: {db_error}")
                raise db_error

            # If not found by supabase_id, try by email
            if not user:
                logger.debug("User not found by ID, trying email")
                result = await self.db.execute(
                    select(User).where(User.email == supabase_user.email)
                )
                user = result.scalar_one_or_none()
                logger.debug(f"Local user by email search result: {user}")
                
                # If found by email, sync the supabase_id
                if user:
                    logger.debug("Syncing supabase_id")
                    user.supabase_id = supabase_user.id
                    await self.db.commit()
                    await self.db.refresh(user)

                # Ensure profile exists even if user already existed
                if user:
                    # Check for profile
                    result = await self.db.execute(
                        select(UserProfile).where(UserProfile.user_id == user.id)
                    )
                    profile = result.scalar_one_or_none()
                    if not profile:
                        logger.debug(f"Profile missing for existing user {user.id}, creating one")
                        # Create Stripe customer for user missing profile
                        stripe_customer_id = None
                        try:
                            from app.services.stripe_service import StripeService
                            stripe_svc = StripeService()
                            customer = await stripe_svc.create_customer(
                                email=user.email,
                                name=f"{user.first_name} {user.last_name}".strip(),
                                user_id=str(user.id),
                                metadata={"platform": "commonground"},
                            )
                            stripe_customer_id = customer["id"]
                        except Exception:
                            pass
                        profile = UserProfile(
                            user_id=user.id,
                            first_name=user.first_name,
                            last_name=user.last_name,
                            subscription_tier="web_starter",
                            subscription_status="active",
                            stripe_customer_id=stripe_customer_id,
                        )
                        self.db.add(profile)
                        await self.db.commit()

            if not user:
                logger.debug("User not found locally, auto-creating")
                # Auto-create user if they exist in Supabase Auth but not locally
                # This handles users created directly in Supabase or migrated databases
                user_metadata = supabase_user.user_metadata or {}
                first_name = (
                    user_metadata.get("first_name") or
                    user_metadata.get("full_name", "").split()[0] if user_metadata.get("full_name") else
                    supabase_user.email.split("@")[0] if supabase_user.email else "User"
                )
                last_name = (
                    user_metadata.get("last_name") or
                    " ".join(user_metadata.get("full_name", "").split()[1:]) if user_metadata.get("full_name") else ""
                )

                user = User(
                    id=supabase_user.id,
                    supabase_id=supabase_user.id,
                    email=supabase_user.email,
                    email_verified=supabase_user.email_confirmed_at is not None,
                    first_name=first_name,
                    last_name=last_name,
                    is_active=True,
                )
                self.db.add(user)

                # Create Stripe customer for new auto-created user
                stripe_customer_id = None
                try:
                    from app.services.stripe_service import StripeService
                    stripe_svc = StripeService()
                    customer = await stripe_svc.create_customer(
                        email=supabase_user.email,
                        name=f"{first_name} {last_name}".strip(),
                        user_id=str(user.id),
                        metadata={"platform": "commonground"},
                    )
                    stripe_customer_id = customer["id"]
                    logger.info(f"Stripe customer created for auto-created user: {stripe_customer_id}")
                except Exception as stripe_err:
                    logger.warning(f"Stripe customer creation failed (non-blocking): {stripe_err}")

                # Create user profile with Stripe customer ID
                profile = UserProfile(
                    user_id=user.id,
                    first_name=first_name,
                    last_name=last_name,
                    stripe_customer_id=stripe_customer_id,
                )
                self.db.add(profile)

                await self.db.commit()
                await self.db.refresh(user)
                logger.debug(f"User created: {user.id}")

            if not user.is_active:
                logger.debug("User is inactive")
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="User account is inactive"
                )

            # Update last login timestamp
            user.last_login = datetime.utcnow()
            await self.db.commit()
            logger.debug("Login flow completed successfully")

            # Create JWT tokens
            access_token = create_access_token(data={"sub": user.id})
            refresh_token = create_refresh_token(data={"sub": user.id})

            return user, access_token, refresh_token

        except HTTPException:
            metric_increment("auth.login.failure", tags={"reason": "http_error"})
            raise
        except (httpx.TimeoutException, httpx.ConnectError) as e:
            # Supabase Auth too slow or unreachable: say so, instead of a generic 500.
            logger.warning("Login: Supabase Auth unavailable: %s", type(e).__name__)
            metric_increment("auth.login.failure", tags={"reason": "auth_provider_timeout"})
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Sign-in is taking longer than usual. Please try again in a moment.",
                headers={"Retry-After": "15"},
            ) from e
        except Exception as e:
            logger.error(f"Login failed with exception: {type(e).__name__}: {str(e)}", exc_info=True)
            capture_error(e, tags={"service": "auth", "operation": "login"})
            metric_increment("auth.login.failure", tags={"reason": "unexpected"})
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Login error: {type(e).__name__}: {str(e)}"
            ) from e

    async def refresh_access_token(self, refresh_token: str) -> Tuple[str, str]:
        """
        Refresh access token using refresh token.

        Args:
            refresh_token: Refresh token

        Returns:
            Tuple of (new_access_token, new_refresh_token)

        Raises:
            HTTPException: If refresh fails
        """
        try:
            # Decode and verify refresh token
            payload = decode_token(refresh_token)

            # Verify token type
            if payload.get("type") != "refresh":
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid token type"
                )

            # Get user ID
            user_id = payload.get("sub")
            if not user_id:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid token payload"
                )

            # Verify user exists and is active
            result = await self.db.execute(
                select(User).where(User.id == user_id)
            )
            user = result.scalar_one_or_none()

            if not user:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="User not found"
                )

            if not user.is_active:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="User account is inactive"
                )

            # DB-backed revocation: refresh tokens issued before the user's
            # sessions_revoked_at ("sign out everywhere", password reset) die.
            if token_issued_before_revocation(payload, user):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Session has been revoked. Please log in again."
                )

            # Create new tokens
            new_access_token = create_access_token(data={"sub": user.id})
            new_refresh_token = create_refresh_token(data={"sub": user.id})

            return new_access_token, new_refresh_token

        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token refresh failed. Please log in again."
            ) from e

    async def logout_user(self, user_id: str) -> None:
        """
        Logout a user.

        Currently just signs out from Supabase. In production, you might want
        to implement token blacklisting.

        Args:
            user_id: User ID to logout

        Raises:
            HTTPException: If logout fails
        """
        try:
            # Sign out from Supabase
            self.supabase.auth.sign_out()
        except Exception as e:
            # Don't fail if Supabase sign out fails
            pass

    async def request_password_reset(self, email: str) -> None:
        """
        Request a password reset email.

        Sends password reset email via Supabase Auth.
        Always succeeds to prevent email enumeration attacks.

        Args:
            email: User email address
        """
        try:
            # Use Supabase's built-in password reset
            self.supabase.auth.reset_password_for_email(
                email,
                options={
                    "redirect_to": f"{settings.FRONTEND_URL}/reset-password"
                }
            )
        except Exception:
            # Silently ignore errors to prevent email enumeration
            pass

    async def confirm_password_reset(self, token: str, new_password: str) -> None:
        """
        Confirm password reset with a Supabase RECOVERY token.

        Only an access token from a Supabase recovery session is accepted (its
        ``amr`` claim carries method ``"recovery"``, set when the user follows
        the reset-email link). Any other Supabase session token — e.g. one from
        a normal sign-in — is refused, so a stolen everyday session can't be
        used to change the password. On success every existing CommonGround
        session of the user is revoked (users.sessions_revoked_at).

        Args:
            token: Supabase access token of the recovery session
            new_password: New password to set

        Raises:
            HTTPException: If reset fails
        """
        invalid = HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired reset token"
        )

        # 1. Must be a recovery-session token (cheap, local claim check). The
        #    signature is verified by Supabase in step 2.
        claims = _unverified_claims(token)
        if not claims or not _is_recent_recovery(claims):
            raise invalid

        try:
            from app.core.supabase import get_supabase_admin_client
            admin_client = get_supabase_admin_client()

            # 2. Supabase validates the token (signature, expiry, session).
            verified = admin_client.auth.get_user(token)
            if not verified or not verified.user:
                raise invalid
            supabase_user_id = str(verified.user.id)
            if claims.get("sub") != supabase_user_id:
                raise invalid

            # 3. Update the password for the verified user.
            admin_client.auth.admin.update_user_by_id(
                supabase_user_id,
                {"password": new_password}
            )
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Password reset confirmation failed: {e}")
            capture_error(e)
            raise invalid from e

        # 4. Sign the user out everywhere (DB-backed; no Redis needed).
        result = await self.db.execute(
            select(User).where(User.supabase_id == supabase_user_id)
        )
        user = result.scalar_one_or_none()
        if user is not None:
            user.sessions_revoked_at = revocation_boundary()
            await self.db.commit()

    async def oauth_sync(self, request: OAuthSyncRequest) -> Tuple[User, str, str]:
        """
        Sync OAuth user with backend database.

        Verifies the Supabase access token, then creates or updates user
        in local database. OAuth users authenticate via Supabase OAuth.

        Args:
            request: OAuth sync request with user data from Supabase

        Returns:
            Tuple of (User, access_token, refresh_token)
        """
        # Verify the Supabase access token matches the claimed user
        try:
            from app.core.supabase import get_supabase_admin_client
            admin_client = get_supabase_admin_client()
            verified_user = admin_client.auth.get_user(request.access_token)
            if not verified_user or not verified_user.user:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid or expired OAuth token"
                )
            if str(verified_user.user.id) != request.supabase_id:
                logger.warning(f"OAuth sync: token user {verified_user.user.id} does not match claimed {request.supabase_id}")
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Token does not match claimed user"
                )
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"OAuth token verification failed: {e}")
            capture_error(e)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="OAuth token verification failed"
            )

        # Check if user already exists by Supabase ID or email
        result = await self.db.execute(
            select(User).where(
                (User.supabase_id == request.supabase_id) |
                (User.email == request.email)
            )
        )
        existing_user = result.scalar_one_or_none()

        if existing_user:
            # Update existing user with OAuth data
            existing_user.supabase_id = request.supabase_id
            existing_user.email_verified = True  # OAuth emails are verified
            if request.first_name and not existing_user.first_name:
                existing_user.first_name = request.first_name
            if request.last_name and not existing_user.last_name:
                existing_user.last_name = request.last_name
            existing_user.last_login = datetime.utcnow()

            # Ensure user has a profile
            profile_result = await self.db.execute(
                select(UserProfile).where(UserProfile.user_id == existing_user.id)
            )
            existing_profile = profile_result.scalar_one_or_none()
            if not existing_profile:
                logger.debug(f"User {existing_user.id} missing profile. Creating one.")
                profile = UserProfile(
                    user_id=existing_user.id,
                    first_name=request.first_name or existing_user.first_name,
                    last_name=request.last_name or existing_user.last_name or "",
                    avatar_url=request.avatar_url,
                )
                self.db.add(profile)

            await self.db.commit()
            await self.db.refresh(existing_user)
            user = existing_user
        else:
            # A new account via OAuth passes the same age gate as email
            # sign-up (the register page collects it before redirecting).
            require_adult(request.age_attested, request.date_of_birth)
            # Create new user from OAuth data
            user = User(
                age_attested_at=datetime.utcnow(),
                email=request.email,
                supabase_id=request.supabase_id,
                first_name=request.first_name,
                last_name=request.last_name or "",
                email_verified=True,  # OAuth emails are verified
                is_active=True,
                last_login=datetime.utcnow(),
            )
            self.db.add(user)
            await self.db.commit()
            await self.db.refresh(user)

            # Create Stripe customer for new OAuth user
            stripe_customer_id = None
            try:
                from app.services.stripe_service import StripeService
                stripe_svc = StripeService()
                customer = await stripe_svc.create_customer(
                    email=request.email,
                    name=f"{request.first_name} {request.last_name or ''}".strip(),
                    user_id=str(user.id),
                    metadata={"platform": "commonground"},
                )
                stripe_customer_id = customer["id"]
            except Exception as stripe_err:
                logger.warning(f"Stripe customer creation failed for OAuth user (non-blocking): {stripe_err}")

            # Create default profile for new OAuth users
            profile = UserProfile(
                user_id=user.id,
                first_name=request.first_name,
                last_name=request.last_name or "",
                avatar_url=request.avatar_url,
                stripe_customer_id=stripe_customer_id,
            )
            self.db.add(profile)
            await self.db.commit()

        # Generate our JWT tokens
        access_token = create_access_token(data={"sub": user.id})
        refresh_token = create_refresh_token(data={"sub": user.id})

        return user, access_token, refresh_token
