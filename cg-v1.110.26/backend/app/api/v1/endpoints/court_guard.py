"""Router-level authorization for the Court Access Mode API (`/court/*`).

Most court endpoints were written for an MVP where the caller passed
`professional_id` / `grant_id` (or nothing at all) and was trusted. This guard
runs before every route on the court router and enforces, from the bearer token:

1. Who is calling: a court professional (token `type: "court"`) or a signed-in
   parent (regular access token). Anonymous calls are rejected except for a
   small allow-list (login, registration, public report verification, static
   templates).
2. `professional_id` / `grant_id` query params must belong to that professional;
   a parent may not present them.
3. Any case the request touches — a `case_id` path param, a `case_id` in the
   JSON body, or the case behind an `event_id` / `report_id` / `form_id` /
   `order_id` / `upload_id` / `message_id` path param — must be one the caller
   can access: an active grant for a professional, membership for a parent.

The resolved principal is stored on `request.state.court_principal`.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Optional, Set

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db

logger = logging.getLogger(__name__)

_bearer = HTTPBearer(auto_error=False)

# Paths (relative to the /court prefix) that may be called without a token.
_PUBLIC_EXACT = {"/login", "/professionals"}
_PUBLIC_PREFIXES = ("/reports/verify/", "/templates/")

_COURT_ROLES = {
    "court_clerk", "gal", "mediator", "judge", "attorney", "evaluator",
    "attorney_petitioner", "attorney_respondent",
}


@dataclass
class CourtPrincipal:
    kind: str  # "court" | "parent"
    professional_id: Optional[str] = None
    user: Optional[object] = None
    grant_case_ids: Set[str] = field(default_factory=set)


def _relative_path(request: Request) -> str:
    path = request.url.path
    marker = "/court"
    idx = path.find(marker)
    return path[idx + len(marker):] if idx >= 0 else path


def _is_public(request: Request) -> bool:
    rel = _relative_path(request)
    if rel in _PUBLIC_EXACT and request.method in ("POST",):
        return True
    return any(rel.startswith(p) for p in _PUBLIC_PREFIXES) and request.method == "GET"


def _deny(code: int = status.HTTP_403_FORBIDDEN, detail: str = "Access denied") -> HTTPException:
    return HTTPException(status_code=code, detail=detail)


async def _active_grant_case_ids(db: AsyncSession, professional_id: str) -> Set[str]:
    from app.models.court import CourtAccessGrant

    result = await db.execute(
        select(CourtAccessGrant).where(CourtAccessGrant.professional_id == professional_id)
    )
    return {g.case_id for g in result.scalars().all() if g.is_active}


async def _resolve_principal(
    db: AsyncSession, credentials: Optional[HTTPAuthorizationCredentials]
) -> CourtPrincipal:
    if not credentials:
        raise _deny(status.HTTP_401_UNAUTHORIZED, "Missing authorization token")
    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.JWT_SECRET_KEY or settings.SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except jwt.InvalidTokenError:
        raise _deny(status.HTTP_401_UNAUTHORIZED, "Invalid token")

    subject = payload.get("sub")
    if not subject:
        raise _deny(status.HTTP_401_UNAUTHORIZED, "Invalid token")

    if payload.get("type") == "court" or payload.get("role") in _COURT_ROLES:
        from app.models.court import CourtProfessional

        pro = (
            await db.execute(select(CourtProfessional).where(CourtProfessional.id == subject))
        ).scalar_one_or_none()
        if not pro or not getattr(pro, "is_active", True):
            raise _deny(status.HTTP_401_UNAUTHORIZED, "Professional not found or inactive")
        return CourtPrincipal(
            kind="court",
            professional_id=str(subject),
            grant_case_ids=await _active_grant_case_ids(db, str(subject)),
        )

    if payload.get("type", "access") != "access":
        # child_user / circle_user / refresh tokens never reach the court API
        raise _deny(status.HTTP_401_UNAUTHORIZED, "Invalid token type")

    from app.models.user import User

    user = (await db.execute(select(User).where(User.id == subject))).scalar_one_or_none()
    if not user or not user.is_active:
        raise _deny(status.HTTP_401_UNAUTHORIZED, "User not found or inactive")
    return CourtPrincipal(kind="parent", user=user)


async def _case_ids_for(db: AsyncSession, case_id: str) -> Set[str]:
    """A path `case_id` may be a Case id or a FamilyFile id; return both forms."""
    from app.models.family_file import FamilyFile

    ids = {str(case_id)}
    fam = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == case_id))
    ).scalar_one_or_none()
    if fam and fam.legacy_case_id:
        ids.add(str(fam.legacy_case_id))
    linked = (
        await db.execute(select(FamilyFile).where(FamilyFile.legacy_case_id == case_id))
    ).scalars().all()
    ids.update(str(f.id) for f in linked)
    return ids


async def _assert_case_access(db: AsyncSession, principal: CourtPrincipal, case_id: str) -> None:
    if principal.kind == "court":
        if principal.grant_case_ids & await _case_ids_for(db, case_id):
            return
        raise _deny(detail="No active access grant for this case")

    from app.services.access_control import check_case_or_family_file_access

    access = await check_case_or_family_file_access(db, case_id, str(principal.user.id))
    if access.has_access:
        return
    raise _deny(detail="No access to this case")


# path param name -> (model import path, attribute holding the case id)
_RESOURCE_CASE = {
    "event_id": ("app.models.court", "CourtEvent"),
    "report_id": ("app.models.court", "InvestigationReport"),
    "message_id": ("app.models.court", "CourtMessage"),
    "form_id": ("app.models.court_form", "CourtFormSubmission"),
    "order_id": ("app.models.custody_order", "CustodyOrder"),
    "upload_id": ("app.models.custody_order", "AgreementUpload"),
}


async def _case_of_resource(db: AsyncSession, param: str, value: str) -> Optional[str]:
    import importlib

    module_name, model_name = _RESOURCE_CASE[param]
    model = getattr(importlib.import_module(module_name), model_name)
    row = (await db.execute(select(model).where(model.id == value))).scalar_one_or_none()
    return str(row.case_id) if row is not None and getattr(row, "case_id", None) else None


async def _body_case_id(request: Request) -> Optional[str]:
    if request.method not in ("POST", "PUT", "PATCH"):
        return None
    if "application/json" not in request.headers.get("content-type", ""):
        return None
    try:
        body = await request.body()  # cached by Starlette; the endpoint still parses it
        data = json.loads(body or b"{}")
    except (ValueError, UnicodeDecodeError):
        return None
    if isinstance(data, dict) and data.get("case_id"):
        return str(data["case_id"])
    return None


async def require_court_access(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> None:
    if _is_public(request):
        return

    principal = await _resolve_principal(db, credentials)
    request.state.court_principal = principal

    # 1. professional_id / grant_id must be the caller's own.
    qp = request.query_params
    pro_param = qp.get("professional_id") or request.path_params.get("professional_id")
    if pro_param is not None:
        if principal.kind != "court" or pro_param != principal.professional_id:
            raise _deny(detail="professional_id does not match the signed-in professional")

    grant_case: Optional[str] = None
    grant_param = qp.get("grant_id")
    if grant_param is not None and "/access/" not in _relative_path(request):
        if principal.kind != "court":
            raise _deny(detail="grant_id is only valid for court professionals")
        from app.models.court import CourtAccessGrant

        grant = (
            await db.execute(select(CourtAccessGrant).where(CourtAccessGrant.id == grant_param))
        ).scalar_one_or_none()
        if not grant or grant.professional_id != principal.professional_id or not grant.is_active:
            raise _deny(detail="Invalid or inactive access grant")
        grant_case = str(grant.case_id)

    # 2. Every case the request touches must be accessible.
    cases: Set[str] = set()
    if request.path_params.get("case_id"):
        cases.add(str(request.path_params["case_id"]))
    for param in _RESOURCE_CASE:
        value = request.path_params.get(param)
        if value:
            resource_case = await _case_of_resource(db, param, str(value))
            if resource_case is None:
                raise _deny(status.HTTP_404_NOT_FOUND, "Not found")
            cases.add(resource_case)
    body_case = await _body_case_id(request)
    if body_case:
        cases.add(body_case)

    for case_id in cases:
        await _assert_case_access(db, principal, case_id)
        if grant_case is not None and grant_case not in await _case_ids_for(db, case_id):
            raise _deny(detail="Access grant is for a different case")


def get_court_principal(request: Request) -> CourtPrincipal:
    principal = getattr(request.state, "court_principal", None)
    if principal is None:
        raise _deny(status.HTTP_401_UNAUTHORIZED, "Missing authorization token")
    return principal
