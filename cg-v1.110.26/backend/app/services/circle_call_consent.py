"""Recording consent for Circle contacts.

On Circle calls (child <-> approved contact) the contact's microphone is
transcribed and safety-checked, and the call is recorded only when it is
flagged or a court order requires it (see services/circle_call.py and
docs/legal/DATA_RETENTION_POLICY.md). A contact must agree to the current notice
version before any endpoint hands them a call token, and before recording or
transcription starts on a call they are part of.

The notice wording lives in the frontend
(components/my-circle/circle-call-consent-dialog.tsx). Bump
CURRENT_CONSENT_VERSION whenever that wording changes; every contact is then
asked again.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.circle_call_consent import CircleCallConsent

# Draft for counsel review (docs/legal/SUPERVISED_CALLS_CONSENT_DRAFT.md,
# docs/legal/DATA_RETENTION_POLICY.md). 2026-12-04-1: calls are recorded only
# when flagged or court-required; recordings kept 30 days unless needed for safety.
CURRENT_CONSENT_VERSION = "2026-12-04-1"

CONSENT_REQUIRED = "consent_required"


async def get_consent(
    db: AsyncSession, circle_contact_id: str, version: str = CURRENT_CONSENT_VERSION
) -> Optional[CircleCallConsent]:
    result = await db.execute(
        select(CircleCallConsent).where(
            CircleCallConsent.circle_contact_id == str(circle_contact_id),
            CircleCallConsent.text_version == version,
        )
    )
    return result.scalar_one_or_none()


async def has_consent(db: AsyncSession, circle_contact_id: Optional[str]) -> bool:
    if not circle_contact_id:
        return False
    return await get_consent(db, circle_contact_id) is not None


async def require_consent(db: AsyncSession, circle_contact_id: Optional[str]) -> None:
    """Raise 409 consent_required unless the contact agreed to the current notice."""
    if not await has_consent(db, circle_contact_id):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=CONSENT_REQUIRED)


async def record_consent(
    db: AsyncSession,
    *,
    circle_contact_id: str,
    circle_user_id: Optional[str],
    text_version: str,
    ip_address: Optional[str] = None,
    user_agent: Optional[str] = None,
) -> CircleCallConsent:
    """Store the contact's agreement. Idempotent per (contact, version)."""
    if text_version != CURRENT_CONSENT_VERSION:
        # The contact saw an older (or unknown) notice; make them read the current one.
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=CONSENT_REQUIRED)

    existing = await get_consent(db, circle_contact_id, text_version)
    if existing:
        return existing

    consent = CircleCallConsent(
        circle_contact_id=str(circle_contact_id),
        circle_user_id=str(circle_user_id) if circle_user_id else None,
        text_version=text_version,
        consented_at=datetime.utcnow(),  # naive UTC, per project convention
        ip_address=(ip_address or None) and ip_address[:64],
        user_agent=(user_agent or None) and user_agent[:500],
    )
    db.add(consent)
    await db.commit()
    await db.refresh(consent)
    return consent
