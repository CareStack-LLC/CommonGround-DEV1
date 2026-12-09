"""
KidSpace media access rules, enforced on the server.

One place decides what a viewer may list and play:

* who is asking (child, parent or Circle contact; nobody else),
* which child's limits apply (the child's own; for a contact or a parent in a
  call, the child on that call),
* the age band (a child with no date of birth gets the youngest band),
* the titles the parents have hidden,
* today's screen-time budget (children only).

Playback uses short-lived, server-signed grants. Lists never carry a playable
address; the address is handed out by ``/kidspace/playback/start`` only after
every check passes, and renewals re-run the checks.
"""

from __future__ import annotations

import base64
import logging
import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, List, Optional

import jwt
from fastapi import HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import (
    _token_revoked,
    create_access_token,
    decode_token,
    get_current_user,
)
from app.models.child import Child
from app.models.family_file import FamilyFile
from app.models.kidcoms import (
    ChildUser,
    CirclePermission,
    CircleUser,
    KidComsSession,
    KidComsSettings,
    KidSpaceUsage,
)

logger = logging.getLogger(__name__)

# The youngest age band. Used when we do not know a child's age, so an unknown
# age can never widen what a child sees.
YOUNGEST_AGE = 3

# A playback grant lives this long and is paid for (one minute of screen time)
# when it is issued. The player renews once a minute; the extra 30 seconds only
# cover a slow network.
GRANT_TTL_SECONDS = 90
RENEW_AFTER_SECONDS = 60
# The stream address stays the same for a whole film (a <video> cannot swap its
# source every minute), so each request on it is re-checked against the
# database, including "has this child renewed or sent a heartbeat lately?".
MEDIA_TOKEN_TTL_SECONDS = 6 * 3600
LIVENESS_SECONDS = GRANT_TTL_SECONDS + 30
# Count at most one minute per this many seconds, however often a client calls.
HEARTBEAT_MIN_GAP_SECONDS = 50
# A Mux token cannot be renewed mid-stream; cap it and bind it to the budget.
MUX_TOKEN_MAX_SECONDS = 4 * 3600

GRANT_TYPE = "kidspace_playback"
MEDIA_TYPE = "kidspace_media"

KIND_MOVIE = "movie"
KIND_BOOK = "book"


@dataclass
class Viewer:
    """Who is asking. ``kind`` is ``child``, ``parent`` or ``contact``."""

    kind: str
    subject_id: str
    child_id: Optional[str] = None
    family_file_id: Optional[str] = None
    circle_contact_id: Optional[str] = None
    user: Any = None


@dataclass
class ChildPolicy:
    """The limits of one child: age band and the titles their parents hid."""

    child_id: str
    family_file_id: Optional[str]
    age: int
    blocked: set = field(default_factory=set)


def refuse(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


# ---------------------------------------------------------------------------
# Who is asking
# ---------------------------------------------------------------------------

def _bearer(request: Request) -> Optional[str]:
    """The caller's token: a Bearer header (parents), else the child's or the
    Circle contact's HttpOnly session cookie."""
    from app.core.auth_cookies import CHILD_COOKIE_NAME, CIRCLE_COOKIE_NAME

    auth = request.headers.get("authorization") or ""
    if auth.lower().startswith("bearer "):
        token = auth.split(" ", 1)[1].strip()
        if token:
            return token
    from app.core.security import participant_token

    # Through participant_token so cookie writes get the same-origin check.
    return participant_token(request, None, CHILD_COOKIE_NAME, CIRCLE_COOKIE_NAME)


async def authenticate_viewer(request: Request, db: AsyncSession) -> Viewer:
    """Signed-in parent, child or Circle contact. Anyone else gets 401."""
    token = _bearer(request)
    if not token:
        raise HTTPException(
            status_code=401,
            detail="Sign-in required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_token(token)  # raises 401 on a bad or expired token
    token_type = payload.get("type", "access")
    subject_id = payload.get("sub")
    if not subject_id:
        raise HTTPException(status_code=401, detail="Could not validate credentials")

    if token_type == "child_user":
        if await _token_revoked(token, subject_id):
            raise HTTPException(status_code=401, detail="Token has been revoked")
        child_user = (
            await db.execute(select(ChildUser).where(ChildUser.id == subject_id))
        ).scalar_one_or_none()
        if child_user is None:
            raise HTTPException(status_code=401, detail="Child sign-in required")
        # COPPA: same gate as get_current_child_user, checked before is_active
        # so a child whose consent was withdrawn gets the "ask a grown-up" answer.
        from app.services.parental_consent import require_child_consent

        await require_child_consent(db, child_user.child_id)
        if not child_user.is_active:
            raise HTTPException(status_code=401, detail="Child sign-in required")
        # Plan: the shorts library and screen time are part of KidSpace (Plus).
        from app.services.feature_gate import ensure_child_surface

        await ensure_child_surface(db, str(child_user.family_file_id), "kidspace_library")
        # The database row, not the token, says which child this is.
        return Viewer(
            kind="child",
            subject_id=str(child_user.id),
            child_id=str(child_user.child_id),
            family_file_id=str(child_user.family_file_id),
            user=child_user,
        )

    if token_type == "circle_user":
        if await _token_revoked(token, subject_id):
            raise HTTPException(status_code=401, detail="Token has been revoked")
        circle_user = (
            await db.execute(select(CircleUser).where(CircleUser.id == subject_id))
        ).scalar_one_or_none()
        if circle_user is None or not circle_user.is_active:
            raise HTTPException(status_code=401, detail="Sign-in required")
        # Plan: Circle (Complete) must be on for the contact's family.
        from app.core.security import _circle_family_id
        from app.services.feature_gate import ensure_circle_surface

        circle_user.family_file_id = payload.get("family_file_id")  # type: ignore[attr-defined]
        await ensure_circle_surface(db, await _circle_family_id(db, circle_user))
        return Viewer(
            kind="contact",
            subject_id=str(circle_user.id),
            circle_contact_id=str(circle_user.circle_contact_id),
            family_file_id=payload.get("family_file_id"),
            user=circle_user,
        )

    if token_type == "access":
        user = await get_current_user(
            credentials=HTTPAuthorizationCredentials(scheme="Bearer", credentials=token),
            db=db,
        )
        return Viewer(kind="parent", subject_id=str(user.id), user=user)

    raise HTTPException(status_code=401, detail="Sign-in required")


# ---------------------------------------------------------------------------
# Whose limits apply
# ---------------------------------------------------------------------------

async def _blocked_for_family(db: AsyncSession, family_file_id: Optional[str]) -> set:
    if not family_file_id:
        return set()
    row = (
        await db.execute(
            select(KidComsSettings.blocked_media_ids).where(
                KidComsSettings.family_file_id == family_file_id
            )
        )
    ).first()
    return {str(x) for x in ((row[0] or []) if row else [])}


def child_age_or_youngest(child: Optional[Child]) -> int:
    """A child's age, or the youngest band when we cannot tell."""
    if child is None or not getattr(child, "date_of_birth", None):
        return YOUNGEST_AGE
    try:
        return max(0, int(child.age))
    except Exception:
        return YOUNGEST_AGE


async def policy_for_child(
    db: AsyncSession, child_id: str, family_file_id: Optional[str] = None
) -> ChildPolicy:
    child = (await db.execute(select(Child).where(Child.id == child_id))).scalar_one_or_none()
    family = family_file_id or (str(child.family_file_id) if child is not None else None)
    return ChildPolicy(
        child_id=str(child_id),
        family_file_id=family,
        age=child_age_or_youngest(child),
        blocked=await _blocked_for_family(db, family),
    )


async def _parent_in_family(db: AsyncSession, user_id: str, family_file_id: str) -> bool:
    fam = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))
    ).scalar_one_or_none()
    return fam is not None and user_id in (str(fam.parent_a_id), str(fam.parent_b_id or ""))


async def resolve_policies(
    db: AsyncSession,
    viewer: Viewer,
    session_id: Optional[str] = None,
    child_id: Optional[str] = None,
) -> List[ChildPolicy]:
    """The child limits that apply to this request.

    * child: always the child's own, whatever the client sends.
    * contact: the child on the call (``session_id``), or a child the parents
      allowed them to reach (``child_id``); with neither, every child they may
      reach, so a title must suit all of them.
    * parent: the child on the call or the named child, when given. With
      neither, no child limits (parents manage the whole catalogue).
    """
    if viewer.kind == "child":
        return [await policy_for_child(db, viewer.child_id, viewer.family_file_id)]

    if session_id:
        session = (
            await db.execute(select(KidComsSession).where(KidComsSession.id == session_id))
        ).scalar_one_or_none()
        if session is None:
            raise refuse(404, "session_not_found", "Call not found")
        if viewer.kind == "contact":
            if str(session.circle_contact_id or "") != viewer.circle_contact_id:
                raise refuse(403, "not_in_session", "You are not part of this call")
        elif not await _parent_in_family(db, viewer.subject_id, str(session.family_file_id)):
            raise refuse(403, "not_in_session", "You are not part of this call")
        return [await policy_for_child(db, str(session.child_id), str(session.family_file_id))]

    if viewer.kind == "contact":
        query = select(CirclePermission).where(
            CirclePermission.circle_contact_id == viewer.circle_contact_id
        )
        if child_id:
            query = query.where(CirclePermission.child_id == child_id)
        permissions = (await db.execute(query)).scalars().all()
        if not permissions:
            raise refuse(403, "no_child", "No child is linked to this account")
        return [
            await policy_for_child(db, str(p.child_id), str(p.family_file_id))
            for p in permissions
        ]

    # Parent, outside a call.
    if child_id:
        child = (await db.execute(select(Child).where(Child.id == child_id))).scalar_one_or_none()
        if child is None or not await _parent_in_family(
            db, viewer.subject_id, str(child.family_file_id)
        ):
            raise refuse(403, "not_your_child", "You don't have access to this child")
        return [await policy_for_child(db, str(child.id), str(child.family_file_id))]
    return []


def refusal_reason(title: Any, policies: List[ChildPolicy]) -> Optional[str]:
    """Why this title may not be shown or played, or None when it may."""
    if title is None or not title.is_visible or not title.is_approved:
        return "not_available"
    for policy in policies:
        if str(title.id) in policy.blocked:
            return "hidden"
        age_min = title.age_min if title.age_min is not None else 0
        age_max = title.age_max if title.age_max is not None else 99
        if not (age_min <= policy.age <= age_max):
            return "age"
    return None


# ---------------------------------------------------------------------------
# Screen time
# ---------------------------------------------------------------------------

@dataclass
class Usage:
    used_minutes: int
    limit_minutes: Optional[int]
    remaining_minutes: Optional[int]
    locked: bool
    last_heartbeat_at: Optional[datetime] = None


def usage_day():
    return datetime.utcnow().date()


async def usage_for(db: AsyncSession, child_id: str, family_file_id: Optional[str]) -> Usage:
    row = (
        await db.execute(
            select(KidSpaceUsage).where(
                KidSpaceUsage.child_id == child_id, KidSpaceUsage.usage_date == usage_day()
            )
        )
    ).scalar_one_or_none()
    used = (row.minutes or 0) if row else 0
    limit = None
    if family_file_id:
        limit = (
            await db.execute(
                select(KidComsSettings.media_daily_minutes).where(
                    KidComsSettings.family_file_id == family_file_id
                )
            )
        ).scalar_one_or_none()
    remaining = None if limit is None else max(0, limit - used)
    return Usage(
        used_minutes=used,
        limit_minutes=limit,
        remaining_minutes=remaining,
        locked=remaining == 0,
        last_heartbeat_at=row.last_heartbeat_at if row else None,
    )


async def count_minute(db: AsyncSession, child_id: str) -> None:
    """Count one minute of watching/reading, at most once per 50 seconds."""
    today, now = usage_day(), datetime.utcnow()
    row = (
        await db.execute(
            select(KidSpaceUsage)
            .where(KidSpaceUsage.child_id == child_id, KidSpaceUsage.usage_date == today)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is None:
        row = KidSpaceUsage(child_id=child_id, usage_date=today, minutes=0)
        db.add(row)
    if not row.last_heartbeat_at or now - row.last_heartbeat_at >= timedelta(
        seconds=HEARTBEAT_MIN_GAP_SECONDS
    ):
        row.minutes = (row.minutes or 0) + 1
        row.last_heartbeat_at = now
    await db.commit()


# ---------------------------------------------------------------------------
# Grants
# ---------------------------------------------------------------------------

def _issue(
    token_type: str,
    viewer: Viewer,
    policies: List[ChildPolicy],
    kind: str,
    title_id: str,
    ttl_seconds: int,
) -> str:
    # No "sub" claim on purpose: a grant can never pass as a sign-in token.
    return create_access_token(
        {
            "type": token_type,
            "vk": viewer.kind,
            "vid": viewer.subject_id,
            "cids": [[p.child_id, p.family_file_id] for p in policies],
            "k": kind,
            "tid": str(title_id),
            "iat": datetime.utcnow(),
        },
        expires_delta=timedelta(seconds=ttl_seconds),
    )


def issue_grant(viewer: Viewer, policies: List[ChildPolicy], kind: str, title_id: str) -> str:
    return _issue(GRANT_TYPE, viewer, policies, kind, title_id, GRANT_TTL_SECONDS)


def issue_media_token(
    viewer: Viewer, policies: List[ChildPolicy], kind: str, title_id: str
) -> str:
    return _issue(MEDIA_TYPE, viewer, policies, kind, title_id, MEDIA_TOKEN_TTL_SECONDS)


def read_grant(token: str, expected_type: str) -> dict:
    """Decode a grant. Expired, forged or wrong-type tokens are refused."""
    try:
        secret = settings.JWT_SECRET_KEY or settings.SECRET_KEY
        claims = jwt.decode(token or "", secret, algorithms=[settings.JWT_ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise refuse(401, "grant_expired", "This playback grant has expired") from exc
    except jwt.PyJWTError as exc:
        raise refuse(401, "grant_invalid", "This playback grant is not valid") from exc
    if (
        claims.get("type") != expected_type
        or not claims.get("tid")
        or claims.get("k") not in (KIND_MOVIE, KIND_BOOK)
    ):
        raise refuse(401, "grant_invalid", "This playback grant is not valid")
    return claims


async def policies_from_claims(db: AsyncSession, claims: dict) -> List[ChildPolicy]:
    """Re-read each child's limits now, so changes by parents apply at once.

    A child's media token lives for hours, so consent is re-checked here too:
    a withdrawal stops playback on the next segment request.
    """
    if claims.get("vk") == "child":
        from app.services.parental_consent import require_child_consent

        from app.services.feature_gate import ensure_child_surface

        for cid, ffid in claims.get("cids") or []:
            await require_child_consent(db, str(cid))
            # A downgrade stops playback on the next segment, like a withdrawal.
            await ensure_child_surface(db, ffid, "kidspace_library")
    return [
        await policy_for_child(db, str(cid), ffid) for cid, ffid in (claims.get("cids") or [])
    ]


def viewer_from_claims(claims: dict) -> Viewer:
    cids = claims.get("cids") or []
    viewer = Viewer(kind=claims.get("vk") or "", subject_id=claims.get("vid") or "")
    if viewer.kind == "child" and cids:
        viewer.child_id, viewer.family_file_id = str(cids[0][0]), cids[0][1]
    return viewer


# ---------------------------------------------------------------------------
# Mux
# ---------------------------------------------------------------------------

def _mux_signing_keys() -> Optional[tuple]:
    key_id = getattr(settings, "MUX_SIGNING_KEY_ID", None) or os.getenv("MUX_SIGNING_KEY_ID")
    private = getattr(settings, "MUX_SIGNING_PRIVATE_KEY", None) or os.getenv(
        "MUX_SIGNING_PRIVATE_KEY"
    )
    if not key_id or not private:
        return None
    return key_id, private


def mux_signing_configured() -> bool:
    return _mux_signing_keys() is not None


def sign_mux_playback_token(playback_id: str, ttl_seconds: int) -> Optional[str]:
    """Signed Mux playback token, or None when signing keys are not set.

    Mux hands out the private key base64-encoded; a raw PEM also works.
    """
    keys = _mux_signing_keys()
    if keys is None:
        return None
    key_id, private = keys
    pem = private
    if "BEGIN" not in private:
        pem = base64.b64decode(private).decode("utf-8")
    return jwt.encode(
        {
            "sub": playback_id,
            "aud": "v",
            "exp": datetime.utcnow() + timedelta(seconds=max(30, ttl_seconds)),
            "kid": key_id,
        },
        pem,
        algorithm="RS256",
        headers={"kid": key_id},
    )
