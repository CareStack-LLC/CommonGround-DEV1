"""
Security utilities for authentication and authorization.
"""

import calendar
import logging
import time
from datetime import datetime, timedelta
from typing import Optional

logger = logging.getLogger(__name__)

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import jwt  # PyJWT (replaced python-jose to drop the no-fix ecdsa Minerva advisory)
from passlib.context import CryptContext
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import get_db
from app.models.user import User
from app.models.kidcoms import ChildUser, CircleUser

# Password hashing context
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# HTTP Bearer token scheme
security = HTTPBearer()
# Child / Circle-contact getters: the token normally arrives in an HttpOnly
# cookie (app/core/auth_cookies.py), so a missing header must not 403.
optional_security = HTTPBearer(auto_error=False)


def participant_token(
    request: Optional[Request],
    credentials: Optional[HTTPAuthorizationCredentials],
    *cookie_names: str,
) -> Optional[str]:
    """The token of a child / Circle-contact request.

    An explicit ``Authorization: Bearer`` header wins (tests, scripts, and any
    parent token on the shared participant routes); otherwise the first of
    ``cookie_names`` the browser sent.
    """
    if credentials is not None and credentials.credentials:
        return credentials.credentials
    if request is not None:
        for name in cookie_names:
            value = request.cookies.get(name)
            if value:
                _check_cookie_origin(request)
                return value
    return None


_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def _check_cookie_origin(request: Request) -> None:
    """CSRF guard for cookie-authenticated (child / Circle) requests.

    SameSite=Lax still sends the cookie on a form POST from any *same-site*
    subdomain. A browser always says where a write came from (Origin, or
    failing that Referer), so a write is refused unless that is one of our
    own front-ends. Requests with neither header aren't from a browser and
    can't ride a victim's cookie.
    """
    if request.method.upper() in _SAFE_METHODS:
        return
    from urllib.parse import urlsplit

    source = request.headers.get("origin")
    if not source:
        referer = request.headers.get("referer")
        if referer:
            parts = urlsplit(referer)
            source = f"{parts.scheme}://{parts.netloc}"
    if not source:
        return
    allowed = {o.rstrip("/") for o in settings.allowed_origins_list}
    if settings.FRONTEND_URL:
        allowed.add(settings.FRONTEND_URL.rstrip("/"))
    if source.rstrip("/") not in allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Request blocked: it didn't come from CommonGround.",
        )


def _not_signed_in() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
        headers={"WWW-Authenticate": "Bearer"},
    )


def hash_password(password: str) -> str:
    """
    Hash a password using bcrypt.

    Args:
        password: Plain text password

    Returns:
        Hashed password
    """
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """
    Verify a password against a hash.

    Args:
        plain_password: Plain text password
        hashed_password: Hashed password

    Returns:
        True if password matches, False otherwise
    """
    return pwd_context.verify(plain_password, hashed_password)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """
    Create a JWT access token.

    Args:
        data: Data to encode in the token
        expires_delta: Optional expiration time delta

    Returns:
        Encoded JWT token
    """
    to_encode = data.copy()

    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(
            minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
        )

    # Set expiration, and only set type to "access" if not already specified
    to_encode["exp"] = expire
    # iat is what the DB-backed revocation check (users.sessions_revoked_at)
    # compares against, so every token must carry it.
    to_encode.setdefault("iat", int(time.time()))
    if "type" not in to_encode:
        to_encode["type"] = "access"

    # Use JWT_SECRET_KEY if set, otherwise fall back to SECRET_KEY
    secret_key = settings.JWT_SECRET_KEY or settings.SECRET_KEY
    encoded_jwt = jwt.encode(to_encode, secret_key, algorithm=settings.JWT_ALGORITHM)

    return encoded_jwt


def create_refresh_token(data: dict) -> str:
    """
    Create a JWT refresh token.

    Args:
        data: Data to encode in the token

    Returns:
        Encoded JWT refresh token
    """
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    to_encode.update({"exp": expire, "type": "refresh"})
    to_encode.setdefault("iat", int(time.time()))

    # Use JWT_SECRET_KEY if set, otherwise fall back to SECRET_KEY
    secret_key = settings.JWT_SECRET_KEY or settings.SECRET_KEY
    encoded_jwt = jwt.encode(to_encode, secret_key, algorithm=settings.JWT_ALGORITHM)

    return encoded_jwt


# ---------------------------------------------------------------------------
# DB-backed session revocation (works with Redis down).
#
# users.sessions_revoked_at is a naive-UTC *boundary*: every token whose `iat`
# is strictly before it is dead (access AND refresh). Tokens carry whole-second
# `iat`, so the boundary is set to the START of the NEXT second — that kills
# every token issued up to and including "now" (incl. ones minted earlier in
# the same second). Tokens without `iat` (pre-dating this change) are treated
# as revoked once a boundary exists.
# ---------------------------------------------------------------------------

def revocation_boundary() -> datetime:
    """Naive-UTC boundary for "revoke everything issued until now"."""
    return datetime(1970, 1, 1) + timedelta(seconds=int(time.time()) + 1)


def _naive_utc_epoch(dt: datetime) -> float:
    return calendar.timegm(dt.utctimetuple()) + dt.microsecond / 1_000_000


def token_issued_before_revocation(payload: dict, user: "User") -> bool:
    """True if the token was issued before the user's sessions_revoked_at."""
    revoked_at = getattr(user, "sessions_revoked_at", None)
    if revoked_at is None:
        return False
    iat = payload.get("iat")
    if iat is None:
        return True
    try:
        return float(iat) < _naive_utc_epoch(revoked_at)
    except (TypeError, ValueError):
        return True


def decode_token(token: str) -> dict:
    """
    Decode and verify a JWT token.

    Args:
        token: JWT token to decode

    Returns:
        Decoded token payload

    Raises:
        HTTPException: If token is invalid or expired
    """
    try:
        # Use JWT_SECRET_KEY if set, otherwise fall back to SECRET_KEY
        secret_key = settings.JWT_SECRET_KEY or settings.SECRET_KEY
        payload = jwt.decode(token, secret_key, algorithms=[settings.JWT_ALGORITHM])
        return payload
    except jwt.PyJWTError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        ) from e


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db),
) -> User:
    """
    Get the current authenticated user from the JWT token.

    Args:
        credentials: HTTP authorization credentials
        db: Database session

    Returns:
        Current user

    Raises:
        HTTPException: If authentication fails
    """
    token = credentials.credentials

    # Check if token has been blacklisted (logout).
    # Uses pooled async redis client — no per-request connection, no event-loop block.
    # SECURITY TRADEOFF: Fail-open for availability — if Redis is unreachable, tokens
    # pass through rather than blocking all authenticated traffic.
    redis_client = None
    try:
        import hashlib
        from app.core.redis_client import get_redis
        redis_client = await get_redis()
        if redis_client is not None:
            token_hash = hashlib.sha256(token.encode()).hexdigest()
            if await redis_client.get(f"blacklist:{token_hash}"):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Token has been revoked",
                    headers={"WWW-Authenticate": "Bearer"},
                )
    except HTTPException:
        raise
    except Exception as e:
        import time
        _now = time.time()
        _last = getattr(get_current_user, "_redis_warn_ts", 0)
        if _now - _last > 60:
            get_current_user._redis_warn_ts = _now
            logger.error(
                "SECURITY: Redis blacklist check failed — revoked tokens may be "
                "accepted. Error: %s", str(e),
            )
            try:
                import sentry_sdk as _sentry
                _sentry.capture_message(
                    f"SECURITY: Redis token-revocation check fail-open: {e}",
                    level="error",
                    tags={"redis_fail_open": "true"},
                )
            except Exception:
                pass

    # Decode token
    payload = decode_token(token)

    # Verify token type
    if payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Get user ID from token
    user_id: str = payload.get("sub")
    if user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Wave 3 C13: deleted users carry a user-scoped revocation sentinel.
    # Checked here so any existing JWT stops working immediately after
    # the user calls DELETE /users/me, without waiting for token expiry.
    if redis_client is not None:
        try:
            if await redis_client.get(f"user_revoked:{user_id}"):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="User account has been deleted",
                    headers={"WWW-Authenticate": "Bearer"},
                )
        except HTTPException:
            raise
        except Exception:
            pass  # fail-open on Redis hiccup

    # Get user from database with profile eager-loaded
    result = await db.execute(
        select(User)
        .where(User.id == user_id)
        .options(selectinload(User.profile))
    )
    user = result.scalar_one_or_none()

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Inactive user",
        )

    # DB-backed revocation ("sign out everywhere", password reset). Unlike the
    # Redis blacklist above this cannot fail open on a cache outage.
    if token_issued_before_revocation(payload, user):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been revoked",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # No user identifier on the Sentry scope (COPPA data minimisation): error
    # reports carry the request id only. The tier tag is not personal data.
    import sentry_sdk as _sentry
    if user.profile:
        _sentry.set_tag("subscription_tier", user.profile.subscription_tier or "unknown")

    return user


async def get_current_verified_user(
    current_user: User = Depends(get_current_user),
) -> User:
    """
    Get the current authenticated user with verified email.

    Use this dependency for sensitive operations that require
    email verification (message sending, export generation, etc.).
    """
    if not current_user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Please verify your email address before performing this action.",
        )
    return current_user


async def get_current_admin_user(
    current_user: User = Depends(get_current_user),
) -> User:
    """
    Get the current authenticated admin user.

    Requires the user to have is_admin=True.
    Used by SuperAdmin Portal endpoints.
    """
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required",
        )
    return current_user


async def get_current_super_admin_user(
    current_user: User = Depends(get_current_admin_user),
) -> User:
    """Admin with ``admin_role == "super_admin"`` (most sensitive admin data)."""
    if (current_user.admin_role or "") != "super_admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Super admin access required",
        )
    return current_user


async def get_current_active_user(
    current_user: User = Depends(get_current_user),
) -> User:
    """
    Get the current active user.

    Args:
        current_user: Current user from get_current_user

    Returns:
        Current active user

    Raises:
        HTTPException: If user is inactive
    """
    if not current_user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Inactive user"
        )
    return current_user


async def _token_revoked(token: str, subject_id: str) -> bool:
    """Best-effort revocation check for child/circle tokens.

    Mirrors the parent path: honors the per-token logout blacklist and the
    per-subject ``user_revoked`` sentinel. Fail-open (returns False) if Redis is
    unavailable so auth isn't taken down by a cache outage.
    """
    try:
        import hashlib
        from app.core.redis_client import get_redis
        r = await get_redis()
        if r is None:
            return False
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        if await r.get(f"blacklist:{token_hash}"):
            return True
        if await r.get(f"user_revoked:{subject_id}"):
            return True
    except Exception as e:
        import time
        _now = time.time()
        _last = getattr(_token_revoked, "_redis_warn_ts", 0)
        logger.error("SECURITY: child/circle revocation check failed: %s", e)
        if _now - _last > 60:
            _token_revoked._redis_warn_ts = _now
            try:
                import sentry_sdk as _sentry
                _sentry.capture_message(
                    f"SECURITY: Redis child/circle revocation check fail-open: {e}",
                    level="error",
                    tags={"redis_fail_open": "true"},
                )
            except Exception:
                pass
    return False


async def get_current_child_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(optional_security),
    db: AsyncSession = Depends(get_db),
    request: Request = None,  # type: ignore[assignment]  # injected by FastAPI
) -> ChildUser:
    """
    Get the current authenticated child user from the JWT token.

    Child tokens have type="child_user" and include child_id and family_file_id.

    Args:
        credentials: HTTP authorization credentials
        db: Database session

    Returns:
        Current child user

    Raises:
        HTTPException: If authentication fails
    """
    from app.core.auth_cookies import CHILD_COOKIE_NAME

    token = participant_token(request, credentials, CHILD_COOKIE_NAME)
    if not token:
        raise _not_signed_in()

    # Decode token
    payload = decode_token(token)

    # Verify it's a child user token
    token_type = payload.get("type")
    if token_type != "child_user":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type - expected child_user token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Get child user ID from token
    child_user_id: str = payload.get("sub")
    if child_user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if await _token_revoked(token, child_user_id):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been revoked",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Get child user from database
    result = await db.execute(select(ChildUser).where(ChildUser.id == child_user_id))
    child_user = result.scalar_one_or_none()

    if child_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Child user not found",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # COPPA: no verified parental consent, no child surface. Checked on every
    # request (not baked into the token) so a withdrawal takes effect at once.
    # Checked before is_active so a child whose consent was withdrawn (which
    # also switches the login off) gets the "ask a grown-up" answer.
    from app.services.parental_consent import require_child_consent

    await require_child_consent(db, child_user.child_id)

    if not child_user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Inactive child user",
        )

    # Plan: KidSpace is part of Plus. A family below it is paused (nothing
    # deleted); checked every request so a downgrade applies at once.
    from app.services.feature_gate import ensure_child_surface

    await ensure_child_surface(db, child_user.family_file_id)

    # No child identifier is ever sent to Sentry (COPPA).

    return child_user


async def _circle_family_id(db: AsyncSession, circle_user) -> Optional[str]:
    """The family a Circle user belongs to: from their contact row, else the token."""
    from app.models.circle import CircleContact

    contact_id = getattr(circle_user, "circle_contact_id", None)
    if contact_id:
        fam = (
            await db.execute(select(CircleContact.family_file_id).where(CircleContact.id == contact_id))
        ).scalar_one_or_none()
        if fam:
            return str(fam)
    return getattr(circle_user, "family_file_id", None)


async def _refuse_ended_circle_session(db: AsyncSession, circle_user, payload: dict) -> None:
    """A Circle session ends when a parent removes the contact (or the child
    blocks them) and when the password is reset — at once, not when the 1h
    cookie runs out."""
    from app.models.circle import CircleContact

    if token_issued_before_revocation(payload, circle_user):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session has ended. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    contact_id = payload.get("contact_id") or getattr(circle_user, "circle_contact_id", None)
    active = (
        await db.execute(select(CircleContact.is_active).where(CircleContact.id == contact_id))
    ).scalar_one_or_none()
    if (
        not active
        or str(contact_id) != str(circle_user.circle_contact_id)
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your Circle access has been removed.",
        )


async def get_current_circle_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(optional_security),
    db: AsyncSession = Depends(get_db),
    request: Request = None,  # type: ignore[assignment]  # injected by FastAPI
) -> CircleUser:
    """
    Get the current authenticated circle user from the JWT token.

    Circle user tokens have type="circle_user" and include contact_id and family_file_id.

    Args:
        credentials: HTTP authorization credentials
        db: Database session

    Returns:
        Current circle user

    Raises:
        HTTPException: If authentication fails
    """
    from app.core.auth_cookies import CIRCLE_COOKIE_NAME

    token = participant_token(request, credentials, CIRCLE_COOKIE_NAME)
    if not token:
        raise _not_signed_in()

    # Decode token
    payload = decode_token(token)

    # Verify it's a circle user token
    token_type = payload.get("type")
    if token_type != "circle_user":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type - expected circle_user token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Get circle user ID from token
    circle_user_id: str = payload.get("sub")
    if circle_user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if await _token_revoked(token, circle_user_id):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been revoked",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Get circle user from database
    result = await db.execute(select(CircleUser).where(CircleUser.id == circle_user_id))
    circle_user = result.scalar_one_or_none()

    if circle_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Circle user not found",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not circle_user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Inactive circle user",
        )

    await _refuse_ended_circle_session(db, circle_user, payload)

    # Attach the JWT-scoped circle context to the returned ORM row so
    # downstream endpoints (e.g. circle_messages.py) can read
    # `.contact_id` and `.family_file_id` directly. These are NOT columns
    # on `circle_users` — the parent↔contact relationship lives on
    # `circle_contacts`, and a single circle-user session is pinned to
    # one contact_id + family_file_id pair at token-issue time. We
    # hydrate them here so the endpoints don't have to re-query
    # CircleContact on every request.
    circle_user.contact_id = payload.get("contact_id") or circle_user.circle_contact_id  # type: ignore[attr-defined]
    circle_user.family_file_id = payload.get("family_file_id")  # type: ignore[attr-defined]

    # Plan: Circle is part of Complete. Contacts of a family below it are
    # paused (kept, not deleted) until a parent is back on Complete.
    from app.services.feature_gate import ensure_circle_surface

    await ensure_circle_surface(db, await _circle_family_id(db, circle_user))

    return circle_user


async def get_current_participant_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(optional_security),
    db: AsyncSession = Depends(get_db),
    request: Request = None,  # type: ignore[assignment]  # injected by FastAPI
) -> dict:
    """
    Get the current authenticated user (Parent, Child, or Circle Contact).
    Returns a dict with 'type' and 'user' object.
    
    Args:
        credentials: HTTP authorization credentials
        db: Database session
        
    Returns:
        Dict containing user type and user object
        
    Raises:
        HTTPException: If authentication fails
    """
    from app.core.auth_cookies import CHILD_COOKIE_NAME, CIRCLE_COOKIE_NAME

    # Parents send a Bearer header; children and Circle contacts a cookie.
    token = participant_token(request, credentials, CHILD_COOKIE_NAME, CIRCLE_COOKIE_NAME)
    if not token:
        raise _not_signed_in()
    payload = decode_token(token)
    token_type = payload.get("type", "access")

    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if token_type in ("child_user", "circle_user") and await _token_revoked(token, user_id):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been revoked",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if token_type == "access":
        result = await db.execute(
            select(User)
            .where(User.id == user_id)
            .options(selectinload(User.profile))
        )
        user = result.scalar_one_or_none()
        if not user or not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User not found or inactive",
                headers={"WWW-Authenticate": "Bearer"},
            )
        if token_issued_before_revocation(payload, user):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token has been revoked",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return {"type": "parent", "user": user}

    elif token_type == "child_user":
        result = await db.execute(select(ChildUser).where(ChildUser.id == user_id))
        user = result.scalar_one_or_none()
        if user is not None:
            # COPPA gate (see get_current_child_user)
            from app.services.parental_consent import require_child_consent

            await require_child_consent(db, user.child_id)
        if not user or not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Child user not found or inactive",
                headers={"WWW-Authenticate": "Bearer"},
            )
        from app.services.feature_gate import ensure_child_surface

        await ensure_child_surface(db, user.family_file_id)
        return {"type": "child", "user": user}

    elif token_type == "circle_user":
        result = await db.execute(select(CircleUser).where(CircleUser.id == user_id))
        user = result.scalar_one_or_none()
        if not user or not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Circle user not found or inactive",
                headers={"WWW-Authenticate": "Bearer"},
            )
        await _refuse_ended_circle_session(db, user, payload)
        from app.services.feature_gate import ensure_circle_surface

        user.family_file_id = payload.get("family_file_id")  # type: ignore[attr-defined]
        await ensure_circle_surface(db, await _circle_family_id(db, user))
        return {"type": "circle_contact", "user": user}

    else:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid token type for participant: {token_type}",
            headers={"WWW-Authenticate": "Bearer"},
        )


async def require_parent_user(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    """
    Ensure the current user is a parent, NOT a professional-only account.

    Professionals must use /professional/* endpoints to interact with
    case data. This dependency blocks professionals from calling parent-
    facing write endpoints (messages, agreements, schedules, etc.)
    that they shouldn't directly modify.

    A user who is BOTH a parent (has family files) AND a professional
    is allowed through — the guard only blocks professional-only accounts
    accessing parent endpoints they have no ownership of.
    """
    from app.models.professional import ProfessionalProfile
    from app.models.family_file import FamilyFile

    # Check if user has a professional profile
    prof_result = await db.execute(
        select(ProfessionalProfile).where(
            ProfessionalProfile.user_id == str(current_user.id),
            ProfessionalProfile.is_active == True,
        )
    )
    has_professional_profile = prof_result.scalar_one_or_none() is not None

    if not has_professional_profile:
        # Regular parent user — allow
        return current_user

    # User IS a professional. Check if they also own family files as a parent.
    ff_result = await db.execute(
        select(FamilyFile.id).where(
            (FamilyFile.parent_a_id == str(current_user.id)) |
            (FamilyFile.parent_b_id == str(current_user.id))
        ).limit(1)
    )
    is_also_parent = ff_result.scalar_one_or_none() is not None

    if is_also_parent:
        # Dual-role user (parent + professional) — allow parent endpoints
        return current_user

    # Professional-only account trying to use parent endpoints
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Professional accounts must use the professional portal to access case data.",
    )


def block_in_production() -> None:
    """FastAPI dependency that hides debug/test-only routes in production.

    Returns 404 (not 403) in prod so the route is indistinguishable from a
    non-existent path. Use as: @router.get(..., dependencies=[Depends(block_in_production)]).
    """
    from app.core.config import settings
    if settings.is_production:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
