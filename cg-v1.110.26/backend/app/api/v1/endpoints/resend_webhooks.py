"""
Resend webhook endpoint for email delivery tracking (Fix #5).

Resend signs webhooks with Svix (svix-id / svix-timestamp / svix-signature).
Delivered, opened, clicked, bounced, complained and failed events update the
matching case invitation so attorney dashboards show delivery status.
Configure in Resend: Webhooks → add https://api.find-commonground.com/api/v1/webhooks/resend
and set RESEND_WEBHOOK_SECRET to its signing secret.
"""
import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.services import resend_client
from app.services.invitation import InvitationService
from app.utils.sentry_helpers import capture_error

logger = logging.getLogger(__name__)

router = APIRouter()

# Resend event type -> invitation tracking event
TRACKED_EVENTS = {
    "email.delivered": "delivered",
    "email.opened": "open",
    "email.clicked": "click",
    "email.bounced": "bounce",
    "email.complained": "bounce",
    "email.failed": "bounce",
}


@router.post("/resend")
async def handle_resend_webhook(request: Request, db: AsyncSession = Depends(get_db)):
    body = await request.body()
    headers = {k.lower(): v for k, v in request.headers.items()}
    if not resend_client.verify_webhook(body, headers, settings.RESEND_WEBHOOK_SECRET):
        if not settings.RESEND_WEBHOOK_SECRET:
            logger.warning("RESEND_WEBHOOK_SECRET not configured - rejecting webhook (fail closed)")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook signature")

    try:
        event = json.loads(body)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON")

    tracked = TRACKED_EVENTS.get(event.get("type", ""))
    if not tracked:
        return {"status": "ignored"}

    data = event.get("data") or {}
    recipients = data.get("to") or []
    if isinstance(recipients, str):
        recipients = [recipients]
    bounce = data.get("bounce") or {}
    reason = bounce.get("message") or data.get("reason") or event.get("type")

    service = InvitationService(db)
    for email in recipients:
        try:
            await service.handle_email_event(
                event_type=tracked,
                email=email,
                reason=reason,
                provider_message_id=data.get("email_id"),
            )
        except Exception as e:
            logger.error("Error processing Resend event %s for %s: %s", event.get("type"), email, e)
            capture_error(e)
    return {"status": "ok"}
