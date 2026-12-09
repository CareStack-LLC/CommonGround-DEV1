"""
Circle Messages API endpoints for text messaging between children, parents, and circle contacts.

All messages pass through ARIA child-safety monitoring before delivery.
Supports child ↔ circle contacts, child ↔ parents communication.
Parents are always notified of all child messages.
"""

import hashlib
import json
import logging
from datetime import datetime, timedelta
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status, Query, File, UploadFile
from fastapi.responses import JSONResponse
from sqlalchemy import select, and_, or_, func, desc
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user, get_current_child_user, get_current_circle_user
from app.models.user import User
from app.models.family_file import FamilyFile
from app.models.child import Child
from app.models.circle import CircleContact
from app.models.kidcoms import (
    CircleUser,
    ChildUser,
    CirclePermission,
    KidComsCommunicationLog,
)
from app.models.circle_message import (
    ChatSafetyAction,
    ChatSafetyEvent,
    CircleMessage,
    CircleMessageUpload,
    SenderType,
)
from app.models.audit import EventLog
from app.models.case import Case
from app.schemas.circle_message import (
    CircleMessageCreate,
    CircleMessageResponse,
    CircleMessageListResponse,
    CircleConversationResponse,
    CircleConversationListResponse,
    UnreadCountResponse,
    CircleMessageAnalyzeRequest,
    CircleMessageAnalyzeResponse,
    InterventionRecord,
    InterventionListResponse,
    InterventionStatsResponse,
    ChatSafetyEventRecord,
    ChatSafetyEventListResponse,
)
from app.services.aria_child_chat import ARIAChildChatMonitor, SeverityLevel as AriaSeverity
from app.services import child_chat_guard as chat_guard
from app.services.parental_consent import require_child_consent
from app.services.push import push_service
from app.services.notification_service import NotificationService
from app.models.notification import Notification, NotificationType
from app.services.realtime import RealtimeService
from app.services.activity import ActivityService
from app.models.activity import ActivityType
from app.services.storage import (
    storage_service,
    StorageBucket,
    sanitize_filename,
    ALLOWED_IMAGE_TYPES,
)

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)
router = APIRouter()

# Initialize services
aria_monitor = ARIAChildChatMonitor()
realtime_service = RealtimeService()


# ============================================================
# Helper: Validate chat permission + availability window
# ============================================================

async def _validate_chat_permission(
    db: AsyncSession,
    child_id: str,
    contact_id: str,
    family_file_id: str,
) -> CirclePermission:
    """
    Validate that the contact has chat permission for this child
    and is within the allowed time window.

    Returns the CirclePermission if valid, raises HTTPException otherwise.
    """
    # COPPA: no chat with a child whose parent hasn't given verified consent.
    await require_child_consent(db, child_id)

    # Plan: chat with Circle contacts is part of Complete (fail closed).
    from app.services.feature_gate import ensure_circle_surface
    await ensure_circle_surface(db, family_file_id)

    # Check that the contact is active (not blocked/removed)
    contact_result = await db.execute(
        select(CircleContact).where(
            and_(
                CircleContact.id == contact_id,
                CircleContact.is_active == True,
            )
        )
    )
    contact = contact_result.scalar_one_or_none()
    if not contact:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Contact is blocked or has been removed",
        )

    # Verify contact has full approval based on family settings
    from app.models.kidcoms import KidComsSettings
    settings_result = await db.execute(
        select(KidComsSettings).where(
            KidComsSettings.family_file_id == family_file_id
        )
    )
    kidcoms_settings = settings_result.scalar_one_or_none()
    approval_mode = kidcoms_settings.circle_approval_mode if kidcoms_settings else "both_parents"
    if not contact.can_communicate(approval_mode):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This contact has not been fully approved yet",
        )

    # Wave 3.5 D2: verified-contact requirement — contact must have clicked
    # their verification link before any chat or call can begin. Protects
    # against a stranger being added by a compromised parent account.
    if not contact.is_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "This contact hasn't verified their email yet. "
                "They need to accept the invite before messages can go through."
            ),
        )

    result = await db.execute(
        select(CirclePermission).where(
            and_(
                CirclePermission.child_id == child_id,
                CirclePermission.circle_contact_id == contact_id,
                CirclePermission.family_file_id == family_file_id,
            )
        )
    )
    permission = result.scalar_one_or_none()

    if not permission:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No permission found for this contact and child",
        )

    if not permission.can_chat:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chat is not enabled for this contact",
        )

    # Check availability window
    now = datetime.utcnow()
    if permission.allowed_days is not None:
        current_day = now.weekday()
        # Convert Python weekday (Mon=0) to JS convention (Sun=0)
        js_day = (current_day + 1) % 7
        if js_day not in permission.allowed_days:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Chat is not available on this day",
            )

    if permission.allowed_start_time and permission.allowed_end_time:
        from datetime import time as dt_time
        current_time = now.time()
        try:
            # Parse stored times (may be "HH:MM" or "H:MM" format)
            start_parts = permission.allowed_start_time.split(":")
            end_parts = permission.allowed_end_time.split(":")
            start_time = dt_time(int(start_parts[0]), int(start_parts[1]))
            end_time = dt_time(int(end_parts[0]), int(end_parts[1]))
            if not (start_time <= current_time <= end_time):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Chat is not available at this time",
                )
        except (ValueError, IndexError):
            # If time parsing fails, allow the message through and log
            import logging
            logging.getLogger(__name__).warning(
                f"Invalid time format in permission: start={permission.allowed_start_time}, end={permission.allowed_end_time}"
            )

    return permission


async def _get_parent_user_ids(db: AsyncSession, family_file_id: str) -> list[str]:
    """Get the user IDs of both parents for a family file (for push notifications)."""
    result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == family_file_id)
    )
    family_file = result.scalar_one_or_none()
    if not family_file:
        return []

    parent_ids = []
    if family_file.parent_a_id:
        parent_ids.append(str(family_file.parent_a_id))
    if family_file.parent_b_id:
        parent_ids.append(str(family_file.parent_b_id))
    return parent_ids


async def _send_message_notifications(
    db: AsyncSession,
    message: CircleMessage,
    family_file_id: str,
    child_name: str,
    skip_user_id: Optional[str] = None,
):
    """Send push notifications for a new circle message."""
    parent_ids = [
        p for p in await _get_parent_user_ids(db, family_file_id)
        if not skip_user_id or p != str(skip_user_id)
    ]

    # Always notify parents about all child communications
    for parent_id in parent_ids:
        try:
            await push_service.send_notification(
                db=db,
                user_id=parent_id,
                title=f"My Circle Message",
                body=f"New message from {message.sender_name} to {child_name}",
                url=f"/kidcoms/circle",
                tag=f"circle-msg-{message.child_id}",
                data={
                    "type": "circle_message",
                    "child_id": message.child_id,
                    "message_id": message.id,
                    "sender_name": message.sender_name,
                    "sender_type": message.sender_type,
                },
            )
        except Exception as e:
            logger.error(f"Failed to send parent notification: {e}")
            capture_error(e)

    # Notify the recipient (if they have a user account)
    # Circle contacts have their own user context; children see messages in-app
    # For circle contacts: look up their CircleUser to find notification target
    if message.recipient_type == SenderType.CIRCLE_CONTACT:
        try:
            result = await db.execute(
                select(CircleUser).where(CircleUser.circle_contact_id == message.recipient_id)
            )
            circle_user = result.scalar_one_or_none()
            if circle_user and circle_user.email:
                # Circle users don't have parent user_ids, notifications handled via their portal
                logger.info(f"Circle contact {circle_user.email} has new message from {message.sender_name}")
        except Exception as e:
            logger.error(f"Failed to process recipient notification: {e}")
            capture_error(e)


async def _create_event_log(
    db: AsyncSession,
    family_file_id: str,
    event_type: str,
    category: str,
    actor_id: Optional[str],
    event_data: dict,
    severity: str = "info",
    related_user_id: Optional[str] = None,
    related_resource_type: Optional[str] = None,
    related_resource_id: Optional[str] = None,
    source: str = "api",
):
    """
    Create an immutable EventLog entry for court-evidence chain of custody.

    Non-fatal: failures are logged but do not affect the calling operation.
    """
    try:
        # Find the case associated with this family file
        case_result = await db.execute(
            select(Case).where(Case.family_file_id == family_file_id).limit(1)
        )
        case = case_result.scalar_one_or_none()
        if not case:
            # No case linked to this family file; skip EventLog
            return

        # Get the next sequence number for this case
        seq_result = await db.execute(
            select(func.coalesce(func.max(EventLog.sequence_number), 0)).where(
                EventLog.case_id == str(case.id)
            )
        )
        next_seq = (seq_result.scalar() or 0) + 1

        # Get previous hash for chain linking
        prev_result = await db.execute(
            select(EventLog.content_hash)
            .where(EventLog.case_id == str(case.id))
            .order_by(desc(EventLog.sequence_number))
            .limit(1)
        )
        previous_hash = prev_result.scalar_one_or_none()

        # Compute content hash
        content_str = json.dumps(event_data, sort_keys=True, default=str)
        content_hash = hashlib.sha256(content_str.encode()).hexdigest()

        event_log = EventLog(
            event_type=event_type,
            case_id=str(case.id),
            actor_id=actor_id,
            event_timestamp=datetime.utcnow(),
            event_data=event_data,
            content_hash=content_hash,
            previous_hash=previous_hash,
            sequence_number=next_seq,
            source=source,
            category=category,
            severity=severity,
            related_user_id=related_user_id,
            related_resource_type=related_resource_type,
            related_resource_id=related_resource_id,
        )
        db.add(event_log)
    except Exception as e:
        logger.error(f"Failed to create EventLog ({event_type}): {e}")
        capture_error(e)


async def _create_communication_log(
    db: AsyncSession,
    message: CircleMessage,
    family_file_id: str,
):
    """Create a communication log entry for the message."""
    try:
        log = KidComsCommunicationLog(
            id=str(uuid4()),
            family_file_id=family_file_id,
            child_id=message.child_id,
            contact_type=message.sender_type if message.sender_type != SenderType.CHILD else message.recipient_type,
            contact_id=message.sender_id if message.sender_type != SenderType.CHILD else message.recipient_id,
            contact_name=message.sender_name if message.sender_type != SenderType.CHILD else None,
            communication_type="chat",
            started_at=message.sent_at,
            ended_at=message.sent_at,
            duration_seconds=0,
            total_messages=1,
            flagged_messages=1 if message.aria_flagged else 0,
            aria_flags={"category": message.aria_category, "reason": message.aria_reason} if message.aria_flagged else None,
        )
        db.add(log)
    except Exception as e:
        logger.error(f"Failed to create communication log: {e}")
        capture_error(e)


# ============================================================
# POST /circle-messages/upload-attachment — Upload a picture
# ============================================================

MAX_CIRCLE_ATTACHMENT_SIZE = 10 * 1024 * 1024  # 10 MB
ALLOWED_CIRCLE_ATTACHMENT_TYPES = {
    "image/jpeg", "image/jpg", "image/png", "image/gif", "image/webp",
}
ALLOWED_CIRCLE_ATTACHMENT_EXTENSIONS = {".jpg", ".jpeg", ".png", ".gif", ".webp"}

UPLOADER_CHILD = "child"
UPLOADER_CONTACT = "circle_contact"
UPLOADER_PARENT = "parent"

IMAGE_UNCHECKED_ADULT = (
    "Pictures can't be checked right now, so this one wasn't sent. "
    "Please try again shortly."
)
IMAGE_UNCHECKED_CHILD = "Pictures can't be sent right now. You can still send words."
IMAGE_REFUSED_ADULT = (
    "This picture didn't pass the safety check, so it wasn't sent. "
    "The attempt is on record for the family's parents."
)
IMAGE_REFUSED_CHILD = "That picture can't be sent. Try a different one."


async def _store_checked_upload(
    *,
    db: AsyncSession,
    file: UploadFile,
    uploader_type: str,
    uploader_id: str,
    uploader_name: str,
    family_file_id: Optional[str],
    child: Optional[Child],
) -> dict:
    """
    Validate, store, and image-check one picture.

    The picture is checked BEFORE the upload is recorded. A picture that fails
    the check, or that cannot be checked, is deleted and never gets an upload
    record, so no message can reference it.
    """
    import os

    is_child = uploader_type == UPLOADER_CHILD

    _, ext = os.path.splitext(file.filename or "")
    if ext.lower() not in ALLOWED_CIRCLE_ATTACHMENT_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File type '{ext}' not allowed. Accepted: {', '.join(sorted(ALLOWED_CIRCLE_ATTACHMENT_EXTENSIONS))}",
        )

    file_content = await file.read()
    file_size = len(file_content)
    if file_size > MAX_CIRCLE_ATTACHMENT_SIZE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File too large ({file_size / 1024 / 1024:.1f} MB). Maximum is 10 MB.",
        )

    content_type = file.content_type or "application/octet-stream"
    if content_type not in ALLOWED_CIRCLE_ATTACHMENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Content type '{content_type}' not allowed.",
        )
    # Real type from the bytes (a script renamed .jpg is refused), and ClamAV
    # when configured. The detected type is what gets stored.
    from app.services.upload_safety import PHOTO_TYPES, ensure_safe_upload

    safety = await ensure_safe_upload(
        file_content, declared_type=content_type, filename=file.filename,
        allowed=PHOTO_TYPES, max_bytes=MAX_CIRCLE_ATTACHMENT_SIZE,
    )
    content_type = safety.mime

    # Remove EXIF / GPS / device metadata before the picture is stored or
    # checked. A picture that can't be cleaned is not stored (fail closed).
    from app.utils.image_metadata import strip_image_metadata_strict

    cleaned = strip_image_metadata_strict(file_content, content_type)
    if cleaned is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "That picture can't be sent. Try a different one."
                if is_child
                else "This picture couldn't be prepared for sending. Please try a JPEG or PNG."
            ),
        )
    file_content = cleaned
    file_size = len(file_content)

    safe_name = sanitize_filename(file.filename or "attachment")
    storage_path = f"circle-messages/{uploader_type}/{uploader_id}/{uuid4().hex}_{safe_name}"

    try:
        file_url = await storage_service.upload_file(
            bucket=StorageBucket.MESSAGE_ATTACHMENTS,
            path=storage_path,
            file_content=file_content,
            content_type=content_type,
        )
    except Exception as e:
        logger.error(f"Failed to upload circle attachment ({uploader_type}): {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to upload file",
        )

    async def _discard() -> None:
        try:
            await storage_service.delete_file(
                bucket=StorageBucket.MESSAGE_ATTACHMENTS, path=storage_path
            )
        except Exception as cleanup_error:
            logger.error(f"Failed to delete refused circle attachment: {cleanup_error}")

    check = await chat_guard.check_image(file_url)

    if not check.checked:
        # Fail closed: an unchecked picture never reaches the conversation.
        await _discard()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=IMAGE_UNCHECKED_CHILD if is_child else IMAGE_UNCHECKED_ADULT,
        )

    if not check.ok:
        await _discard()
        if family_file_id:
            try:
                event = await chat_guard.record_event(
                    db,
                    family_file_id=family_file_id,
                    child_id=child.id if child else None,
                    channel="circle",
                    sender_type=uploader_type,
                    sender_id=uploader_id,
                    sender_name=uploader_name,
                    recipient_type=None if is_child else SenderType.CHILD,
                    recipient_id=None if is_child else (child.id if child else None),
                    action_taken=ChatSafetyAction.IMAGE_REFUSED,
                    severity=check.severity,
                    category="unsafe_image",
                    reason=check.explanation,
                    attachment_name=(file.filename or "attachment")[:255],
                    analysis_source="vision",
                )
                await db.commit()
                await chat_guard.notify_parents(
                    db,
                    event,
                    family_file=await chat_guard.get_family_file(db, family_file_id),
                    sender_role=uploader_type,
                    child_name=(child.first_name if child else None) or "your child",
                )
                await db.commit()
            except Exception as e:
                logger.error(f"Failed to record refused circle picture: {e}")
                capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=IMAGE_REFUSED_CHILD if is_child else IMAGE_REFUSED_ADULT,
        )

    # Only the storage path is kept (and handed back as the attachment
    # reference). The signed URL above was for the check only: a stored
    # signed URL stops working when it expires, so every read signs afresh.
    db.add(
        CircleMessageUpload(
            uploader_type=uploader_type,
            uploader_id=str(uploader_id),
            family_file_id=family_file_id,
            storage_path=storage_path,
            url=storage_path,
            url_hash=chat_guard.url_hash(storage_path),
            file_name=(file.filename or "attachment")[:255],
            content_type=content_type,
            file_size=file_size,
        )
    )
    await db.commit()

    return {
        # An opaque reference to send back with the message (not a link).
        "url": storage_path,
        "type": "image",
        "name": file.filename or "attachment",
        "size": file_size,
    }


async def _child_in_family(
    db: AsyncSession, child_id: Optional[str], family_file_id: Optional[str]
) -> Optional[Child]:
    if not child_id:
        return None
    result = await db.execute(select(Child).where(Child.id == child_id))
    child = result.scalar_one_or_none()
    if child is None:
        return None
    if family_file_id and str(child.family_file_id) != str(family_file_id):
        return None
    return child


@router.post("/upload-attachment", status_code=status.HTTP_200_OK)
async def upload_circle_attachment(
    file: UploadFile = File(...),
    child_id: Optional[str] = Query(None, description="The child this picture is for"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Upload a picture for a circle message (parent auth).

    Accepts jpg, png, gif, webp up to 10 MB. The picture is checked before it
    is accepted; one that fails or cannot be checked is refused.
    """
    child = await _child_in_family(db, child_id, None)

    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, child.family_file_id, "kidspace")
    family_file_id: Optional[str] = None
    if child is not None:
        ff = await chat_guard.get_family_file(db, child.family_file_id)
        if ff and str(current_user.id) in (str(ff.parent_a_id), str(ff.parent_b_id)):
            family_file_id = str(ff.id)
        else:
            child = None
    if family_file_id is None:
        ff_result = await db.execute(
            select(FamilyFile.id).where(
                or_(
                    FamilyFile.parent_a_id == current_user.id,
                    FamilyFile.parent_b_id == current_user.id,
                )
            ).limit(1)
        )
        family_file_id = ff_result.scalar_one_or_none()

    return await _store_checked_upload(
        db=db,
        file=file,
        uploader_type=UPLOADER_PARENT,
        uploader_id=str(current_user.id),
        uploader_name=f"{current_user.first_name or ''} {current_user.last_name or ''}".strip() or "Parent",
        family_file_id=family_file_id,
        child=child,
    )


@router.post("/upload-attachment/child", status_code=status.HTTP_200_OK)
async def upload_circle_attachment_as_child(
    file: UploadFile = File(...),
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    """Upload a picture as a child. Checked before it is accepted."""
    child = await _child_in_family(db, current_child.child_id, current_child.family_file_id)
    return await _store_checked_upload(
        db=db,
        file=file,
        uploader_type=UPLOADER_CHILD,
        uploader_id=str(current_child.child_id),
        uploader_name=(child.first_name if child else None) or "Child",
        family_file_id=current_child.family_file_id,
        child=child,
    )


@router.post("/upload-attachment/contact", status_code=status.HTTP_200_OK)
async def upload_circle_attachment_as_contact(
    file: UploadFile = File(...),
    child_id: Optional[str] = Query(None, description="The child this picture is for"),
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db),
):
    """Upload a picture as a circle contact. Checked before it is accepted."""
    family_file_id = current_circle_user.family_file_id
    child = await _child_in_family(db, child_id, family_file_id)
    await require_child_consent(db, child.id)
    contact_result = await db.execute(
        select(CircleContact).where(CircleContact.id == current_circle_user.contact_id)
    )
    contact = contact_result.scalar_one_or_none()
    return await _store_checked_upload(
        db=db,
        file=file,
        uploader_type=UPLOADER_CONTACT,
        uploader_id=str(current_circle_user.contact_id),
        uploader_name=(contact.contact_name if contact else None) or current_circle_user.email,
        family_file_id=family_file_id,
        child=child,
    )


# ============================================================
# POST /circle-messages/analyze — Pre-send ARIA analysis
# ============================================================

@router.post("/analyze", response_model=CircleMessageAnalyzeResponse)
async def analyze_circle_message(
    data: CircleMessageAnalyzeRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Pre-send ARIA analysis for circle messages (parent auth).

    Runs hybrid regex+LLM analysis and returns results including suggested rewrite.
    Frontend uses this to show the intervention modal BEFORE the message is sent.
    """
    # Load recent messages for context
    recent_result = await db.execute(
        select(CircleMessage)
        .where(CircleMessage.child_id == data.child_id)
        .where(CircleMessage.family_file_id == data.family_file_id)
        .order_by(desc(CircleMessage.sent_at))
        .limit(10)
    )
    recent_messages = recent_result.scalars().all()
    context = [f"{m.sender_name}: {m.content}" for m in reversed(recent_messages)]

    # Determine channel type
    channel = "parent" if data.sender_type in ("parent_a", "parent_b") else "circle"

    # Run hybrid analysis
    analysis = await aria_monitor.analyze_message_hybrid(
        content=data.content,
        sender_type=data.sender_type,
        sender_name=current_user.first_name or "User",
        context=context,
        channel=channel,
    )

    # Map severity to action
    if analysis.should_block:
        action = "BLOCK"
    elif analysis.severity in (AriaSeverity.MODERATE, AriaSeverity.SEVERE) and not analysis.should_block:
        action = "WARN_REWRITE"
    elif analysis.should_flag:
        action = "FLAG"
    else:
        action = "ALLOW"

    return CircleMessageAnalyzeResponse(
        is_flagged=analysis.should_flag,
        severity=analysis.severity.value,
        categories=analysis.all_categories,
        explanation=analysis.reason,
        suggested_rewrite=analysis.suggested_rewrite,
        action=action,
        should_block=analysis.should_block,
        confidence_score=analysis.confidence_score,
        response_time_ms=analysis.response_time_ms,
    )


@router.post("/analyze/child", response_model=CircleMessageAnalyzeResponse)
async def analyze_circle_message_as_child(
    data: CircleMessageAnalyzeRequest,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    """Pre-send ARIA analysis for circle messages (child auth)."""
    recent_result = await db.execute(
        select(CircleMessage)
        .where(CircleMessage.child_id == data.child_id)
        .where(CircleMessage.family_file_id == data.family_file_id)
        .order_by(desc(CircleMessage.sent_at))
        .limit(10)
    )
    recent_messages = recent_result.scalars().all()
    context = [f"{m.sender_name}: {m.content}" for m in reversed(recent_messages)]

    analysis = await aria_monitor.analyze_message_hybrid(
        content=data.content,
        sender_type="child",
        sender_name="Child",
        context=context,
        channel="circle",
    )

    if analysis.should_block:
        action = "BLOCK"
    elif analysis.severity in (AriaSeverity.MODERATE, AriaSeverity.SEVERE):
        action = "WARN_REWRITE"
    elif analysis.should_flag:
        action = "FLAG"
    else:
        action = "ALLOW"

    return CircleMessageAnalyzeResponse(
        is_flagged=analysis.should_flag,
        severity=analysis.severity.value,
        categories=analysis.all_categories,
        explanation=analysis.reason,
        suggested_rewrite=analysis.suggested_rewrite,
        action=action,
        should_block=analysis.should_block,
        confidence_score=analysis.confidence_score,
        response_time_ms=analysis.response_time_ms,
    )


@router.post("/analyze/contact", response_model=CircleMessageAnalyzeResponse)
async def analyze_circle_message_as_contact(
    data: CircleMessageAnalyzeRequest,
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db),
):
    """Pre-send ARIA analysis for circle messages (contact auth)."""
    recent_result = await db.execute(
        select(CircleMessage)
        .where(CircleMessage.child_id == data.child_id)
        .where(CircleMessage.family_file_id == data.family_file_id)
        .order_by(desc(CircleMessage.sent_at))
        .limit(10)
    )
    recent_messages = recent_result.scalars().all()
    context = [f"{m.sender_name}: {m.content}" for m in reversed(recent_messages)]

    analysis = await aria_monitor.analyze_message_hybrid(
        content=data.content,
        sender_type="circle_contact",
        sender_name=current_circle_user.email,
        context=context,
        channel="circle",
    )

    if analysis.should_block:
        action = "BLOCK"
    elif analysis.severity in (AriaSeverity.MODERATE, AriaSeverity.SEVERE):
        action = "WARN_REWRITE"
    elif analysis.should_flag:
        action = "FLAG"
    else:
        action = "ALLOW"

    return CircleMessageAnalyzeResponse(
        is_flagged=analysis.should_flag,
        severity=analysis.severity.value,
        categories=analysis.all_categories,
        explanation=analysis.reason,
        suggested_rewrite=analysis.suggested_rewrite,
        action=action,
        should_block=analysis.should_block,
        confidence_score=analysis.confidence_score,
        response_time_ms=analysis.response_time_ms,
    )


# ============================================================
# POST /circle-messages/ — Send a message
# ============================================================

VIEWER_CHILD = "child"
VIEWER_CONTACT = "circle_contact"
VIEWER_PARENT = "parent"


def _message_view(message: CircleMessage, viewer: str) -> CircleMessageResponse:
    """
    Shape one message for the person asking.

    Parents see everything (their oversight view). A child or a contact never
    receives the text of a hidden message, any original (pre-rewrite) text, or
    the adult-facing analysis notes.
    """
    view = CircleMessageResponse.model_validate(message)
    if viewer == VIEWER_PARENT:
        return view

    view.original_content = None
    view.aria_flagged = False
    view.aria_intervention_level = None
    view.user_action = None
    view.aria_reason = None
    view.aria_suggested_rewrite = None
    view.aria_all_categories = None
    view.aria_score = None
    view.aria_category = None
    view.unreviewed_by_ai = False
    if message.is_hidden:
        view.content = chat_guard.HIDDEN_PLACEHOLDER
        view.attachment_url = None
        view.attachment_type = None
        view.attachment_name = None
        view.attachment_size = None
    return view


# Pictures are signed on every read with a short life: a link copied out of
# the app stops working within minutes, and the app re-reads the thread often.
ATTACHMENT_URL_TTL_SECONDS = 600


def _stored_attachment_path(value: Optional[str]) -> Optional[str]:
    """The storage path held in ``attachment_url``. A full URL is a legacy
    stored signed link: never handed out again (it has expired or will)."""
    if not value or value.lower().startswith(("http://", "https://")):
        return None
    return value


async def _sign_attachments(views: list) -> list:
    """Replace each view's stored path with a fresh short-lived signed URL."""
    paths = sorted({
        p for p in (_stored_attachment_path(v.attachment_url) for v in views) if p
    })
    signed: dict = {}
    if paths:
        try:
            rows = await storage_service.get_signed_urls(
                StorageBucket.MESSAGE_ATTACHMENTS, paths, expires_in=ATTACHMENT_URL_TTL_SECONDS
            )
            for row in rows or []:
                url = row.get("signedURL") or row.get("signedUrl") or row.get("signed_url")
                if row.get("path") and url:
                    signed[row["path"]] = url
        except Exception as e:
            logger.error(f"Failed to sign circle attachments: {e}")
            capture_error(e)
    for v in views:
        if v.attachment_url is None:
            continue
        # No link (rather than a stale one) when a picture can't be signed.
        v.attachment_url = signed.get(_stored_attachment_path(v.attachment_url) or "")
    return views


def _thread_clause(child_id: str, other_id: str):
    """Messages of the conversation between a child and one person.

    A parent's post into a child <-> contact thread (``thread_contact_id``)
    belongs to that thread, not to the child <-> parent thread.
    """
    return or_(
        and_(CircleMessage.sender_id == child_id, CircleMessage.recipient_id == other_id),
        and_(
            CircleMessage.sender_id == other_id,
            CircleMessage.recipient_id == child_id,
            CircleMessage.thread_contact_id.is_(None),
        ),
        CircleMessage.thread_contact_id == other_id,
    )


async def _message_views(messages, viewer: str) -> list:
    return await _sign_attachments([_message_view(m, viewer) for m in messages])


def _blocked_response(verdict: "chat_guard.Verdict", sender_role: str) -> JSONResponse:
    """4xx for a refused message. ``detail`` stays a plain string for old clients."""
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={
            "detail": chat_guard.sender_copy(verdict, sender_role),
            "code": "message_blocked",
            "blocked": True,
            "severity": verdict.severity,
        },
    )


def _rewrite_response(
    verdict: "chat_guard.Verdict",
    sender_role: str,
    original: str,
    rewrite: Optional[str],
    token: Optional[str],
) -> JSONResponse:
    is_child = sender_role == chat_guard.ROLE_CHILD
    return JSONResponse(
        status_code=status.HTTP_202_ACCEPTED,
        content={
            "aria_flagged": True,
            # Messages to or from a child: there is no "send original" option.
            "aria_mode": "strict",
            "original_message": original,
            "suggested_rewrite": rewrite,
            "rewrite_token": token,
            "explanation": (
                aria_monitor.get_child_safe_warning(verdict.analysis)
                if is_child
                else chat_guard.sender_copy(verdict, sender_role)
            ),
            "categories": [] if is_child else verdict.categories,
            "severity": verdict.severity,
            "response_time_ms": verdict.analysis.response_time_ms,
        },
    )


async def _moderate_and_save(
    db: AsyncSession,
    *,
    data: CircleMessageCreate,
    family_file: FamilyFile,
    child: Child,
    sender_role: str,
    sender_type: str,
    sender_id: str,
    sender_name: str,
    recipient_id: str,
    recipient_type: str,
    thread_contact_id: Optional[str] = None,
):
    """
    The one path every circle message takes before it is saved.

    Returns the saved CircleMessage, or a JSONResponse (202 rewrite needed /
    422 blocked). Nothing is saved to the conversation in the latter cases;
    the attempt is written to chat_safety_events instead.
    """
    family_file_id = str(family_file.id)
    child_name = child.first_name or "Child"
    subject = chat_guard.token_subject(sender_role, sender_id, "circle")

    # Attachments: only a picture this server stored and checked for this sender.
    upload = None
    if data.attachment_url:
        upload = await chat_guard.find_issued_upload(
            db, url=data.attachment_url, uploader_type=sender_role, uploader_id=sender_id
        )
        if upload is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="That attachment isn't one we can send. Please add the picture again.",
            )

    verdict = await chat_guard.review_text(
        content=data.content,
        sender_role=sender_role,
        analyser_sender_type=sender_type,
        sender_name=sender_name,
        subject=subject,
        family_file_id=family_file_id,
        recipient_is_parent=recipient_type in (SenderType.PARENT_A, SenderType.PARENT_B),
        channel="circle",
        db=db,
        rewrite_token=data.aria_rewrite_token,
    )
    analysis = verdict.analysis

    who = dict(
        family_file_id=family_file_id,
        child_id=child.id,
        channel="circle",
        sender_type=sender_type,
        sender_id=sender_id,
        sender_name=sender_name,
        recipient_type=recipient_type,
        recipient_id=recipient_id,
    )

    if verdict.action == chat_guard.ACTION_HOLD:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "message_held_for_check", "message": chat_guard.HOLD_MESSAGE,
                    "retry_after": chat_guard.HOLD_RETRY_AFTER_S},
            headers={"Retry-After": str(chat_guard.HOLD_RETRY_AFTER_S)},
        )

    if verdict.action in (chat_guard.ACTION_BLOCK, chat_guard.ACTION_REWRITE):
        blocked = verdict.action == chat_guard.ACTION_BLOCK
        rewrite, token = (None, None)
        if not blocked:
            rewrite, token = await chat_guard.suggest_rewrite(
                verdict,
                content=data.content,
                sender_role=sender_role,
                analyser_sender_type=sender_type,
                subject=subject,
                family_file_id=family_file_id,
            )
        event = await chat_guard.record_verdict(
            db,
            verdict,
            action_taken=ChatSafetyAction.BLOCKED if blocked else ChatSafetyAction.REWRITE_OFFERED,
            original_content=data.content,
            suggested_rewrite=rewrite,
            **who,
        )
        try:
            await ActivityService.create_activity(
                db=db,
                family_file_id=family_file_id,
                activity_type=ActivityType.CIRCLE_MESSAGE_FLAGGED.value,
                actor_id=str(sender_id),
                actor_name=sender_name,
                subject_type="chat_safety_event",
                subject_id=event.id,
                subject_name=child_name,
                title=(
                    f"A message from {sender_name} was "
                    + ("blocked" if blocked else "held back for rewording")
                ),
                description="Not delivered. Recorded by the safety check.",
                severity="critical" if blocked else "warning",
            )
        except Exception as e:
            logger.error(f"Failed to log safety activity: {e}")
            capture_error(e)
        await _create_event_log(
            db=db,
            family_file_id=family_file_id,
            event_type="circle_message_blocked" if blocked else "circle_message_held",
            category="safety",
            actor_id=str(sender_id),
            severity="critical" if blocked else "warning",
            related_resource_type="chat_safety_event",
            related_resource_id=event.id,
            event_data={
                "sender_type": str(sender_type),
                "sender_name": sender_name,
                "recipient_type": str(recipient_type),
                "recipient_id": recipient_id,
                "child_id": child.id,
                "safety_event_id": event.id,
                "categories": verdict.categories,
                "severity": verdict.severity,
                "content_sha256": hashlib.sha256(data.content.encode()).hexdigest(),
            },
        )
        await db.commit()
        await chat_guard.notify_parents(
            db, event, family_file=family_file, sender_role=sender_role, child_name=child_name
        )
        await db.commit()
        if blocked:
            return _blocked_response(verdict, sender_role)
        return _rewrite_response(verdict, sender_role, data.content, rewrite, token)

    # ---- Deliver ----
    severity_level_map = {"safe": 0, "mild": 1, "moderate": 2, "severe": 3}
    flagged = verdict.flagged
    intervention_level = severity_level_map.get(analysis.severity.value, 0) if flagged else None

    message = CircleMessage(
        id=str(uuid4()),
        family_file_id=family_file_id,
        child_id=child.id,
        sender_id=sender_id,
        sender_type=sender_type,
        sender_name=sender_name,
        recipient_id=recipient_id,
        recipient_type=recipient_type,
        thread_contact_id=thread_contact_id,
        content=data.content,
        original_content=None,
        attachment_url=upload.url if upload else None,
        attachment_type="image" if upload else None,
        attachment_name=upload.file_name if upload else None,
        attachment_size=upload.file_size if upload else None,
        aria_analyzed=True,
        aria_flagged=flagged,
        aria_category=verdict.category if flagged else None,
        aria_reason=analysis.reason if flagged else None,
        aria_score=analysis.confidence_score,
        is_hidden=False,  # anything that would be hidden is never saved here
        unreviewed_by_ai=verdict.unreviewed_by_ai,
        user_action="accepted" if verdict.used_rewrite else None,
        aria_intervention_level=intervention_level,
        aria_all_categories=json.dumps(verdict.categories) if verdict.categories else None,
        aria_suggested_rewrite=None,
        aria_response_time_ms=analysis.response_time_ms,
        sent_at=datetime.utcnow(),
    )
    db.add(message)
    await db.flush()

    event = None
    if flagged:
        # A child's distress message: delivered, recorded, parents told calmly.
        event = await chat_guard.record_verdict(
            db,
            verdict,
            action_taken=ChatSafetyAction.DELIVERED_FLAGGED,
            original_content=data.content,
            message_id=message.id,
            **who,
        )

    await _create_communication_log(db, message, family_file_id)

    # Parents always hear about messages in their child's circle.
    skip_parent = sender_id if sender_role == chat_guard.ROLE_PARENT else None
    await _send_message_notifications(
        db, message, family_file_id, child_name, skip_user_id=skip_parent
    )

    try:
        activity_type = ActivityType.CIRCLE_MESSAGE_FLAGGED if flagged else ActivityType.CIRCLE_MESSAGE_SENT
        attachment_note = " with a picture" if upload else ""
        await ActivityService.create_activity(
            db=db,
            family_file_id=family_file_id,
            activity_type=activity_type.value,
            actor_id=str(sender_id),
            actor_name=sender_name,
            subject_type="circle_message",
            subject_id=message.id,
            subject_name=child_name,
            title=f"{sender_name} sent a message{attachment_note}" + (" (flagged by ARIA)" if flagged else ""),
            description=f"Circle message from {sender_type} to {recipient_type}",
            severity="warning" if flagged else "info",
        )
    except Exception as e:
        logger.error(f"Failed to log circle message activity: {e}")
        capture_error(e)

    await _create_event_log(
        db=db,
        family_file_id=family_file_id,
        event_type="circle_message_sent",
        category="communication",
        actor_id=str(sender_id),
        severity="warning" if flagged else "info",
        related_resource_type="circle_message",
        related_resource_id=message.id,
        event_data={
            "sender_type": str(sender_type),
            "sender_name": sender_name,
            "recipient_type": str(recipient_type),
            "recipient_id": recipient_id,
            "child_id": child.id,
            "message_id": message.id,
            "aria_flagged": flagged,
            "aria_category": verdict.category if flagged else None,
            "user_action": message.user_action,
            "unreviewed_by_ai": verdict.unreviewed_by_ai,
            "has_attachment": bool(upload),
        },
    )

    try:
        await realtime_service.broadcast_to_family_file(
            family_file_id=family_file_id,
            event_type="circle_message_new",
            data={
                "message_id": message.id,
                "child_id": message.child_id,
                "sender_id": message.sender_id,
                "sender_type": message.sender_type,
                "recipient_id": message.recipient_id,
                "recipient_type": message.recipient_type,
            },
        )
    except Exception as e:
        logger.error(f"Failed to broadcast realtime event: {e}")
        capture_error(e)

    await db.commit()

    if event is not None:
        await chat_guard.notify_parents(
            db,
            event,
            family_file=family_file,
            sender_role=sender_role,
            child_name=child_name,
            is_distress=verdict.is_distress,
        )
        await db.commit()

    await db.refresh(message)
    return message


@router.post("/", response_model=CircleMessageResponse, status_code=status.HTTP_201_CREATED)
async def send_circle_message_as_child(
    data: CircleMessageCreate,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Send a message as a child to a circle contact or parent.

    - Validates chat permission + availability window (for circle contacts)
    - The server checks the message before saving it. Blocked content gets a
      422 and is not saved; other flagged content gets a 202 and must be
      reworded (there is no "send original" path).
    - A message that signals distress is always delivered and parents are told.
    """
    if current_child.child_id != data.child_id:
        raise HTTPException(status_code=403, detail="Not authorized for this child")

    child_result = await db.execute(select(Child).where(Child.id == data.child_id))
    child = child_result.scalar_one_or_none()
    if not child:
        raise HTTPException(status_code=404, detail="Child not found")

    family_file = await chat_guard.get_family_file(db, current_child.family_file_id)
    if not family_file:
        raise HTTPException(status_code=404, detail="Family file not found")

    recipient_type = data.recipient_type
    if recipient_type == SenderType.CIRCLE_CONTACT:
        await _validate_chat_permission(db, data.child_id, data.recipient_id, str(family_file.id))
    elif recipient_type in (SenderType.PARENT_A, SenderType.PARENT_B):
        if str(family_file.parent_a_id) == str(data.recipient_id):
            recipient_type = SenderType.PARENT_A
        elif family_file.parent_b_id and str(family_file.parent_b_id) == str(data.recipient_id):
            recipient_type = SenderType.PARENT_B
        else:
            raise HTTPException(status_code=403, detail="That person isn't in your circle")
    else:
        raise HTTPException(status_code=400, detail="Invalid recipient")

    result = await _moderate_and_save(
        db,
        data=data,
        family_file=family_file,
        child=child,
        sender_role=chat_guard.ROLE_CHILD,
        sender_type=SenderType.CHILD,
        sender_id=str(current_child.child_id),
        sender_name=child.first_name or "Child",
        recipient_id=data.recipient_id,
        recipient_type=recipient_type,
    )
    if isinstance(result, JSONResponse):
        return result
    return (await _message_views([result], VIEWER_CHILD))[0]


@router.post("/from-contact", response_model=CircleMessageResponse, status_code=status.HTTP_201_CREATED)
async def send_circle_message_as_contact(
    data: CircleMessageCreate,
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Send a message as a circle contact to a child.

    - Validates chat permission + availability window
    - The server checks the message before saving it (422 blocked / 202 reword)
    - Parents are told about every message, and about every held-back attempt
      of moderate or higher severity
    """
    family_file_id = current_circle_user.family_file_id
    contact_id = str(current_circle_user.contact_id)

    await _validate_chat_permission(db, data.child_id, contact_id, family_file_id)

    family_file = await chat_guard.get_family_file(db, family_file_id)
    if not family_file:
        raise HTTPException(status_code=404, detail="Family file not found")

    contact_result = await db.execute(
        select(CircleContact).where(CircleContact.id == contact_id)
    )
    contact = contact_result.scalar_one_or_none()
    contact_name = (contact.contact_name if contact else None) or current_circle_user.email

    child_result = await db.execute(select(Child).where(Child.id == data.child_id))
    child = child_result.scalar_one_or_none()
    if not child or str(child.family_file_id) != str(family_file.id):
        raise HTTPException(status_code=404, detail="Child not found")

    result = await _moderate_and_save(
        db,
        data=data,
        family_file=family_file,
        child=child,
        sender_role=chat_guard.ROLE_CONTACT,
        sender_type=SenderType.CIRCLE_CONTACT,
        sender_id=contact_id,
        sender_name=contact_name,
        recipient_id=child.id,
        recipient_type=SenderType.CHILD,
    )
    if isinstance(result, JSONResponse):
        return result
    return (await _message_views([result], VIEWER_CONTACT))[0]


@router.post("/from-parent", response_model=CircleMessageResponse, status_code=status.HTTP_201_CREATED)
async def send_circle_message_as_parent(
    data: CircleMessageCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Send a message as a parent.

    - ``recipient_type: child`` (recipient_id = the child): a message to the child.
    - ``recipient_type: circle_contact`` (recipient_id = the contact): the parent
      posts into the child <-> contact conversation from the oversight view.
      The message goes to the child and is shown in that conversation to both
      the child and the contact, labelled as from the parent. It is checked as
      an adult-to-child message.
    - Parents bypass contact permission checks (they are the permission authority)
    - The same server check applies: 422 blocked / 202 reword, no "send original"
    - The other parent is told about the message, and about a held-back attempt
      of moderate or higher severity
    """
    child_result = await db.execute(select(Child).where(Child.id == data.child_id))
    child = child_result.scalar_one_or_none()
    if not child:
        raise HTTPException(status_code=404, detail="Child not found")

    family_file = await chat_guard.get_family_file(db, child.family_file_id)

    # Plan: parent and child chat is part of KidSpace (Plus).
    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, child.family_file_id, "kidspace")
    if not family_file:
        raise HTTPException(status_code=404, detail="Family file not found")

    if str(family_file.parent_a_id) == str(current_user.id):
        sender_type = SenderType.PARENT_A
    elif family_file.parent_b_id and str(family_file.parent_b_id) == str(current_user.id):
        sender_type = SenderType.PARENT_B
    else:
        raise HTTPException(status_code=403, detail="Not authorized for this child's family")

    sender_name = f"{current_user.first_name or ''} {current_user.last_name or ''}".strip() or "Parent"

    thread_contact_id = None
    if data.recipient_type == SenderType.CIRCLE_CONTACT:
        contact = (
            await db.execute(select(CircleContact).where(CircleContact.id == data.recipient_id))
        ).scalar_one_or_none()
        if (
            contact is None
            or str(contact.family_file_id) != str(family_file.id)
            or not contact.is_active
            or (contact.child_id and str(contact.child_id) != str(child.id))
        ):
            raise HTTPException(status_code=404, detail="That contact isn't in this child's circle")
        thread_contact_id = str(contact.id)
        # Labelled for the child and the contact, who see it in their thread.
        sender_name = f"{(current_user.first_name or 'Parent').strip()} (parent)"
    elif data.recipient_type == SenderType.CHILD:
        if str(data.recipient_id) != str(child.id):
            raise HTTPException(status_code=400, detail="Invalid recipient")
    else:
        raise HTTPException(status_code=400, detail="Invalid recipient")

    result = await _moderate_and_save(
        db,
        data=data,
        family_file=family_file,
        child=child,
        sender_role=chat_guard.ROLE_PARENT,
        sender_type=sender_type,
        sender_id=str(current_user.id),
        sender_name=sender_name,
        recipient_id=child.id,
        recipient_type=SenderType.CHILD,
        thread_contact_id=thread_contact_id,
    )
    if isinstance(result, JSONResponse):
        return result
    return (await _message_views([result], VIEWER_PARENT))[0]


# ============================================================
# GET /circle-messages/child/{child_id}/contact/{contact_id}
# ============================================================

@router.get(
    "/child/{child_id}/contact/{contact_id}",
    response_model=CircleMessageListResponse,
)
async def get_conversation_messages(
    child_id: str,
    contact_id: str,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get messages between a child and a contact/parent (child auth).
    Returns messages newest-first, paginated.
    Hidden messages show placeholder text.
    """
    if current_child.child_id != child_id:
        raise HTTPException(status_code=403, detail="Not authorized for this child")

    # Get messages where (sender=child AND recipient=contact) OR (sender=contact AND recipient=child)
    query = (
        select(CircleMessage)
        .where(
            and_(
                CircleMessage.child_id == child_id,
                _thread_clause(child_id, contact_id),
            )
        )
        .order_by(desc(CircleMessage.sent_at))
        .offset(skip)
        .limit(limit)
    )

    result = await db.execute(query)
    messages = result.scalars().all()

    # Get total count
    count_query = (
        select(func.count(CircleMessage.id))
        .where(
            and_(
                CircleMessage.child_id == child_id,
                _thread_clause(child_id, contact_id),
            )
        )
    )
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0

    return CircleMessageListResponse(
        items=await _message_views(messages, VIEWER_CHILD),
        total=total,
        skip=skip,
        limit=limit,
    )


@router.get(
    "/contact/child/{child_id}",
    response_model=CircleMessageListResponse,
)
async def get_conversation_messages_as_contact(
    child_id: str,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get messages between a circle contact and a child (contact auth).
    """
    await require_child_consent(db, child_id)
    contact_id = current_circle_user.contact_id

    query = (
        select(CircleMessage)
        .where(
            and_(
                CircleMessage.child_id == child_id,
                _thread_clause(child_id, contact_id),
            )
        )
        .order_by(desc(CircleMessage.sent_at))
        .offset(skip)
        .limit(limit)
    )

    result = await db.execute(query)
    messages = result.scalars().all()

    count_query = (
        select(func.count(CircleMessage.id))
        .where(
            and_(
                CircleMessage.child_id == child_id,
                _thread_clause(child_id, contact_id),
            )
        )
    )
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0

    return CircleMessageListResponse(
        items=await _message_views(messages, VIEWER_CONTACT),
        total=total,
        skip=skip,
        limit=limit,
    )


@router.get(
    "/parent/child/{child_id}/contact/{contact_id}",
    response_model=CircleMessageListResponse,
)
async def get_conversation_messages_as_parent(
    child_id: str,
    contact_id: str,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get messages between a child and contact/parent (parent auth).
    Parents can view all their child's conversations.
    """
    # Verify parent has access to this child
    child_result = await db.execute(select(Child).where(Child.id == child_id))
    child = child_result.scalar_one_or_none()
    if not child:
        raise HTTPException(status_code=404, detail="Child not found")

    family_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == child.family_file_id)
    )
    family_file = family_result.scalar_one_or_none()
    if not family_file or str(current_user.id) not in [str(family_file.parent_a_id), str(family_file.parent_b_id)]:
        raise HTTPException(status_code=403, detail="Not authorized for this child")

    query = (
        select(CircleMessage)
        .where(
            and_(
                CircleMessage.child_id == child_id,
                _thread_clause(child_id, contact_id),
            )
        )
        .order_by(desc(CircleMessage.sent_at))
        .offset(skip)
        .limit(limit)
    )

    result = await db.execute(query)
    messages = result.scalars().all()

    count_query = (
        select(func.count(CircleMessage.id))
        .where(
            and_(
                CircleMessage.child_id == child_id,
                _thread_clause(child_id, contact_id),
            )
        )
    )
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0

    return CircleMessageListResponse(
        items=await _message_views(messages, VIEWER_PARENT),
        total=total,
        skip=skip,
        limit=limit,
    )


# ============================================================
# GET /circle-messages/conversations — List active conversations
# ============================================================

@router.get(
    "/conversations/child",
    response_model=CircleConversationListResponse,
)
async def get_conversations_as_child(
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get all active conversations for a child.
    Returns unique conversation partners with last message and unread count.
    """
    child_id = current_child.child_id

    # Get latest message per conversation partner using a subquery
    # First, get all unique partners
    partner_query = (
        select(
            CircleMessage.sender_id,
            CircleMessage.sender_type,
            CircleMessage.sender_name,
            CircleMessage.recipient_id,
            CircleMessage.recipient_type,
            CircleMessage.content,
            CircleMessage.sent_at,
            CircleMessage.is_hidden,
            CircleMessage.thread_contact_id,
        )
        .where(
            and_(
                CircleMessage.child_id == child_id,
                or_(
                    CircleMessage.sender_id == child_id,
                    CircleMessage.recipient_id == child_id,
                ),
            )
        )
        .order_by(desc(CircleMessage.sent_at))
    )

    result = await db.execute(partner_query)
    all_messages = result.all()

    # Group by conversation partner
    conversations = {}
    for msg in all_messages:
        # Determine who the partner is
        if msg.thread_contact_id:
            # A parent's post in the child's conversation with a contact.
            partner_id = msg.thread_contact_id
            partner_type = SenderType.CIRCLE_CONTACT
            partner_name = ""
        elif msg.sender_id == child_id:
            partner_id = msg.recipient_id
            partner_type = msg.recipient_type
            partner_name = ""  # We'll look this up
        else:
            partner_id = msg.sender_id
            partner_type = msg.sender_type
            partner_name = msg.sender_name

        if partner_id not in conversations:
            conversations[partner_id] = {
                "partner_id": partner_id,
                "partner_type": partner_type,
                "partner_name": partner_name,
                "last_message": chat_guard.HIDDEN_PLACEHOLDER if msg.is_hidden else msg.content,
                "last_message_at": msg.sent_at,
                "child_id": child_id,
            }

    # Get unread counts per partner
    for partner_id in conversations:
        unread_result = await db.execute(
            select(func.count(CircleMessage.id)).where(
                and_(
                    CircleMessage.child_id == child_id,
                    CircleMessage.sender_id == partner_id,
                    CircleMessage.recipient_id == child_id,
                    CircleMessage.is_read == False,
                    CircleMessage.is_hidden == False,
                )
            )
        )
        conversations[partner_id]["unread_count"] = unread_result.scalar() or 0

    # Look up partner names for recipients (where child sent first)
    for partner_id, conv in conversations.items():
        if not conv["partner_name"]:
            # Try circle contact
            contact_result = await db.execute(
                select(CircleContact).where(CircleContact.id == partner_id)
            )
            contact = contact_result.scalar_one_or_none()
            if contact:
                conv["partner_name"] = contact.contact_name
            else:
                # Try user (parent)
                user_result = await db.execute(
                    select(User).where(User.id == partner_id)
                )
                user = user_result.scalar_one_or_none()
                if user:
                    conv["partner_name"] = f"{user.first_name or ''} {user.last_name or ''}".strip() or "Parent"

    items = [
        CircleConversationResponse(**conv) for conv in conversations.values()
    ]
    # Sort by last_message_at descending
    items.sort(key=lambda x: x.last_message_at or datetime.min, reverse=True)

    return CircleConversationListResponse(items=items, total=len(items))


@router.get(
    "/conversations/contact",
    response_model=CircleConversationListResponse,
)
async def get_conversations_as_contact(
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get all active conversations for a circle contact.
    Each conversation is with a specific child.
    """
    contact_id = current_circle_user.contact_id

    partner_query = (
        select(CircleMessage)
        .where(
            or_(
                CircleMessage.sender_id == contact_id,
                CircleMessage.recipient_id == contact_id,
                CircleMessage.thread_contact_id == contact_id,
            )
        )
        .order_by(desc(CircleMessage.sent_at))
    )

    result = await db.execute(partner_query)
    all_messages = result.scalars().all()

    # Group by child_id (each conversation is with a specific child)
    conversations = {}
    for msg in all_messages:
        child_id = msg.child_id
        if child_id not in conversations:
            conversations[child_id] = {
                "partner_id": child_id,
                "partner_type": SenderType.CHILD,
                "partner_name": "",
                "last_message": chat_guard.HIDDEN_PLACEHOLDER if msg.is_hidden else msg.content,
                "last_message_at": msg.sent_at,
                "child_id": child_id,
            }

    # Look up child names and unread counts
    for child_id, conv in conversations.items():
        child_result = await db.execute(select(Child).where(Child.id == child_id))
        child = child_result.scalar_one_or_none()
        if child:
            conv["partner_name"] = child.first_name or "Child"
            conv["child_name"] = child.first_name

        unread_result = await db.execute(
            select(func.count(CircleMessage.id)).where(
                and_(
                    CircleMessage.child_id == child_id,
                    CircleMessage.sender_id == child_id,
                    CircleMessage.recipient_id == contact_id,
                    CircleMessage.is_read == False,
                    CircleMessage.is_hidden == False,
                )
            )
        )
        conv["unread_count"] = unread_result.scalar() or 0

    items = [CircleConversationResponse(**conv) for conv in conversations.values()]
    items.sort(key=lambda x: x.last_message_at or datetime.min, reverse=True)

    return CircleConversationListResponse(items=items, total=len(items))


# ============================================================
# PUT /circle-messages/{message_id}/read — Mark as read
# ============================================================

@router.put("/{message_id}/read", status_code=status.HTTP_200_OK)
async def mark_message_read(
    message_id: str,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    """Mark a message as read (child auth)."""
    result = await db.execute(
        select(CircleMessage).where(CircleMessage.id == message_id)
    )
    message = result.scalar_one_or_none()
    if not message:
        raise HTTPException(status_code=404, detail="Message not found")

    if message.recipient_id != current_child.child_id:
        raise HTTPException(status_code=403, detail="Not the recipient of this message")

    message.mark_read()
    await db.commit()
    return {"status": "ok"}


@router.put("/contact/{message_id}/read", status_code=status.HTTP_200_OK)
async def mark_message_read_as_contact(
    message_id: str,
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db),
):
    """Mark a message as read (contact auth)."""
    result = await db.execute(
        select(CircleMessage).where(CircleMessage.id == message_id)
    )
    message = result.scalar_one_or_none()
    if not message:
        raise HTTPException(status_code=404, detail="Message not found")

    if message.recipient_id != current_circle_user.contact_id:
        raise HTTPException(status_code=403, detail="Not the recipient of this message")

    message.mark_read()
    await db.commit()
    return {"status": "ok"}


# ============================================================
# GET /circle-messages/unread-count — Total unread messages
# ============================================================

@router.get("/unread-count/child", response_model=UnreadCountResponse)
async def get_unread_count_as_child(
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    """Get total unread message count for a child."""
    result = await db.execute(
        select(func.count(CircleMessage.id)).where(
            and_(
                CircleMessage.recipient_id == current_child.child_id,
                CircleMessage.is_read == False,
                CircleMessage.is_hidden == False,
            )
        )
    )
    count = result.scalar() or 0
    return UnreadCountResponse(count=count)


@router.get("/unread-count/contact", response_model=UnreadCountResponse)
async def get_unread_count_as_contact(
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db),
):
    """Get total unread message count for a circle contact."""
    result = await db.execute(
        select(func.count(CircleMessage.id)).where(
            and_(
                CircleMessage.recipient_id == current_circle_user.contact_id,
                CircleMessage.is_read == False,
                CircleMessage.is_hidden == False,
            )
        )
    )
    count = result.scalar() or 0
    return UnreadCountResponse(count=count)


# ============================================================
# ARIA Intervention Reporting Endpoints
# ============================================================

@router.get(
    "/interventions/{family_file_id}",
    response_model=InterventionListResponse,
)
async def get_interventions(
    family_file_id: str,
    start_date: Optional[str] = Query(None, description="Start date (ISO format)"),
    end_date: Optional[str] = Query(None, description="End date (ISO format)"),
    severity: Optional[str] = Query(None, pattern=r"^(mild|moderate|severe)$"),
    category: Optional[str] = Query(None, description="Filter by ARIA category"),
    sender_type: Optional[str] = Query(None, pattern=r"^(child|parent_a|parent_b|circle_contact)$"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get ARIA intervention history for a family file.

    Returns all flagged messages with full intervention metadata,
    filterable by date range, severity, category, and sender type.
    Court-ready data for professional reports.
    """
    # Verify parent access
    family_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == family_file_id)
    )
    family_file = family_result.scalar_one_or_none()
    if not family_file or str(current_user.id) not in [str(family_file.parent_a_id), str(family_file.parent_b_id)]:
        raise HTTPException(status_code=403, detail="Not authorized for this family file")

    # Build query for flagged messages
    filters = [
        CircleMessage.family_file_id == family_file_id,
        CircleMessage.aria_flagged == True,
    ]

    if start_date:
        try:
            filters.append(CircleMessage.sent_at >= datetime.fromisoformat(start_date))
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid start_date format")

    if end_date:
        try:
            filters.append(CircleMessage.sent_at <= datetime.fromisoformat(end_date))
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid end_date format")

    if severity:
        severity_map = {"mild": 1, "moderate": 2, "severe": 3}
        filters.append(CircleMessage.aria_intervention_level == severity_map.get(severity))

    if category:
        filters.append(CircleMessage.aria_all_categories.contains(category))

    if sender_type:
        filters.append(CircleMessage.sender_type == sender_type)

    # Get interventions
    query = (
        select(CircleMessage)
        .where(and_(*filters))
        .order_by(desc(CircleMessage.sent_at))
        .offset(skip)
        .limit(limit)
    )
    result = await db.execute(query)
    messages = result.scalars().all()

    # Get total count
    count_query = select(func.count(CircleMessage.id)).where(and_(*filters))
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0

    # Map to intervention records
    items = []
    for msg in messages:
        categories = []
        if msg.aria_all_categories:
            try:
                categories = json.loads(msg.aria_all_categories)
            except (json.JSONDecodeError, TypeError):
                categories = [msg.aria_category] if msg.aria_category else []

        severity_names = {0: "safe", 1: "mild", 2: "moderate", 3: "severe"}
        items.append(InterventionRecord(
            message_id=msg.id,
            sent_at=msg.sent_at,
            sender_type=msg.sender_type,
            sender_name=msg.sender_name,
            severity=severity_names.get(msg.aria_intervention_level, "unknown"),
            categories=categories,
            original_content=msg.original_content,
            final_content=msg.content,
            suggested_rewrite=msg.aria_suggested_rewrite,
            user_action=msg.user_action,
            aria_score=msg.aria_score,
            response_time_ms=msg.aria_response_time_ms,
        ))

    return InterventionListResponse(items=items, total=total)


@router.get(
    "/intervention-stats/{family_file_id}",
    response_model=InterventionStatsResponse,
)
async def get_intervention_stats(
    family_file_id: str,
    start_date: Optional[str] = Query(None, description="Start date (ISO format)"),
    end_date: Optional[str] = Query(None, description="End date (ISO format)"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get ARIA intervention statistics/summary for a family file.

    Returns aggregated metrics: total messages, flag rate, breakdowns
    by category, sender, severity, user action, and escalation trends.
    Designed for dashboard cards and professional court reports.
    """
    # Verify parent access
    family_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == family_file_id)
    )
    family_file = family_result.scalar_one_or_none()
    if not family_file or str(current_user.id) not in [str(family_file.parent_a_id), str(family_file.parent_b_id)]:
        raise HTTPException(status_code=403, detail="Not authorized for this family file")

    # Date filters
    date_filters = [CircleMessage.family_file_id == family_file_id]
    if start_date:
        try:
            date_filters.append(CircleMessage.sent_at >= datetime.fromisoformat(start_date))
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid start_date format")
    if end_date:
        try:
            date_filters.append(CircleMessage.sent_at <= datetime.fromisoformat(end_date))
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid end_date format")

    # Total messages
    total_result = await db.execute(
        select(func.count(CircleMessage.id)).where(and_(*date_filters))
    )
    total_messages = total_result.scalar() or 0

    # Total flagged
    flagged_filters = date_filters + [CircleMessage.aria_flagged == True]
    flagged_result = await db.execute(
        select(func.count(CircleMessage.id)).where(and_(*flagged_filters))
    )
    total_flagged = flagged_result.scalar() or 0

    flag_rate = round(total_flagged / total_messages, 4) if total_messages > 0 else 0.0

    # Get all flagged messages for detailed breakdowns
    flagged_query = (
        select(CircleMessage)
        .where(and_(*flagged_filters))
        .order_by(CircleMessage.sent_at)
    )
    flagged_msgs_result = await db.execute(flagged_query)
    flagged_msgs = flagged_msgs_result.scalars().all()

    # By category
    by_category = {}
    for msg in flagged_msgs:
        cats = []
        if msg.aria_all_categories:
            try:
                cats = json.loads(msg.aria_all_categories)
            except (json.JSONDecodeError, TypeError):
                cats = [msg.aria_category] if msg.aria_category else []
        elif msg.aria_category:
            cats = [msg.aria_category]
        for cat in cats:
            by_category[cat] = by_category.get(cat, 0) + 1

    # By sender
    by_sender = {}
    for msg in flagged_msgs:
        st = msg.sender_type
        if st not in by_sender:
            by_sender[st] = {"sent": 0, "flagged": 0}
        by_sender[st]["flagged"] += 1

    # Add total sent counts per sender type
    for st in by_sender:
        sent_result = await db.execute(
            select(func.count(CircleMessage.id)).where(
                and_(*date_filters, CircleMessage.sender_type == st)
            )
        )
        by_sender[st]["sent"] = sent_result.scalar() or 0

    # By severity
    severity_names = {1: "mild", 2: "moderate", 3: "severe"}
    by_severity = {}
    for msg in flagged_msgs:
        level = msg.aria_intervention_level
        name = severity_names.get(level, "unknown")
        by_severity[name] = by_severity.get(name, 0) + 1

    # By user action
    by_user_action = {}
    for msg in flagged_msgs:
        action = msg.user_action or "no_response"
        by_user_action[action] = by_user_action.get(action, 0) + 1

    # Escalation trend (compare first half vs second half of flagged messages)
    escalation_trend = "stable"
    if len(flagged_msgs) >= 4:
        midpoint = len(flagged_msgs) // 2
        first_half_avg = sum(
            (m.aria_intervention_level or 0) for m in flagged_msgs[:midpoint]
        ) / midpoint
        second_half_avg = sum(
            (m.aria_intervention_level or 0) for m in flagged_msgs[midpoint:]
        ) / (len(flagged_msgs) - midpoint)
        if second_half_avg > first_half_avg + 0.3:
            escalation_trend = "increasing"
        elif second_half_avg < first_half_avg - 0.3:
            escalation_trend = "decreasing"

    # Time distribution (by hour bucket)
    time_distribution = {"morning": 0, "afternoon": 0, "evening": 0, "night": 0}
    for msg in flagged_msgs:
        hour = msg.sent_at.hour
        if 6 <= hour < 12:
            time_distribution["morning"] += 1
        elif 12 <= hour < 17:
            time_distribution["afternoon"] += 1
        elif 17 <= hour < 22:
            time_distribution["evening"] += 1
        else:
            time_distribution["night"] += 1

    return InterventionStatsResponse(
        total_messages=total_messages,
        total_flagged=total_flagged,
        flag_rate=flag_rate,
        by_category=by_category,
        by_sender=by_sender,
        by_severity=by_severity,
        by_user_action=by_user_action,
        escalation_trend=escalation_trend,
        time_distribution=time_distribution,
    )


# ============================================================
# GET /circle-messages/safety-events/{family_file_id}
# Every flagged or blocked attempt, including ones never delivered
# ============================================================

@router.get(
    "/safety-events/{family_file_id}",
    response_model=ChatSafetyEventListResponse,
)
async def get_chat_safety_events(
    family_file_id: str,
    child_id: Optional[str] = Query(None),
    action: Optional[str] = Query(
        None, pattern=r"^(blocked|rewrite_offered|delivered_flagged|image_refused)$"
    ),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Parent oversight: the record of every flagged or blocked attempt in chats
    their child takes part in (My Circle and the parent-child inbox), with the
    original text. Blocked messages appear only here; they are never saved to
    the conversation.
    """
    family_file = await chat_guard.get_family_file(db, family_file_id)
    if not family_file or str(current_user.id) not in [
        str(family_file.parent_a_id), str(family_file.parent_b_id)
    ]:
        raise HTTPException(status_code=403, detail="Not authorized for this family file")

    filters = [ChatSafetyEvent.family_file_id == family_file_id]
    if child_id:
        filters.append(ChatSafetyEvent.child_id == child_id)
    if action:
        filters.append(ChatSafetyEvent.action_taken == action)

    result = await db.execute(
        select(ChatSafetyEvent)
        .where(and_(*filters))
        .order_by(desc(ChatSafetyEvent.created_at))
        .offset(skip)
        .limit(limit)
    )
    events = result.scalars().all()
    total_result = await db.execute(
        select(func.count(ChatSafetyEvent.id)).where(and_(*filters))
    )
    return ChatSafetyEventListResponse(
        items=[ChatSafetyEventRecord.model_validate(e) for e in events],
        total=total_result.scalar() or 0,
    )


# ============================================================
# Child-initiated safety: report/block a circle contact + SOS
# ============================================================


@router.post(
    "/child/report-contact/{contact_id}",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Child reports/blocks a circle contact (C4)",
    description=(
        "Child-side safety action. Auto-deactivates the contact immediately and "
        "fires high-priority notifications to BOTH parents. No child reasoning "
        "string is required — a kid's tap is enough. Tamper-evident EventLog entry."
    ),
)
async def child_report_contact(
    contact_id: str,
    body: dict | None = None,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(CircleContact).where(CircleContact.id == contact_id))
    contact = result.scalar_one_or_none()
    if not contact:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found")

    # Verify the contact belongs to this child's family file
    if str(contact.family_file_id) != str(current_child.family_file_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to report this contact",
        )

    reason = ((body or {}).get("reason") or "").strip()[:500]
    category = (body or {}).get("category") or "safety"
    if category not in ("safety", "inappropriate", "bypass", "other"):
        category = "safety"

    # Kid-initiated report is always treated as critical — auto-block
    contact.is_active = False

    # Fetch family file + child for notifications
    ff_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == current_child.family_file_id)
    )
    family_file = ff_result.scalar_one_or_none()
    child_result = await db.execute(select(Child).where(Child.id == current_child.child_id))
    child = child_result.scalar_one_or_none()
    child_name = (child.first_name if child else None) or current_child.username or "Your child"
    contact_name = contact.contact_name or "Contact"

    # Tamper-evident audit entry
    event_data = {
        "contact_name": contact_name,
        "contact_email": contact.contact_email,
        "relationship_type": contact.relationship_type,
        "reported_by": "child",
        "child_id": str(current_child.child_id),
        "child_user_id": str(current_child.id),
        "category": category,
        "severity": "critical",
        "reason": reason or "(no reason given — child-initiated)",
        "auto_blocked": True,
    }
    await _create_event_log(
        db=db,
        family_file_id=str(contact.family_file_id),
        event_type="circle_contact_reported",
        category="safety",
        actor_id=str(current_child.id),
        severity="critical",
        related_resource_type="circle_contact",
        related_resource_id=str(contact.id),
        event_data=event_data,
    )

    # Notify BOTH parents — high priority, not silent
    parent_ids = []
    if family_file:
        if family_file.parent_a_id:
            parent_ids.append(str(family_file.parent_a_id))
        if family_file.parent_b_id:
            parent_ids.append(str(family_file.parent_b_id))

    for pid in parent_ids:
        try:
            await push_service.send_notification(
                db=db,
                user_id=pid,
                title=f"Safety alert: {child_name} blocked a contact",
                body=(
                    f"{child_name} used the block & report button on {contact_name}. "
                    f"The contact has been removed. Open CommonGround to review."
                ),
                url="/my-circle/contact",
                tag=f"child-safety-report-{contact.id}",
                data={
                    "type": "child_reported_contact",
                    "contact_id": str(contact.id),
                    "child_id": str(current_child.child_id),
                    "priority": "high",
                },
            )
        except Exception as e:
            logger.error(f"Failed to notify parent {pid} of child safety report: {e}")
            capture_error(e)

    try:
        await ActivityService.create_activity(
            db=db,
            family_file_id=str(contact.family_file_id),
            activity_type=ActivityType.CIRCLE_CONTACT_BLOCKED.value,
            actor_id=str(current_child.id),
            actor_name=child_name,
            subject_type="circle_contact",
            subject_id=str(contact.id),
            subject_name=contact_name,
            title=f"{child_name} reported and blocked {contact_name}",
            description=reason or "Child used the in-app block & report button.",
            severity="critical",
        )
    except Exception as e:
        logger.error(f"Failed to log child-safety activity: {e}")
        capture_error(e)

    await db.commit()
    return {
        "reported": True,
        "blocked": True,
        "contact_id": str(contact.id),
        "message": "This contact has been blocked. Your parents have been notified.",
    }


SOS_EMAIL_COOLDOWN = timedelta(minutes=2)
SOS_CONTEXT_LABELS = {
    "chat": "a chat", "call": "a call", "theater": "movies", "library": "the library",
    "arcade": "games", "chores": "chores", "rewards": "rewards", "messages": "messages",
    "people": "their people", "calendar": "the calendar", "wallet": "the wallet",
    "home": "KidSpace home",
}


@router.post(
    "/child/sos",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Child 'I need help' signal",
    description=(
        "Fires an urgent notification to BOTH parents. Never blocks — designed to "
        "be reachable from any KidSpace screen. Logs an EventLog with severity=critical."
    ),
)
async def child_sos(
    body: dict | None = None,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    note = ((body or {}).get("note") or "").strip()[:500]
    context = ((body or {}).get("context") or "").strip()[:100]  # e.g. "chat", "call", "theater"

    ff_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == current_child.family_file_id)
    )
    family_file = ff_result.scalar_one_or_none()
    child_result = await db.execute(select(Child).where(Child.id == current_child.child_id))
    child = child_result.scalar_one_or_none()
    child_name = (child.first_name if child else None) or current_child.username or "Your child"

    await _create_event_log(
        db=db,
        family_file_id=str(current_child.family_file_id),
        event_type="child_safety_sos",
        category="safety",
        actor_id=str(current_child.id),
        severity="critical",
        related_resource_type="child",
        related_resource_id=str(current_child.child_id),
        event_data={
            "child_name": child_name,
            "child_id": str(current_child.child_id),
            "context": context or "unspecified",
            "note": note,
        },
    )

    parent_ids = []
    if family_file:
        if family_file.parent_a_id:
            parent_ids.append(str(family_file.parent_a_id))
        if family_file.parent_b_id:
            parent_ids.append(str(family_file.parent_b_id))

    # Push alone isn't enough: most parents never turn it on. Every alert goes
    # to each parent's in-app inbox and by email (critical: retried from the
    # outbox), plus push where they have it. Email is skipped for repeat taps
    # within a couple of minutes so a frightened child can't flood an inbox.
    recent_cutoff = datetime.utcnow() - SOS_EMAIL_COOLDOWN
    recent = await db.execute(
        select(func.count(Notification.id)).where(
            Notification.family_file_id == str(current_child.family_file_id),
            Notification.notification_type == NotificationType.CHILD_SOS.value,
            Notification.created_at >= recent_cutoff,
        )
    )
    send_email = int(recent.scalar() or 0) == 0

    where = f" from {SOS_CONTEXT_LABELS.get(context, context)}" if context else ""
    title = f"{child_name} needs help"
    body_text = f"{child_name} tapped the help button{where}. Please check on them now."
    if note:
        body_text += f' They wrote: "{note}"'
    action_url = f"/family-files/{current_child.family_file_id}"

    in_app = 0
    pushed = 0
    notifier = NotificationService()
    for pid in parent_ids:
        try:
            await notifier.create(
                db,
                user_id=pid,
                notification_type=NotificationType.CHILD_SOS.value,
                title=title,
                body=body_text[:1000],
                action_url=action_url,
                family_file_id=str(current_child.family_file_id),
                metadata={
                    "child_name": child_name,
                    "child_id": str(current_child.child_id),
                    "context": context,
                    "priority": "high",
                },
                send_email=send_email,
            )
            in_app += 1
        except Exception as e:
            logger.error(f"Failed to record SOS for parent {pid}: {e}")
            capture_error(e)
            await db.rollback()
        try:
            pushed += await push_service.send_notification(
                db=db,
                user_id=pid,
                title=title,
                body=body_text[:200],
                url=action_url,
                tag=f"child-sos-{current_child.id}",
                data={
                    "type": "child_sos",
                    "child_id": str(current_child.child_id),
                    "context": context,
                    "priority": "high",
                },
            ) or 0
        except Exception as e:
            logger.error(f"Failed to push SOS to parent {pid}: {e}")
            capture_error(e)

    await db.commit()
    if not in_app:
        # Nobody was told: say so, so the child is sent to a grown-up instead
        # of being told their parents know.
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="We couldn't reach your parents. Please find a grown-up you trust.",
        )
    return {
        "sent": True,
        "parents_notified": in_app,
        "push_sent": pushed,
        "email_sent": send_email,
        "message": "Your parents have been notified. They'll check on you soon.",
    }
