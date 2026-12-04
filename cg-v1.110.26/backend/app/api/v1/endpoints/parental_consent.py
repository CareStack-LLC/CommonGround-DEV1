"""Verifiable parental consent (COPPA) for KidSpace.

Parent routes (parent JWT):
- GET  /parental-consent/notice                        current direct notice
- GET  /parental-consent/family/{family_file_id}       status for every child
- GET  /parental-consent/{child_id}                    status for one child
- POST /parental-consent/{child_id}/card/start         $0.50 PaymentIntent
- POST /parental-consent/{child_id}/card/complete      verify, refund, activate
- POST /parental-consent/{child_id}/subscription       paid-subscription method
- POST /parental-consent/{child_id}/withdraw           either parent

Child route (child JWT):
- GET  /parental-consent/me                            200 if consent is active,
                                                       403 parental_consent_required
"""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_child_user, get_current_user
from app.models.child import Child
from app.models.family_file import FamilyFile
from app.models.kidcoms import ChildUser
from app.models.user import User
from app.services import parental_consent as svc

router = APIRouter()


class ConsentStartRequest(BaseModel):
    notice_version: str = Field(..., max_length=40)
    acknowledged: bool


class ConsentCompleteRequest(BaseModel):
    consent_id: str = Field(..., max_length=36)


class ConsentWithdrawRequest(BaseModel):
    reason: Optional[str] = Field(None, max_length=500)


def _client(request: Request) -> tuple[Optional[str], Optional[str]]:
    from app.core.rate_limit import _get_client_ip

    try:
        ip = _get_client_ip(request)
    except Exception:  # noqa: BLE001
        ip = request.client.host if request.client else None
    return ip, request.headers.get("user-agent")


@router.get("/notice", summary="Current KidSpace parental notice")
async def get_notice():
    return svc.notice_payload()


@router.get("/me", summary="Child: is KidSpace set up?")
async def child_consent_status(child_user: ChildUser = Depends(get_current_child_user)):
    # Reaching here means the child dependency found active consent.
    return {"active": True, "child_id": child_user.child_id}


@router.get("/family/{family_file_id}", summary="Consent status for each child")
async def family_status(
    family_file_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ff = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))
    ).scalar_one_or_none()
    if ff is None or str(current_user.id) not in {
        str(p) for p in (ff.parent_a_id, ff.parent_b_id) if p
    }:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family file not found")
    children = (
        await db.execute(select(Child).where(Child.family_file_id == family_file_id))
    ).scalars().all()
    profile = await svc._profile(db, str(current_user.id))
    return {
        "current_notice_version": svc.CONSENT_NOTICE_VERSION,
        "subscription_may_qualify": svc.subscription_may_qualify(profile),
        "children": [await svc.status_for_child(db, str(c.id)) for c in children],
    }


@router.get("/{child_id}", summary="Consent status for a child")
async def child_status(
    child_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await svc.load_child_for_parent(db, child_id, str(current_user.id))
    out = await svc.status_for_child(db, child_id)
    profile = await svc._profile(db, str(current_user.id))
    out["subscription_may_qualify"] = svc.subscription_may_qualify(profile)
    return out


@router.post("/{child_id}/card/start", summary="Start the card check")
async def card_start(
    child_id: str,
    body: ConsentStartRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ip, ua = _client(request)
    return await svc.start_card_verification(
        db,
        child_id=child_id,
        user_id=str(current_user.id),
        notice_version=body.notice_version,
        acknowledged=body.acknowledged,
        ip_address=ip,
        user_agent=ua,
    )


@router.post("/{child_id}/card/complete", summary="Finish the card check")
async def card_complete(
    child_id: str,
    body: ConsentCompleteRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    consent = await svc.complete_card_verification(
        db, child_id=child_id, user_id=str(current_user.id), consent_id=body.consent_id
    )
    return {"active": True, "consent": svc.consent_out(consent)}


@router.post("/{child_id}/subscription", summary="Use a paid subscription")
async def via_subscription(
    child_id: str,
    body: ConsentStartRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ip, ua = _client(request)
    consent = await svc.grant_via_subscription(
        db,
        child_id=child_id,
        user_id=str(current_user.id),
        notice_version=body.notice_version,
        acknowledged=body.acknowledged,
        ip_address=ip,
        user_agent=ua,
    )
    return {"active": True, "consent": svc.consent_out(consent)}


@router.post("/{child_id}/withdraw", summary="Withdraw consent")
async def withdraw(
    child_id: str,
    body: Optional[ConsentWithdrawRequest] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    consent = await svc.withdraw_consent(
        db,
        child_id=child_id,
        user_id=str(current_user.id),
        reason=body.reason if body else None,
    )
    return {
        "active": False,
        "withdrawn": svc.consent_out(consent),
        "data_deletion_endpoint": svc.DATA_DELETION_ENDPOINT.format(child_id=child_id),
    }
