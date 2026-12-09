"""
Message endpoints with ARIA integration.

Handles parent-to-parent communication with AI-powered conflict prevention.
"""

from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Body, Depends, HTTPException, Request, status, Query, UploadFile, File, BackgroundTasks
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, or_, desc, text, func
from sqlalchemy.orm import selectinload

from app.core import llm
from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import User
from app.models.message import Message, MessageFlag, MessageThread
from app.models.message_attachment import MessageAttachment
from app.models.case import Case, CaseParticipant
from app.models.child import Child
from app.models.family_file import FamilyFile
from app.schemas.message import (
    MessageCreate,
    MessageResponse,
    MessageWithFlagResponse,
    InterventionAction,
    ARIAAnalysisResponse,
    AnalyticsResponse,
    ThreadCreate,
    ThreadResponse,
    MessageAttachmentResponse,
    AttachmentUploadResponse,
)
from app.services.aria import aria_service
from app.services.activity import log_message_activity
from app.services.push import push_service
from app.services.storage import (
    storage_service,
    StorageBucket,
    build_attachment_path,
    validate_attachment,
    MAX_ATTACHMENT_SIZE,
)
from app.core.websocket import manager
from datetime import datetime, timedelta
import uuid
import hashlib
import logging
import json

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)


router = APIRouter()


class AnalyzeDraftBody(BaseModel):
    content: str = Field(..., min_length=1, max_length=10000)
    case_id: Optional[str] = None
    family_file_id: Optional[str] = None


@router.post("/analyze", response_model=ARIAAnalysisResponse)
async def analyze_message_content(
    request: Request,
    body: Optional[AnalyzeDraftBody] = Body(None),
    content: Optional[str] = Query(None, min_length=1, description="Deprecated: send in the body"),
    case_id: Optional[str] = Query(None, description="Case ID for context (legacy)"),
    family_file_id: Optional[str] = Query(None, description="Family File ID for context"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Analyze message content before sending (preview mode).

    This allows users to check their message before sending.
    Uses case-level or family file-level ARIA settings (provider and enabled status).

    Args:
        content: Message content to analyze
        case_id: Case ID for context (legacy support)
        family_file_id: Family File ID for context (preferred)

    Returns:
        ARIA analysis result
    """
    # Draft text belongs in the body: query strings end up in access logs and
    # error reports. The query parameter is kept for older clients.
    if body is not None:
        content = body.content
        case_id = body.case_id or case_id
        family_file_id = body.family_file_id or family_file_id
    if not content or not content.strip():
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="content is required")

    aria_enabled = True
    ai_provider = settings.ARIA_DEFAULT_PROVIDER
    case_context = {"children": []}

    # Check which context to use
    if family_file_id:
        # Get family file and verify access
        result = await db.execute(
            select(FamilyFile).where(FamilyFile.id == family_file_id)
        )
        family_file = result.scalar_one_or_none()

        if not family_file:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Family file not found"
            )

        # Verify user has access to family file
        if current_user.id not in [family_file.parent_a_id, family_file.parent_b_id]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You don't have access to this family file"
            )

        # Get family file ARIA settings
        aria_enabled = family_file.aria_enabled
        ai_provider = family_file.aria_provider or settings.ARIA_DEFAULT_PROVIDER

        # Get children from family file for context
        children_result = await db.execute(
            select(Child).where(
                and_(
                    Child.family_file_id == family_file_id,
                    Child.is_active == True
                )
            )
        )
        children = children_result.scalars().all()

        case_context = {
            "children": [
                {
                    "first_name": child.first_name,
                    "age": (datetime.utcnow().date() - child.date_of_birth).days // 365 if child.date_of_birth else None
                }
                for child in children
            ]
        }

    elif case_id:
        # Legacy: Get case and verify access
        result = await db.execute(
            select(Case).where(Case.id == case_id)
        )
        case = result.scalar_one_or_none()

        if not case:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Case not found"
            )

        # Verify user has access to case
        participant_result = await db.execute(
            select(CaseParticipant).where(
                and_(
                    CaseParticipant.case_id == case_id,
                    CaseParticipant.user_id == current_user.id,
                    CaseParticipant.is_active == True
                )
            )
        )
        participant = participant_result.scalar_one_or_none()

        if not participant:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You don't have access to this case"
            )

        # Get case ARIA settings
        aria_enabled = case.aria_enabled
        ai_provider = case.aria_provider or settings.ARIA_DEFAULT_PROVIDER

        # Get case context (children for context)
        children_result = await db.execute(
            select(Child).where(
                and_(
                    Child.case_id == case_id,
                    Child.is_active == True
                )
            )
        )
        children = children_result.scalars().all()

        case_context = {
            "children": [
                {
                    "first_name": child.first_name,
                    "age": (datetime.utcnow().date() - child.date_of_birth).days // 365
                }
                for child in children
            ]
        }
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either case_id or family_file_id is required"
        )

    # Check if ARIA is enabled
    if not aria_enabled:
        # ARIA disabled - return clean result
        return ARIAAnalysisResponse(
            toxicity_level="green",
            toxicity_score=0.0,
            categories=[],
            triggers=[],
            explanation="ARIA analysis is disabled",
            suggestion=None,
            is_flagged=False
        )

    # Plan: on Web Starter the AI check runs only for flagged or long drafts,
    # and there are no rewrite suggestions.
    from app.services.aria_heat_window import free_tier_needs_ai
    from app.services.feature_gate import feature_gate, tier_allows

    draft_rewrites_allowed = tier_allows(
        await feature_gate.resolve_tier(db, current_user, family_file_id), "aria_rewrites"
    )

    if getattr(settings, "ARIA3_ENABLED", False):
        # ── ARIA 3 preview: same pipeline as send, so the draft verdict matches ──
        from app.services.aria3 import Direction as Aria3Direction, review as aria3_review
        from app.services.aria3.adapters import to_sentiment as aria3_to_sentiment
        from app.services.aria3.rules import check as aria3_rules

        use_ai = draft_rewrites_allowed or free_tier_needs_ai(
            content, aria3_rules(content, Aria3Direction.PARENT_TO_PARENT).flagged
        )
        res = await aria3_review(content, Aria3Direction.PARENT_TO_PARENT, use_ai=use_ai)
        sa = aria3_to_sentiment(res, content)
        score = sa.toxicity_score
        return ARIAAnalysisResponse(
            toxicity_level="green" if score < 0.2 else "yellow" if score < 0.5 else "orange" if score < 0.8 else "red",
            toxicity_score=score,
            categories=[c.value for c in sa.categories],
            triggers=sa.triggers,
            explanation=sa.explanation,
            suggestion=sa.suggestion if draft_rewrites_allowed else None,
            is_flagged=sa.is_flagged,
            analysis_degraded=True if (use_ai and not res.ai_reviewed) else None,
        )

    # Check if V2 is enabled
    use_v2 = getattr(settings, 'ARIA_V2_ENABLED', False) and family_file_id
    analyze_degraded = False

    if use_v2:
        # V2 Sentinel Shield analysis
        try:
            # Get the other parent's first name for context-aware coaching
            other_parent_name = None
            analyze_recipient_id = ""
            if family_file_id and family_file:
                analyze_other_parent_id = (
                    family_file.parent_b_id
                    if current_user.id == family_file.parent_a_id
                    else family_file.parent_a_id
                )
                if analyze_other_parent_id:
                    analyze_recipient_id = str(analyze_other_parent_id)
                    other_parent_result = await db.execute(
                        select(User.first_name).where(User.id == analyze_other_parent_id)
                    )
                    other_parent_name = other_parent_result.scalar_one_or_none()

            v2_result = await aria_service.analyze_message_v2(
                db=db,
                message_text=content,
                sender_id=str(current_user.id),
                recipient_id=analyze_recipient_id,
                family_file_id=family_file_id,
                other_parent_name=other_parent_name,
                record=False,  # a preview is not a sent message
                free_tier=not draft_rewrites_allowed,
            )

            score = v2_result["toxicity_score"]
            if score < 0.2:
                toxicity_level = "green"
            elif score < 0.5:
                toxicity_level = "yellow"
            elif score < 0.8:
                toxicity_level = "orange"
            else:
                toxicity_level = "red"

            return ARIAAnalysisResponse(
                toxicity_level=toxicity_level,
                toxicity_score=score,
                categories=v2_result.get("categories", []),
                triggers=v2_result.get("triggers", []),
                explanation=v2_result.get("explanation", ""),
                suggestion=v2_result.get("suggestion"),
                is_flagged=v2_result.get("is_flagged", False),
                category_confidence=v2_result.get("category_confidence"),
                window_heat_score=v2_result.get("window_heat_score"),
                domain_scores=v2_result.get("domain_scores"),
                session_patterns=v2_result.get("session_patterns"),
                baseline_deviation=v2_result.get("baseline_deviation"),
                time_frequency_flags=v2_result.get("time_frequency_flags"),
                recipient_coaching=v2_result.get("recipient_coaching"),
                reporting_tags=v2_result.get("reporting_tags"),
                draft_coaching=v2_result.get("draft_coaching"),
                pattern_forecast=v2_result.get("pattern_forecast"),
                legal_flags=v2_result.get("legal_flags"),
            )
        except Exception as e:
            logger.warning(f"[ARIA V2] Analyze endpoint failed, falling back to V1: {e}")
            analyze_degraded = True
            try:
                from app.utils.sentry_helpers import capture_error
                capture_error(
                    e,
                    tags={"service": "aria", "operation": "v2_analyze_fallback"},
                    context={"family_file_id": str(family_file_id)},
                )
            except Exception:
                pass
            # Fall through to V1

    # V1 analysis
    use_ai = draft_rewrites_allowed or free_tier_needs_ai(
        content, aria_service.analyze_message(content).is_flagged
    )
    from app.services.aria_send_guard import provider_uses_llm

    if provider_uses_llm(ai_provider) and use_ai:
        analysis = await aria_service.analyze_with_ai(content, case_context)
    else:
        result = aria_service.analyze_message(content)
        analysis = {
            "toxicity_score": result.toxicity_score,
            "categories": [cat.value for cat in result.categories],
            "triggers": result.triggers,
            "explanation": result.explanation,
            "suggestions": [result.suggestion] if result.suggestion else [],
            "ai_powered": False,
            "provider": settings.ARIA_DEFAULT_PROVIDER
        }

    is_flagged = analysis["toxicity_score"] > 0.3
    score = analysis["toxicity_score"]
    if score < 0.2:
        toxicity_level = "green"
    elif score < 0.5:
        toxicity_level = "yellow"
    elif score < 0.8:
        toxicity_level = "orange"
    else:
        toxicity_level = "red"

    return ARIAAnalysisResponse(
        toxicity_level=toxicity_level,
        toxicity_score=analysis["toxicity_score"],
        categories=analysis.get("categories", []),
        triggers=analysis.get("triggers", []),
        explanation=analysis.get("explanation", ""),
        suggestion=(
            analysis["suggestions"][0]
            if analysis.get("suggestions") and draft_rewrites_allowed
            else None
        ),
        is_flagged=is_flagged,
        analysis_degraded=analyze_degraded if analyze_degraded else None,
    )


async def _store_reply_suggestions(
    message_id: str,
    family_file_id: Optional[str],
    recipient_id: str,
    message_content: str,
    thread_history: List[str],
    aria_mode: str
) -> None:
    """
    Background task: generate reply suggestions and store them in aria_reply_suggestions.
    Also pushes them via WebSocket to the recipient.
    """
    try:
        suggestions = await aria_service.generate_reply_suggestion(
            incoming_message=message_content,
            thread_history=thread_history,
            aria_mode=aria_mode
        )
        if not suggestions:
            return

        # Store in DB via raw SQL (avoids model dependency)
        from app.core.database import AsyncSessionLocal
        async with AsyncSessionLocal() as db_bg:
            stmt = text("""
                INSERT INTO aria_reply_suggestions
                    (id, message_id, family_file_id, recipient_id, suggestions, aria_mode, created_at)
                VALUES
                    (:id, :msg_id, :ff_id, :recip_id, :suggestions, :aria_mode, NOW())
            """)
            await db_bg.execute(stmt, {
                "id": str(uuid.uuid4()),
                "msg_id": message_id,
                "ff_id": family_file_id,
                "recip_id": recipient_id,
                "suggestions": json.dumps(suggestions),
                "aria_mode": aria_mode,
            })
            await db_bg.commit()

        # Push to recipient via WebSocket
        try:
            await manager.broadcast_to_case(
                message={
                    "type": "aria_reply_suggestions",
                    "message_id": message_id,
                    "suggestions": suggestions,
                },
                case_id=family_file_id,
                exclude_user=None
            )
        except Exception as e:
            logger.warning("ARIA v2 WebSocket push for reply suggestions failed: %s", e)
    except Exception as e:
        logger.warning("ARIA v2 _store_reply_suggestions background task failed: %s", e)


COPARENT_MESSAGE_NOTIFICATION = "coparent_message"


async def _notify_coparent_message(db: AsyncSession, message: Message, sender: User) -> None:
    """Notify the other parent of a new message (no message text: it goes to
    email and lock screens). Skipped while an earlier one is still unread."""
    from app.models.notification import Notification
    from app.models.user import UserProfile
    from app.services.notification_service import NotificationService

    already = (await db.execute(
        select(Notification.id).where(
            Notification.user_id == message.recipient_id,
            Notification.family_file_id == message.family_file_id,
            Notification.notification_type == COPARENT_MESSAGE_NOTIFICATION,
            Notification.is_read.is_(False),
        ).limit(1)
    )).first()
    if already:
        return
    wants_email = (await db.execute(
        select(UserProfile.notification_email).where(UserProfile.user_id == message.recipient_id)
    )).scalar_one_or_none()
    sender_name = f"{sender.first_name or ''} {sender.last_name or ''}".strip() or "Your co-parent"
    await NotificationService().create(
        db,
        user_id=message.recipient_id,
        notification_type=COPARENT_MESSAGE_NOTIFICATION,
        title=f"New message from {sender_name}",
        body=f"{sender_name} sent you a message. Open CommonGround to read it.",
        action_url=f"{settings.FRONTEND_URL.rstrip('/')}/messages?family_file_id={message.family_file_id}",
        family_file_id=message.family_file_id,
        metadata={"message_id": str(message.id), "sender_id": str(sender.id),
                  "cta_text": "Read message"},
        send_email=wants_email is not False,
    )


@router.post("/", response_model=MessageResponse, status_code=status.HTTP_201_CREATED)
async def send_message(
    message_data: MessageCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Send a message with ARIA analysis.

    Supports both court cases (case_id) and family files (family_file_id).

    Flow:
    1. Verify user access to case or family file
    2. Get ARIA settings from case or family file
    3. Analyze message with ARIA (if enabled)
    4. If toxic, create intervention flag (frontend will show UI)
    5. Save message and flag (if any)
    6. Broadcast via WebSocket to other parent

    Args:
        message_data: Message content and metadata

    Returns:
        Created message with ARIA analysis result if flagged
    """
    aria_enabled = True
    ai_provider = settings.ARIA_DEFAULT_PROVIDER
    aria_mode = "standard"  # ARIA v2: default mode
    case_context = {"children": []}
    context_id = None  # For WebSocket broadcast
    thread_history: List[str] = []  # ARIA v2: conversation context for rewriting

    # Determine context: family file or court case
    if message_data.family_file_id:
        # Family File context (preferred)
        result = await db.execute(
            select(FamilyFile).where(FamilyFile.id == message_data.family_file_id)
        )
        family_file = result.scalar_one_or_none()

        if not family_file:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Family file not found"
            )

        # Verify user has access to family file
        if current_user.id not in [family_file.parent_a_id, family_file.parent_b_id]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You don't have access to this family file"
            )

        # Verify recipient is the other parent in the family file
        other_parent_id = family_file.parent_b_id if current_user.id == family_file.parent_a_id else family_file.parent_a_id
        if message_data.recipient_id != other_parent_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Recipient must be the other parent in the family file"
            )

        # A linked agreement or thread must belong to this family file, so a
        # message can't be attached to another family's record.
        if message_data.agreement_id:
            from app.models.agreement import Agreement
            linked = (await db.execute(
                select(Agreement.family_file_id).where(Agreement.id == message_data.agreement_id)
            )).first()
            if not linked or str(linked[0]) != str(family_file.id):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="That agreement isn't part of this family file",
                )
        if message_data.thread_id:
            thread_row = (await db.execute(
                select(MessageThread.participant_ids).where(MessageThread.id == message_data.thread_id)
            )).first()
            if not thread_row or str(current_user.id) not in [str(x) for x in (thread_row[0] or [])]:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="That conversation isn't part of this family file",
                )

        # Get family file ARIA settings
        aria_enabled = family_file.aria_enabled
        ai_provider = family_file.aria_provider or settings.ARIA_DEFAULT_PROVIDER
        aria_mode = getattr(family_file, 'aria_mode', 'standard') or 'standard'
        context_id = message_data.family_file_id

        # ARIA v2: Load recent thread history for contextual rewrite
        history_result = await db.execute(
            select(Message.content)
            .where(Message.family_file_id == message_data.family_file_id)
            .order_by(desc(Message.sent_at))
            .limit(10)
        )
        thread_history = list(reversed([row[0] for row in history_result.fetchall()]))

        # Get children from family file for context
        children_result = await db.execute(
            select(Child).where(
                and_(
                    Child.family_file_id == message_data.family_file_id,
                    Child.is_active == True
                )
            )
        )
        children = children_result.scalars().all()

        case_context = {
            "children": [
                {"first_name": child.first_name}
                for child in children
            ]
        }

    elif message_data.case_id:
        # Court Case context (legacy)
        case_result = await db.execute(
            select(Case).where(Case.id == message_data.case_id)
        )
        case = case_result.scalar_one_or_none()

        if not case:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Case not found"
            )

        # Verify access
        result = await db.execute(
            select(CaseParticipant).where(
                and_(
                    CaseParticipant.case_id == message_data.case_id,
                    CaseParticipant.user_id == current_user.id,
                    CaseParticipant.is_active == True
                )
            )
        )
        participant = result.scalar_one_or_none()

        if not participant:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You don't have access to this case"
            )

        # Verify recipient is in the case
        recipient_result = await db.execute(
            select(CaseParticipant).where(
                and_(
                    CaseParticipant.case_id == message_data.case_id,
                    CaseParticipant.user_id == message_data.recipient_id,
                    CaseParticipant.is_active == True
                )
            )
        )
        recipient_participant = recipient_result.scalar_one_or_none()

        if not recipient_participant:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Recipient is not a participant in this case"
            )

        # Get case ARIA settings
        aria_enabled = case.aria_enabled
        ai_provider = case.aria_provider or settings.ARIA_DEFAULT_PROVIDER
        context_id = message_data.case_id

        # Get children for context
        children_result = await db.execute(
            select(Child).where(
                and_(
                    Child.case_id == message_data.case_id,
                    Child.is_active == True
                )
            )
        )
        children = children_result.scalars().all()

        case_context = {
            "children": [
                {"first_name": child.first_name}
                for child in children
            ]
        }
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either case_id or family_file_id is required"
        )

    # Plan. Web Starter keeps server cost low: the pattern check runs on every
    # message and threats are still blocked, but the AI check runs only for a
    # flagged or long message, and there are no AI rewrites (the parent edits).
    from app.services.aria_heat_window import free_tier_needs_ai
    from app.services.feature_gate import enforce_plan_rate, feature_gate, tier_allows

    plan_tier = await feature_gate.resolve_tier(db, current_user, message_data.family_file_id)
    enforce_plan_rate(str(current_user.id), plan_tier, "messages_per_minute")
    rewrites_allowed = tier_allows(plan_tier, "aria_rewrites")

    # Analyze with ARIA
    aria_analysis = None
    v2_enrichment = None  # V2 extra fields for response
    analysis_degraded = False  # True when V2 pipeline fails and we fall back to V1
    if aria_enabled:
        from app.services.aria import SentimentAnalysis, ToxicityCategory, ToxicityLevel

        aria3_done = False
        if getattr(settings, "ARIA3_ENABLED", False):
            # ── ARIA 3 (Claude): one pipeline for every channel ──
            from app.services.aria3 import Direction as Aria3Direction, review as aria3_review
            from app.services.aria3.adapters import to_sentiment as aria3_to_sentiment
            from app.services.aria3.rules import check as aria3_rules

            aria3_use_ai = rewrites_allowed or free_tier_needs_ai(
                message_data.content,
                aria3_rules(message_data.content, Aria3Direction.PARENT_TO_PARENT).flagged,
            )
            aria3_res = await aria3_review(
                message_data.content, Aria3Direction.PARENT_TO_PARENT, use_ai=aria3_use_ai
            )
            aria_analysis = aria3_to_sentiment(aria3_res, message_data.content)
            if not rewrites_allowed:
                aria_analysis.suggestion = None
            analysis_degraded = aria3_use_ai and not aria3_res.ai_reviewed
            aria3_done = True

        # Check if V2 is enabled and we have a family_file_id (V2 needs sender/recipient context)
        use_v2 = (not aria3_done) and getattr(settings, 'ARIA_V2_ENABLED', False) and message_data.family_file_id

        if use_v2:
            # ── ARIA V2 Sentinel Shield Pipeline ──
            try:
                # Get the other parent's name for context-aware coaching
                send_other_parent_name = None
                if message_data.family_file_id and message_data.recipient_id:
                    _opr = await db.execute(
                        select(User.first_name).where(User.id == message_data.recipient_id)
                    )
                    send_other_parent_name = _opr.scalar_one_or_none()

                v2_result = await aria_service.analyze_message_v2(
                    db=db,
                    message_text=message_data.content,
                    sender_id=str(current_user.id),
                    recipient_id=message_data.recipient_id,
                    family_file_id=message_data.family_file_id,
                    other_parent_name=send_other_parent_name,
                    free_tier=not rewrites_allowed,
                )

                # Map V2 result to SentimentAnalysis for downstream compatibility
                level_map = {
                    "none": ToxicityLevel.NONE, "low": ToxicityLevel.LOW,
                    "medium": ToxicityLevel.MEDIUM, "high": ToxicityLevel.HIGH,
                    "severe": ToxicityLevel.SEVERE,
                }
                toxicity_level = level_map.get(v2_result["toxicity_level"], ToxicityLevel.NONE)

                # Map V1 category strings back to enum
                v1_cats = []
                for cat_str in v2_result.get("categories", []):
                    try:
                        v1_cats.append(ToxicityCategory(cat_str))
                    except ValueError:
                        pass

                aria_analysis = SentimentAnalysis(
                    original_message=message_data.content,
                    toxicity_level=toxicity_level,
                    toxicity_score=v2_result["toxicity_score"],
                    categories=v1_cats,
                    triggers=v2_result.get("triggers", []),
                    explanation=v2_result.get("explanation", ""),
                    suggestion=v2_result.get("suggestion"),
                    is_flagged=v2_result.get("is_flagged", False),
                    block_send=v2_result.get("block_send", False),
                    timestamp=datetime.utcnow(),
                )

                # Store V2 enrichment for the 202 response
                v2_enrichment = {
                    "category_confidence": v2_result.get("category_confidence"),
                    "window_heat_score": v2_result.get("window_heat_score"),
                    "domain_scores": v2_result.get("domain_scores"),
                    "session_patterns": v2_result.get("session_patterns"),
                    "baseline_deviation": v2_result.get("baseline_deviation"),
                    "time_frequency_flags": v2_result.get("time_frequency_flags"),
                    "recipient_coaching": v2_result.get("recipient_coaching"),
                    "reporting_tags": v2_result.get("reporting_tags"),
                    "draft_coaching": v2_result.get("draft_coaching"),
                    "pattern_forecast": v2_result.get("pattern_forecast"),
                    "legal_flags": v2_result.get("legal_flags"),
                }

            except Exception as e:
                logger.error(f"[ARIA V2] Full pipeline failed, falling back to V1: {e}")
                use_v2 = False  # Fall through to V1
                analysis_degraded = True

                # CRITICAL: the V2 pipeline makes SELECTs against `db` before
                # it raises. If any of those fail at the DB layer (asyncpg
                # connection blip, bad data, pool exhaustion) the Postgres
                # transaction is left in the aborted-until-rollback state,
                # and every subsequent statement — including our INSERT INTO
                # messages below — will fail with
                # `InFailedSQLTransactionError: current transaction is
                # aborted, commands ignored until end of transaction block`.
                # The user experience is "ARIA broke, plus your message
                # won't send." Roll back here so the V1 pipeline + INSERT
                # run on a fresh transaction.
                try:
                    await db.rollback()
                except Exception as rollback_exc:  # noqa: BLE001
                    logger.warning(
                        "[ARIA V2] rollback after pipeline failure also failed: %s",
                        rollback_exc,
                    )

                try:
                    from app.utils.sentry_helpers import capture_error
                    capture_error(
                        e,
                        tags={"service": "aria", "operation": "v2_pipeline_fallback"},
                        context={
                            "family_file_id": str(message_data.family_file_id),
                            "sender_id": str(current_user.id),
                        },
                    )
                except Exception:
                    pass

        if not use_v2 and not aria3_done:
            # ── V1 Legacy Pipeline ──
            regex_analysis = aria_service.analyze_message(message_data.content)

            llm_categories = []
            llm_score = 0.0
            llm_explanation = ""
            llm_triggers = []
            llm_suggestion = None

            from app.services.aria_send_guard import provider_uses_llm

            if provider_uses_llm(ai_provider) and (
                rewrites_allowed
                or free_tier_needs_ai(message_data.content, regex_analysis.is_flagged)
            ):
                try:
                    analysis_result = await aria_service.analyze_with_ai(message_data.content, case_context)

                    llm_score = analysis_result.get("toxicity_score", 0.0)
                    llm_categories = aria_service.map_categories(analysis_result.get("categories", []))
                    llm_explanation = analysis_result.get("explanation", "")
                    llm_triggers = analysis_result.get("triggers", [])
                    llm_suggestion = analysis_result["suggestions"][0] if analysis_result.get("suggestions") else None
                except Exception as e:
                    logger.warning(f"LLM analysis failed, using regex only: {e}")

            merged_categories = list(set(regex_analysis.categories + llm_categories))
            merged_score = max(regex_analysis.toxicity_score, llm_score)
            merged_triggers = list(set(regex_analysis.triggers + llm_triggers))

            explanations = []
            if regex_analysis.explanation and regex_analysis.explanation != "No issues detected":
                explanations.append(regex_analysis.explanation)
            if llm_explanation and llm_explanation != regex_analysis.explanation:
                explanations.append(llm_explanation)

            if len(merged_categories) > 1:
                cat_names = [cat.value.replace("_", " ").title() for cat in merged_categories]
                merged_explanation = f"Multiple issues detected: {', '.join(cat_names)}. " + " ".join(explanations)
            elif explanations:
                merged_explanation = " ".join(explanations)
            else:
                merged_explanation = regex_analysis.explanation or ""

            merged_suggestion = (llm_suggestion or regex_analysis.suggestion) if rewrites_allowed else None

            if merged_score < 0.2:
                toxicity_level = ToxicityLevel.NONE
            elif merged_score < 0.4:
                toxicity_level = ToxicityLevel.LOW
            elif merged_score < 0.6:
                toxicity_level = ToxicityLevel.MEDIUM
            elif merged_score < 0.8:
                toxicity_level = ToxicityLevel.HIGH
            else:
                toxicity_level = ToxicityLevel.SEVERE

            block_send = (
                ToxicityCategory.THREATENING in merged_categories or
                ToxicityCategory.HATE_SPEECH in merged_categories or
                ToxicityCategory.SEXUAL_HARASSMENT in merged_categories
            )

            aria_analysis = SentimentAnalysis(
                original_message=message_data.content,
                toxicity_level=toxicity_level,
                toxicity_score=merged_score,
                categories=merged_categories,
                triggers=merged_triggers,
                explanation=merged_explanation,
                suggestion=merged_suggestion,
                is_flagged=merged_score > 0.3 or regex_analysis.is_flagged,
                block_send=block_send or getattr(regex_analysis, 'block_send', False),
                timestamp=datetime.utcnow()
            )
    else:
        # ARIA disabled - create clean result
        from app.services.aria import SentimentAnalysis, ToxicityLevel
        aria_analysis = SentimentAnalysis(
            original_message=message_data.content,
            toxicity_level=ToxicityLevel.NONE,
            toxicity_score=0.0,
            categories=[],
            triggers=[],
            explanation="ARIA disabled",
            suggestion=None,
            is_flagged=False,
            timestamp=datetime.utcnow()
        )

    # ==========================================================================
    # ARIA v2: Intercept flagged messages BEFORE saving — return rewrite modal
    # ==========================================================================
    aria_accepted_rewrite = getattr(message_data, 'aria_accepted_rewrite', False)
    # The client flag alone is not trusted for strict mode: the content must be
    # the exact rewrite ARIA issued to this sender (signed token from the 202).
    from app.services.aria_send_guard import (
        make_intervention_token,
        outcome_action,
        read_intervention_token,
        recheck_content,
        severity_for_score,
        token_for_issued_rewrite,
        verify_rewrite_token,
    )
    rewrite_verified = verify_rewrite_token(
        getattr(message_data, 'aria_rewrite_token', None),
        str(current_user.id),
        message_data.family_file_id,
        message_data.content,
    )
    # The earlier intercept this send answers (signed in the 202), if any.
    prior_intervention = read_intervention_token(
        getattr(message_data, 'aria_intervention_token', None),
        str(current_user.id),
        message_data.family_file_id,
    )

    # Block-level categories (threat, sexual, hate) that ARIA did not hard-block
    # -- e.g. the AI judged a pattern block a false alarm -- is held for
    # rewording: it can't be sent as written (docs/ARIA3.md, "never delivered
    # as written"). The parent can use ARIA's rewrite or reword it.
    held_for_rewording = bool(
        aria_enabled
        and aria_analysis
        and aria_analysis.is_flagged
        and not aria_analysis.block_send
        and any(
            getattr(c, "value", c) in ("threatening", "hate_speech", "sexual_harassment")
            for c in (aria_analysis.categories or [])
        )
    )

    if (
        aria_enabled
        and aria_analysis
        and aria_analysis.is_flagged
        and not aria_analysis.block_send
        and not aria_accepted_rewrite
    ):
        # Generate context-aware rewrite via Claude (Plus and Complete only;
        # on Web Starter the parent sees the flag and edits the message).
        flag_reason = aria_analysis.explanation or "toxic content"
        rewrite = None
        if rewrites_allowed:
            rewrite = await aria_service.generate_contextual_rewrite(
                flagged_message=message_data.content,
                thread_history=thread_history,
                flag_reason=flag_reason,
                aria_mode=aria_mode
            )

        # LOG EVENT (Intercepted - before 202)
        # This ensures we track messages that were intercepted and potentially modified/cancelled
        await aria_service.log_event(
            db=db,
            user_id=str(current_user.id),
            family_file_id=message_data.family_file_id,
            message_id=str(uuid.uuid4()),
            content_type="text_intercept",
            analysis=aria_analysis,
            context_data={
                "thread_history_count": len(thread_history),
                "aria_mode": aria_mode
            }
        )

        # Return 202 with the rewrite so the frontend shows the modal
        from fastapi.responses import JSONResponse

        # Map severity for frontend display
        severity_str = "safe"
        if aria_analysis.toxicity_score >= 0.8:
            severity_str = "severe"
        elif aria_analysis.toxicity_score >= 0.6:
            severity_str = "moderate"
        elif aria_analysis.toxicity_score >= 0.3:
            severity_str = "mild"

        response_content = {
            "aria_flagged": True,
            "aria_mode": aria_mode,
            "original_message": message_data.content,
            "suggested_rewrite": rewrite,
            "explanation": aria_analysis.explanation,
            "categories": [cat.value for cat in aria_analysis.categories],
            "toxicity_score": aria_analysis.toxicity_score,
            "severity": severity_str,
            "analysis_degraded": analysis_degraded,
            "confidence_score": aria_analysis.toxicity_score,
            "rewrite_token": (
                token_for_issued_rewrite(
                    str(current_user.id), message_data.family_file_id, rewrite
                )
                if rewrite
                else None
            ),
            "rewrite_available": bool(rewrite),
            # False when the original can't be sent as written (strict mode,
            # or block-level content held for rewording).
            "can_send_anyway": not held_for_rewording and aria_mode != "strict",
            # Sent back with the resend + intervention_action so the outcome
            # (accepted / modified / rejected / sent_anyway) is recorded.
            "intervention_token": make_intervention_token(
                str(current_user.id),
                message_data.family_file_id,
                message_data.content,
                aria_analysis.toxicity_score,
                [cat.value for cat in aria_analysis.categories],
                aria_analysis.explanation,
                rewrite,
            ),
        }
        if not rewrites_allowed:
            from app.services.feature_gate import PLAN_UPGRADE_REQUIRED, required_tier

            response_content["upgrade"] = {
                "code": PLAN_UPGRADE_REQUIRED,
                "feature": "aria_rewrites",
                "required_plan": required_tier("aria_rewrites"),
            }

        # Include V2 enrichment if available
        if v2_enrichment:
            response_content.update({
                "v2_category_confidence": v2_enrichment.get("category_confidence"),
                "v2_window_heat": v2_enrichment.get("window_heat_score"),
                "v2_domain_scores": v2_enrichment.get("domain_scores"),
                "v2_session_patterns": v2_enrichment.get("session_patterns"),
                "v2_time_signals": v2_enrichment.get("time_frequency_flags"),
                "v2_recipient_coaching": v2_enrichment.get("recipient_coaching"),
                "v2_reporting_tags": v2_enrichment.get("reporting_tags"),
                "v2_legal_flags": v2_enrichment.get("legal_flags"),
            })

        return JSONResponse(status_code=202, content=response_content)

    # In strict mode a flagged message may only be sent if it is ARIA's own
    # rewrite (verified by token) — the client's aria_accepted_rewrite flag is
    # not enough, otherwise "send original anyway" bypasses strict mode.
    if (
        aria_mode == "strict"
        and aria_analysis
        and aria_analysis.is_flagged
        and not aria_analysis.block_send
        and not rewrite_verified
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ARIA Strict Mode: You must use the suggested rewrite before sending."
        )

    # Determine final content and original content based on intervention
    final_content = message_data.content
    original_content = None
    user_action = "pending"
    
    if aria_analysis and aria_analysis.is_flagged and message_data.intervention_action:
        action = message_data.intervention_action
        user_action = action.action
        
        # If flagged, track original content (kept for the sender and the record)
        original_content = message_data.content

        if action.action == "accepted" and aria_analysis.suggestion:
            final_content = aria_analysis.suggestion
        elif action.action == "modified" and action.final_message:
            final_content = action.final_message
        elif action.action == "rejected" and action.final_message:
             final_content = action.final_message
        # "sent_anyway" keeps original content
        if final_content == original_content:
            original_content = None

    if held_for_rewording and not rewrite_verified and final_content == message_data.content:
        # Reached only by skipping the 202 (aria_accepted_rewrite) or answering
        # it with "send anyway": the text is still the held original.
        await aria_service.log_event(
            db=db,
            user_id=str(current_user.id),
            family_file_id=message_data.family_file_id,
            message_id=str(uuid.uuid4()),
            content_type="text_held",
            analysis=aria_analysis,
            context_data={"aria_mode": aria_mode, "reason": "held_for_rewording"},
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "aria_held_for_rewording",
                "message": (
                    "ARIA can't send this message as written. Use ARIA's suggestion "
                    "or reword it, then send again."
                ),
            },
        )

    # Text supplied by the client in place of the analysed content has not been
    # moderated yet. Re-check it so a threat can't ride in on final_message.
    if aria_enabled and final_content != message_data.content:
        recheck = await recheck_content(final_content, ai_provider, case_context)
        if recheck.block_send:
            aria_analysis.block_send = True
            aria_analysis.original_message = final_content
            if recheck.categories:
                aria_analysis.categories = list(
                    set(list(aria_analysis.categories) + recheck.categories)
                )
            aria_analysis.toxicity_score = max(
                aria_analysis.toxicity_score, recheck.toxicity_score
            )
        elif recheck.is_flagged and aria_mode == "strict":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="ARIA Strict Mode: You must use the suggested rewrite before sending."
            )

    # Calculate content hash of the FINAL content
    content_hash = hashlib.sha256(final_content.encode()).hexdigest()

    # Create message
    new_message = Message(
        id=str(uuid.uuid4()),
        case_id=message_data.case_id,  # May be None for family file messages
        family_file_id=message_data.family_file_id,  # May be None for court case messages
        thread_id=message_data.thread_id,
        agreement_id=message_data.agreement_id,  # Link to SharedCare Agreement
        sender_id=current_user.id,
        recipient_id=message_data.recipient_id,

        content=final_content,
        content_hash=content_hash,
        message_type=message_data.message_type,
        sent_at=datetime.utcnow(),
        was_flagged=aria_analysis.is_flagged,
        # Communication tone: 1 - toxicity, so higher = more positive.
        sentiment_score=round(1.0 - float(aria_analysis.toxicity_score or 0.0), 4),
        original_content=original_content
    )

    # BLOCKING LOGIC: If blocked (Severe Threats / Hate Speech / Sexual Harassment)
    # Strict blocking: Reject the request entirely
    if aria_analysis.block_send:
        # Check if it was an admin override? No, for now strict block for everyone on these patterns.
        # LOG EVENT (Synchronous)
        await aria_service.log_event(
            db=db,
            user_id=str(current_user.id),
            family_file_id=message_data.family_file_id,
            message_id=str(new_message.id),
            content_type="text",
            analysis=aria_analysis,
            context_data={"preceding_messages": case_context}
        )

        # Notify assigned attorneys about the blocked message
        if message_data.family_file_id:
            try:
                from app.services.aria_attorney_notify import notify_attorneys_on_block
                await notify_attorneys_on_block(
                    db=db,
                    family_file_id=message_data.family_file_id,
                    sender_id=str(current_user.id),
                    blocked_content=aria_analysis.original_message,
                    categories=[c.value for c in aria_analysis.categories],
                    toxicity_score=aria_analysis.toxicity_score,
                )
            except Exception:
                pass  # Attorney notification is best-effort, don't block the flow

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message blocked by ARIA Safety Shield: Content contains prohibited threats, hate speech, or sexual harassment."
        )

    # Legacy soft-block logic (kept for reference, but unreachable if we raise above)
    # if aria_analysis.block_send:
    #     new_message.is_hidden_by_recipient = True
    #     context_id = None

    # The parent's answer to an earlier intercept (from the signed 202 token).
    reported_action = None
    if prior_intervention and message_data.intervention_action:
        reported_action = outcome_action(
            message_data.intervention_action.action, rewrite_verified
        )

    if aria_analysis.is_flagged:
        severity, intervention_level = severity_for_score(aria_analysis.toxicity_score)

        original_hash = hashlib.sha256(message_data.content.encode()).hexdigest()
        if reported_action:
            # Record against what ARIA originally intercepted.
            original_hash = prior_intervention["oh"]
            user_action = reported_action

        message_flag = MessageFlag(
            id=str(uuid.uuid4()),
            message_id=new_message.id,
            severity=severity,
            toxicity_score=aria_analysis.toxicity_score,
            categories=[cat.value for cat in aria_analysis.categories],
            suggested_content=aria_analysis.suggestion,
            user_action=user_action,
            original_content_hash=original_hash,
            final_content_hash=content_hash,
            intervention_level=intervention_level,
            intervention_message=aria_analysis.explanation or "Content flagged by ARIA",
            created_at=datetime.utcnow()
        )
        db.add(message_flag)
    elif reported_action:
        # The resent text is clean (typically ARIA's own rewrite), so nothing
        # above flags it. Record the outcome on the original intervention.
        severity, intervention_level = severity_for_score(prior_intervention["s"])
        suggested = prior_intervention.get("r")
        db.add(MessageFlag(
            id=str(uuid.uuid4()),
            message_id=new_message.id,
            severity=severity,
            toxicity_score=prior_intervention["s"],
            categories=prior_intervention.get("c") or [],
            suggested_content=suggested,
            suggested_content_hash=(
                hashlib.sha256(suggested.encode()).hexdigest() if suggested else None
            ),
            user_action=reported_action,
            user_action_at=datetime.utcnow(),
            original_content_hash=prior_intervention["oh"],
            final_content_hash=content_hash,
            intervention_level=intervention_level,
            intervention_message=prior_intervention.get("x") or "Content flagged by ARIA",
            notes=(message_data.intervention_action.notes or None),
            created_at=datetime.utcnow(),
        ))

    db.add(new_message)
    await db.commit()
    await db.refresh(new_message)

    # Log activity for the activity feed (only for family file messages)
    if message_data.family_file_id:
        try:
            sender_name = f"{current_user.first_name} {current_user.last_name or ''}".strip()
            await log_message_activity(
                db=db,
                family_file_id=message_data.family_file_id,
                sender_id=str(current_user.id),
                sender_name=sender_name or "Co-parent",
                message_id=new_message.id,
            )
        except Exception as e:
            # Don't fail message send if activity logging fails
            logger.warning("Activity logging failed: %s", e)

    # Broadcast via WebSocket to recipient
    if context_id:
        try:
            await manager.broadcast_to_case(
                message={
                    "type": "new_message",
                    "message_id": str(new_message.id),
                    "sender_id": str(current_user.id),
                    "sender_name": f"{current_user.first_name} {current_user.last_name or ''}".strip(),
                    "content": new_message.content,
                    "sent_at": new_message.sent_at.isoformat(),
                    "was_flagged": new_message.was_flagged
                },
                case_id=context_id,
                exclude_user=None  # Send to all including sender so all tabs update
            )
        except Exception as e:
            logger.warning("WebSocket broadcast failed: %s", e)

    # ARIA v2: reply suggestions (an LLM call per message). Off unless the
    # UI that shows them is enabled — nothing currently displays them.
    if (
        getattr(settings, "ARIA_REPLY_SUGGESTIONS_ENABLED", False)
        and rewrites_allowed
        and aria_enabled and aria_mode != "off" and message_data.family_file_id
    ):
        background_tasks.add_task(
            _store_reply_suggestions,
            message_id=str(new_message.id),
            family_file_id=message_data.family_file_id,
            recipient_id=new_message.recipient_id,
            message_content=new_message.content,
            thread_history=thread_history,
            aria_mode=aria_mode
        )

    # Send push notification to recipient if they have subscriptions
    if new_message.recipient_id and new_message.recipient_id != current_user.id:
        try:
            sender_name = f"{current_user.first_name} {current_user.last_name or ''}".strip()
            # No message text in the push: it shows on lock screens and
            # shared devices. The app shows the message after sign-in.
            await push_service.send_notification(
                db=db,
                user_id=new_message.recipient_id,
                title=f"New message from {sender_name}",
                body="Open CommonGround to read it.",
                url=f"/messages?family_file_id={new_message.family_file_id}" if new_message.family_file_id else "/messages",
                tag=f"message-{context_id}" if context_id else "message",
                data={"message_id": str(new_message.id), "sender_id": str(current_user.id)}
            )
        except Exception as e:
            logger.warning("Push notification failed: %s", e)

    # In-app notification + email (the recipient's email preference applies).
    # One unread notification per family file: a burst of messages doesn't
    # send a burst of emails. Reading the thread clears it (mark-read).
    if new_message.family_file_id and new_message.recipient_id != current_user.id:
        try:
            await _notify_coparent_message(db, new_message, current_user)
        except Exception as e:  # never fail the send over a notification
            logger.warning("Message notification failed: %s", e)

    # Parent<->parent with the AI layer down: patterns decided alone. Keep a
    # record that this message wasn't reviewed by the AI (docs/ARIA3.md).
    if analysis_degraded and not aria_analysis.is_flagged:
        await aria_service.log_event(
            db=db,
            user_id=str(current_user.id),
            family_file_id=message_data.family_file_id,
            message_id=str(new_message.id),
            content_type="text_unreviewed",
            analysis=aria_analysis,
            context_data={"ai_reviewed": False},
        )

    return MessageResponse(
        id=new_message.id,
        case_id=new_message.case_id,
        family_file_id=new_message.family_file_id,
        thread_id=new_message.thread_id,
        agreement_id=new_message.agreement_id,
        sender_id=new_message.sender_id,
        recipient_id=new_message.recipient_id,
        content=new_message.content,
        message_type=new_message.message_type,
        sent_at=new_message.sent_at,
        delivered_at=new_message.delivered_at,
        read_at=new_message.read_at,
        acknowledged_at=new_message.acknowledged_at,
        was_flagged=new_message.was_flagged,
        original_content=None,
        attachments=[]
    )


@router.get("/{message_id}/suggestions")
async def get_reply_suggestions(
    message_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    ARIA v2: Fetch reply suggestions generated for an incoming message.

    Only the recipient of the original message can fetch suggestions.
    Returns the list of suggested reply strings.
    """
    # Verify the message exists and user is the recipient
    msg_result = await db.execute(
        select(Message).where(Message.id == message_id)
    )
    message = msg_result.scalar_one_or_none()

    if not message:
        raise HTTPException(status_code=404, detail="Message not found")

    if message.recipient_id != str(current_user.id):
        raise HTTPException(status_code=403, detail="Only the recipient can view reply suggestions")

    # Fetch from aria_reply_suggestions
    result = await db.execute(
        text("""
            SELECT suggestions, was_used, created_at
            FROM aria_reply_suggestions
            WHERE message_id = :msg_id
            ORDER BY created_at DESC
            LIMIT 1
        """),
        {"msg_id": message_id}
    )
    row = result.fetchone()

    if not row:
        return {"message_id": message_id, "suggestions": []}

    suggestions = row[0] if isinstance(row[0], list) else json.loads(row[0])
    return {
        "message_id": message_id,
        "suggestions": suggestions,
        "was_used": row[1],
        "created_at": row[2].isoformat() if row[2] else None
    }


@router.patch("/{message_id}/suggestions/mark-used")
async def mark_suggestion_used(
    message_id: str,
    suggestion_index: int = Query(0, ge=0, le=1),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """ARIA v2: Mark a reply suggestion as used (analytics)."""
    await db.execute(
        text("""
            UPDATE aria_reply_suggestions
            SET was_used = true, used_suggestion_index = :idx
            WHERE message_id = :msg_id AND recipient_id = :recip
        """),
        {"msg_id": message_id, "recip": str(current_user.id), "idx": suggestion_index}
    )
    await db.commit()
    return {"status": "ok"}


@router.patch("/family-file/{family_file_id}/aria-mode")
async def update_aria_mode(
    family_file_id: str,
    aria_mode: str = Query(..., regex="^(off|standard|strict)$"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    ARIA v2: Update the ARIA mode for a family file.
    Values: off | standard | strict
    Both parents can change the mode.
    """
    result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == family_file_id)
    )
    family_file = result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(status_code=404, detail="Family file not found")

    if str(current_user.id) not in [family_file.parent_a_id, family_file.parent_b_id]:
        raise HTTPException(status_code=403, detail="You don't have access to this family file")

    family_file.aria_mode = aria_mode
    await db.commit()

    return {"family_file_id": family_file_id, "aria_mode": aria_mode, "status": "updated"}



async def handle_intervention_response(
    message_id: str,
    action: InterventionAction,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Handle user's response to ARIA intervention.
    
    User can:
    - Accept the suggestion (use ARIA's rewrite)
    - Modify the suggestion
    - Reject and rewrite themselves
    - Send anyway (if not red level)
    
    Args:
        message_id: Message ID that was flagged
        action: User's intervention action
        
    Returns:
        Updated message
    """
    # Get message
    result = await db.execute(
        select(Message).where(Message.id == message_id)
    )
    message = result.scalar_one_or_none()
    
    if not message:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found"
        )
    
    # Verify user is sender
    if message.sender_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only modify your own messages"
        )
    
    # Get the message flag
    flag_result = await db.execute(
        select(MessageFlag).where(MessageFlag.message_id == message_id)
    )
    flag = flag_result.scalar_one_or_none()
    
    if not flag:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No intervention found for this message"
        )
    
    # Update flag with user action
    flag.user_action = action.action
    flag.notes = action.notes
    
    # Update message content based on action
    if action.action == "accepted":
        # Use ARIA's suggestion
        message.original_content = message.content
        message.content = flag.suggested_content
    elif action.action == "modified":
        # Use user's modified version
        message.original_content = message.content
        message.content = action.final_message
    elif action.action == "rejected":
        # User rewrote themselves
        message.original_content = message.content
        message.content = action.final_message
    # "sent_anyway" keeps original content
    
    # SAFETY CHECK: If trying to send a SEVERE blocked message, forbid it
    if action.action == "sent_anyway" and flag.severity == "severe":
         raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot send messages with severe safety threats."
        )

    # If action was "sent_anyway" or "modified" on a previously blocked message,
    # we might need to unhide it IF it's now safe.
    # But if it was "severe" and we are here, we rejected sent_anyway above.
    # If modified, it might be safe now.
    
    if message.is_hidden_by_recipient and action.action in ["modified", "accepted"]:
        # If they modified it or accepted suggestion, it's presumably safe now
        # (The new content is either the suggestion or the user's manual edit)
        # However, for manual edits (modified), we might want to re-analyze? 
        # For now, we assume user modification implies they fixed it or we rely on frontend re-check.
        # But to be safe, we unhide it.
        message.is_hidden_by_recipient = False
        
        # We should also trigger the websocket broadcast now since it wasn't sent before
        # NOTE: This complicates things as we need the context_id again.
        # For this implementation, we will update the DB status. Real-time delivery might need a separate trigger
        # or we assume polling.
        pass

    await db.commit()
    await db.refresh(message)
    
    return MessageResponse(
        id=message.id,
        case_id=message.case_id,
        family_file_id=getattr(message, 'family_file_id', None),
        thread_id=message.thread_id,
        agreement_id=message.agreement_id,
        sender_id=message.sender_id,
        recipient_id=message.recipient_id,
        content=message.content,
        message_type=message.message_type,
        sent_at=message.sent_at,
        delivered_at=message.delivered_at,
        read_at=message.read_at,
        acknowledged_at=message.acknowledged_at,
        was_flagged=message.was_flagged,
        original_content=message.original_content
    )


@router.get("/case/{case_id}", response_model=List[MessageResponse])
async def list_messages(
    case_id: str,
    limit: int = Query(default=50, le=100),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get messages for a case.

    Args:
        case_id: Case ID
        limit: Number of messages to return
        offset: Offset for pagination

    Returns:
        List of messages (most recent first) with attachments
    """
    # Verify access
    result = await db.execute(
        select(CaseParticipant).where(
            and_(
                CaseParticipant.case_id == case_id,
                CaseParticipant.user_id == current_user.id,
                CaseParticipant.is_active == True
            )
        )
    )
    participant = result.scalar_one_or_none()

    if not participant:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have access to this case"
        )

    # Get messages with attachments
    messages_result = await db.execute(
        select(Message)
        .options(selectinload(Message.attachments))
        .where(Message.case_id == case_id)
        .order_by(desc(Message.sent_at))
        .limit(limit)
        .offset(offset)
    )
    messages = messages_result.scalars().all()

    return [
        MessageResponse(
            id=msg.id,
            case_id=msg.case_id,
            family_file_id=getattr(msg, 'family_file_id', None),
            thread_id=msg.thread_id,
            agreement_id=msg.agreement_id,
            sender_id=msg.sender_id,
            recipient_id=msg.recipient_id,
            content=msg.content,
            message_type=msg.message_type,
            sent_at=msg.sent_at,
            delivered_at=msg.delivered_at,
            read_at=msg.read_at,
            acknowledged_at=msg.acknowledged_at,
            was_flagged=msg.was_flagged,
            # The pre-ARIA wording is the sender's; the recipient sees what was sent.
            original_content=msg.original_content if msg.sender_id == current_user.id else None,
            attachments=[
                MessageAttachmentResponse(
                    id=att.id,
                    message_id=att.message_id,
                    family_file_id=att.family_file_id,
                    file_name=att.file_name,
                    file_type=att.file_type,
                    file_size=att.file_size,
                    file_category=att.file_category,
                    storage_path=att.storage_path,
                    storage_url=att.storage_url,
                    sha256_hash=att.sha256_hash,
                    virus_scanned=att.virus_scanned,
                    uploaded_by=att.uploaded_by,
                    uploaded_at=att.uploaded_at,
                )
                for att in (msg.attachments or [])
            ]
        )
        for msg in messages
    ]


@router.get("/family-file/{family_file_id}", response_model=List[MessageResponse])
async def list_messages_by_family_file(
    family_file_id: str,
    limit: int = Query(default=100, le=500),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get messages for a family file.

    Args:
        family_file_id: Family File ID
        limit: Number of messages to return
        offset: Offset for pagination

    Returns:
        List of messages (oldest first) with attachments
    """
    # Verify user has access to family file
    result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == family_file_id)
    )
    family_file = result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    if current_user.id not in [family_file.parent_a_id, family_file.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have access to this family file"
        )

    # Get messages with attachments, ordered newest first (to get the latest)
    messages_result = await db.execute(
        select(Message)
        .options(selectinload(Message.attachments))
        .where(
            and_(
                Message.family_file_id == family_file_id,
                Message.is_hidden_by_recipient == False
            )
        )
        .order_by(desc(Message.sent_at))  # Newest first to get the tail
        .limit(limit)
        .offset(offset)
    )
    # Reverse to restore chronological order (Oldest -> Newest) for the UI
    messages = list(reversed(messages_result.scalars().all()))

    # Delivery receipts: the recipient's app has now received these messages.
    now_delivered = datetime.utcnow()
    newly_delivered = False
    for msg in messages:
        if msg.recipient_id == current_user.id and msg.delivered_at is None:
            msg.delivered_at = now_delivered
            newly_delivered = True
    if newly_delivered:
        await db.commit()

    return [
        MessageResponse(
            id=msg.id,
            case_id=msg.case_id,
            family_file_id=msg.family_file_id,
            thread_id=msg.thread_id,
            agreement_id=msg.agreement_id,
            sender_id=msg.sender_id,
            recipient_id=msg.recipient_id,
            content=msg.content,
            message_type=msg.message_type,
            sent_at=msg.sent_at,
            delivered_at=msg.delivered_at,
            read_at=msg.read_at,
            acknowledged_at=msg.acknowledged_at,
            was_flagged=msg.was_flagged,
            # The pre-ARIA wording is the sender's; the recipient sees what was sent.
            original_content=msg.original_content if msg.sender_id == current_user.id else None,
            attachments=[
                MessageAttachmentResponse(
                    id=att.id,
                    message_id=att.message_id,
                    family_file_id=att.family_file_id,
                    file_name=att.file_name,
                    file_type=att.file_type,
                    file_size=att.file_size,
                    file_category=att.file_category,
                    storage_path=att.storage_path,
                    storage_url=att.storage_url,
                    sha256_hash=att.sha256_hash,
                    virus_scanned=att.virus_scanned,
                    uploaded_by=att.uploaded_by,
                    uploaded_at=att.uploaded_at,
                )
                for att in (msg.attachments or [])
            ]
        )
        for msg in messages
    ]


@router.get("/agreement/{agreement_id}", response_model=List[MessageResponse])
async def list_messages_by_agreement(
    agreement_id: str,
    limit: int = Query(default=50, le=100),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get messages for a specific SharedCare Agreement.

    This is the primary way to get messages in the new agreement-centric architecture.

    Args:
        agreement_id: Agreement ID
        limit: Number of messages to return
        offset: Offset for pagination

    Returns:
        List of messages (most recent first) with attachments
    """
    from app.models.agreement import Agreement
    from app.services.agreement import AgreementService

    # Verify user has access to the agreement
    agreement_service = AgreementService(db)
    agreement = await agreement_service.get_agreement(agreement_id, current_user)

    # Get messages for this agreement with attachments eagerly loaded
    messages_result = await db.execute(
        select(Message)
        .options(selectinload(Message.attachments))
        .where(Message.agreement_id == agreement_id)
        .order_by(desc(Message.sent_at))
        .limit(limit)
        .offset(offset)
    )
    messages = messages_result.scalars().all()

    return [
        MessageResponse(
            id=msg.id,
            case_id=msg.case_id,
            family_file_id=getattr(msg, 'family_file_id', None),
            thread_id=msg.thread_id,
            agreement_id=msg.agreement_id,
            sender_id=msg.sender_id,
            recipient_id=msg.recipient_id,
            content=msg.content,
            message_type=msg.message_type,
            sent_at=msg.sent_at,
            delivered_at=msg.delivered_at,
            read_at=msg.read_at,
            acknowledged_at=msg.acknowledged_at,
            was_flagged=msg.was_flagged,
            # The pre-ARIA wording is the sender's; the recipient sees what was sent.
            original_content=msg.original_content if msg.sender_id == current_user.id else None,
            attachments=[
                MessageAttachmentResponse(
                    id=att.id,
                    message_id=att.message_id,
                    family_file_id=att.family_file_id,
                    file_name=att.file_name,
                    file_type=att.file_type,
                    file_size=att.file_size,
                    file_category=att.file_category,
                    storage_path=att.storage_path,
                    storage_url=att.storage_url,
                    sha256_hash=att.sha256_hash,
                    virus_scanned=att.virus_scanned,
                    uploaded_by=att.uploaded_by,
                    uploaded_at=att.uploaded_at,
                )
                for att in (msg.attachments or [])
            ]
        )
        for msg in messages
    ]


@router.post("/family-file/{family_file_id}/mark-read")
async def mark_messages_as_read(
    family_file_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Mark all unread messages as read for the current user in a family file.

    This should be called when the user views the messages page.

    Args:
        family_file_id: Family file ID

    Returns:
        Count of messages marked as read
    """
    # Verify user has access to family file
    result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == family_file_id)
    )
    family_file = result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    if current_user.id not in [family_file.parent_a_id, family_file.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have access to this family file"
        )

    # Mark all unread messages where user is recipient as read
    from sqlalchemy import update

    result = await db.execute(
        update(Message)
        .where(
            and_(
                Message.family_file_id == family_file_id,
                Message.recipient_id == str(current_user.id),
                Message.read_at.is_(None)
            )
        )
        .values(read_at=datetime.utcnow())
    )
    from app.models.notification import Notification
    await db.execute(
        update(Notification)
        .where(
            Notification.user_id == str(current_user.id),
            Notification.family_file_id == family_file_id,
            Notification.notification_type == COPARENT_MESSAGE_NOTIFICATION,
            Notification.is_read.is_(False),
        )
        .values(is_read=True, read_at=datetime.utcnow())
    )

    await db.commit()

    return {"marked_read": result.rowcount}


@router.post("/{message_id}/acknowledge", response_model=MessageResponse)
async def acknowledge_message(
    message_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Acknowledge a message without sending a response.

    This allows recipients to indicate they've seen and acknowledged
    a message without needing to write a reply.

    Args:
        message_id: Message ID to acknowledge

    Returns:
        Updated message with acknowledged_at timestamp

    Raises:
        404: Message not found
        403: Not authorized (only recipient can acknowledge)
        400: Already acknowledged
    """
    # Get message
    result = await db.execute(
        select(Message).where(Message.id == message_id)
    )
    message = result.scalar_one_or_none()

    if not message:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found"
        )

    # Verify user is the recipient
    if message.recipient_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the recipient can acknowledge a message"
        )

    # Check if already acknowledged
    if message.acknowledged_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message already acknowledged"
        )

    # Set acknowledged timestamp
    message.acknowledged_at = datetime.utcnow()

    # Also mark as read if not already
    if not message.read_at:
        message.read_at = datetime.utcnow()

    await db.commit()
    await db.refresh(message)

    # Broadcast acknowledgment via WebSocket
    context_id = message.family_file_id or message.case_id
    if context_id:
        try:
            await manager.broadcast_to_case(
                message={
                    "type": "message_acknowledged",
                    "message_id": str(message.id),
                    "acknowledged_by": str(current_user.id),
                    "acknowledged_at": message.acknowledged_at.isoformat()
                },
                case_id=context_id,
                exclude_user=None
            )
        except Exception as e:
            logger.warning(f"WebSocket broadcast failed: {e}")

    return MessageResponse(
        id=message.id,
        case_id=message.case_id,
        family_file_id=message.family_file_id,
        thread_id=message.thread_id,
        agreement_id=message.agreement_id,
        sender_id=message.sender_id,
        recipient_id=message.recipient_id,
        content=message.content,
        message_type=message.message_type,
        sent_at=message.sent_at,
        delivered_at=message.delivered_at,
        read_at=message.read_at,
        acknowledged_at=message.acknowledged_at,
        was_flagged=message.was_flagged,
        original_content=message.original_content
    )


@router.get("/analytics/{case_id}/user", response_model=AnalyticsResponse)
async def get_user_analytics(
    case_id: str,
    period_days: int = Query(default=30, ge=1, le=365),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get good faith communication metrics for current user.
    
    Args:
        case_id: Case ID
        period_days: Analysis period (default: 30 days)
        
    Returns:
        Communication quality metrics
    """
    # Verify access
    result = await db.execute(
        select(CaseParticipant).where(
            and_(
                CaseParticipant.case_id == case_id,
                CaseParticipant.user_id == current_user.id,
                CaseParticipant.is_active == True
            )
        )
    )
    participant = result.scalar_one_or_none()
    
    if not participant:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have access to this case"
        )
    
    # Calculate metrics
    metrics = await aria_service.calculate_good_faith_metrics(
        db=db,
        user_id=current_user.id,
        case_id=case_id,
        period_days=period_days
    )
    
    return AnalyticsResponse(**metrics)


@router.get("/analytics/{case_id}/conversation")
async def get_conversation_health(
    case_id: str,
    period_days: int = Query(default=30, ge=1, le=365),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get overall conversation health for the case.
    
    Both parents can see this to understand communication quality.
    
    Args:
        case_id: Case ID
        period_days: Analysis period
        
    Returns:
        Overall conversation health metrics
    """
    # Verify access
    result = await db.execute(
        select(CaseParticipant).where(
            and_(
                CaseParticipant.case_id == case_id,
                CaseParticipant.user_id == current_user.id,
                CaseParticipant.is_active == True
            )
        )
    )
    participant = result.scalar_one_or_none()
    
    if not participant:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have access to this case"
        )
    
    # Get conversation health
    health = await aria_service.get_conversation_health(
        db=db,
        case_id=case_id,
        period_days=period_days
    )

    return health


# ========================================
# Message Attachment Endpoints
# ========================================


# Only images are checked by ARIA. Video, audio and documents are NOT
# reviewed, so (1) the file types are kept to a short list of formats that
# cannot carry macros or run code, (2) the bytes must match the declared type,
# and (3) every attachment in an API response says whether it was reviewed
# (`review_status` on MessageAttachmentResponse) so the screen can label it.

_ZIP = b"PK\x03\x04"
# MIME type -> does the start of the file look like that type?
UNREVIEWED_ATTACHMENT_TYPES = {
    "application/pdf": lambda b: b.startswith(b"%PDF-"),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        lambda b: b.startswith(_ZIP),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
        lambda b: b.startswith(_ZIP),
    "text/plain": lambda b: _looks_like_text(b),
    "text/csv": lambda b: _looks_like_text(b),
    "audio/mpeg": lambda b: _looks_like_mp3(b),
    "audio/mp3": lambda b: _looks_like_mp3(b),
    "audio/wav": lambda b: b[:4] == b"RIFF" and b[8:12] == b"WAVE",
    "audio/ogg": lambda b: b.startswith(b"OggS"),
    "audio/m4a": lambda b: b[4:8] == b"ftyp",
    "video/mp4": lambda b: b[4:8] == b"ftyp",
    "video/quicktime": lambda b: b[4:8] in (b"ftyp", b"moov", b"mdat", b"wide", b"free"),
    "video/webm": lambda b: b.startswith(b"\x1a\x45\xdf\xa3"),
}


def _looks_like_text(data: bytes) -> bool:
    sample = data[:65536]
    if b"\x00" in sample:
        return False
    try:
        sample.decode("utf-8")
    except UnicodeDecodeError as exc:
        # A multi-byte character cut off at the end of the sample is fine.
        return exc.start >= len(sample) - 4
    return True


def _looks_like_mp3(data: bytes) -> bool:
    return data.startswith(b"ID3") or (
        len(data) > 1 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0
    )


def unreviewed_attachment_error(content_type: str, data: bytes) -> Optional[str]:
    """Why a video/audio/document upload is refused, or None when it may go.

    These files are not reviewed, so anything outside the short list, or whose
    bytes do not match the type it claims, is refused (fail closed).
    """
    check = UNREVIEWED_ATTACHMENT_TYPES.get((content_type or "").lower())
    if check is None:
        return (
            "This file type can't be sent. You can send images, PDF, Word (.docx), "
            "Excel (.xlsx), text or CSV files, MP3, M4A, WAV or OGG audio, and MP4, MOV or WebM video."
        )
    if not check(data):
        return "This file doesn't match its type, so it wasn't sent."
    return None


# How long after sending the compose screen may still upload the message's files.
ATTACHMENT_WINDOW = timedelta(minutes=10)


@router.post("/{message_id}/attachments", response_model=AttachmentUploadResponse)
async def upload_message_attachment(
    message_id: str,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Upload an attachment to a message.

    Images are checked by ARIA before they are saved. Video, audio and
    documents are not reviewed: they are limited to a short list of types and
    come back with ``review_status: "not_reviewed"``.

    Args:
        message_id: Message ID to attach file to
        file: File upload (max 50MB)

    Returns:
        Attachment details

    Raises:
        404: Message not found or no access
        400: Invalid file type or size
    """
    # Get message and verify access
    result = await db.execute(
        select(Message).where(Message.id == message_id)
    )
    message = result.scalar_one_or_none()

    if not message:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found"
        )

    # Only the sender attaches, and only while sending: a sent message is part
    # of the record, so files can't be added to it later (or by the other parent).
    if message.sender_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the sender can attach files to a message"
        )
    if not message.sent_at or datetime.utcnow() - message.sent_at > ATTACHMENT_WINDOW:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Files can only be attached while sending. Send a new message with the file.",
        )

    # Read file content
    file_content = await file.read()
    file_size = len(file_content)

    # Validate file
    is_valid, file_category, error_message = validate_attachment(
        content_type=file.content_type or "application/octet-stream",
        file_size=file_size
    )

    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=error_message
        )

    # Video, audio and documents are not reviewed: short list of types only,
    # and the bytes must match the declared type.
    if file_category != "image":
        unreviewed_error = unreviewed_attachment_error(
            file.content_type or "application/octet-stream", file_content
        )
        if unreviewed_error:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=unreviewed_error,
            )

    # Real type from the bytes, executables/scripts/archives/macros refused,
    # and ClamAV when configured (fails closed if it can't be reached).
    from app.services.upload_safety import MESSAGE_ATTACHMENT_TYPES, ensure_safe_upload
    safety = await ensure_safe_upload(
        file_content,
        declared_type=file.content_type,
        filename=file.filename,
        allowed=MESSAGE_ATTACHMENT_TYPES,
        max_bytes=MAX_ATTACHMENT_SIZE,
    )

    # Generate SHA-256 hash for integrity
    sha256_hash = hashlib.sha256(file_content).hexdigest()

    # Determine family_file_id (prefer family_file_id, fall back to case)
    family_file_id = message.family_file_id
    if not family_file_id and message.case_id:
        # Legacy: Get family file from case
        case_result = await db.execute(
            select(Case).where(Case.id == message.case_id)
        )
        case = case_result.scalar_one_or_none()
        if case and case.family_file_id:
            family_file_id = case.family_file_id

    if not family_file_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot upload attachment: no family file associated with message"
        )

    # Plan: attachment types, family storage quota and daily uploads.
    from app.services.feature_gate import feature_gate
    await feature_gate.enforce_attachment_plan(
        db, current_user, str(family_file_id), file_category, file_size
    )

    # Build storage path
    storage_path = build_attachment_path(
        family_file_id=family_file_id,
        message_id=message_id,
        filename=file.filename or f"attachment-{uuid.uuid4()}"
    )

    # Upload to Supabase Storage
    try:
        storage_url = await storage_service.upload_file(
            bucket=StorageBucket.MESSAGE_ATTACHMENTS,
            path=storage_path,
            file_content=file_content,
            content_type=file.content_type or "application/octet-stream",
            upsert=True
        )
    except Exception as e:
        logger.error(f"Failed to upload attachment: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to upload file to storage"
        )

    # Create attachment record
    attachment = MessageAttachment(
        message_id=message_id,
        family_file_id=family_file_id,
        file_name=file.filename or "unnamed",
        file_type=file.content_type or "application/octet-stream",
        file_size=file_size,
        file_category=file_category or "document",
        storage_path=storage_path,
        storage_url=storage_url,
        sha256_hash=sha256_hash,
        virus_scanned=safety.scanned,
        scan_result=safety.scan_status,
        uploaded_by=current_user.id,
        uploaded_at=datetime.utcnow(),
    )

    # --- VISUAL MODERATION (before the attachment is saved or visible) ---
    if file_category == "image":
        # 1. Run Analysis Synchronously (Blocking)
        # We need to ensure safety before confirming the upload
        from app.services.aria_inference import analyze_image_with_llm
        import asyncio
        from functools import partial

        # Run blocking LLM call in thread pool
        loop = asyncio.get_event_loop()
        analysis = await loop.run_in_executor(
            None, 
            partial(analyze_image_with_llm, message_id, storage_url)
        )

        # 2. Check Verdict. If the check itself failed, refuse the upload
        # (fail closed) rather than letting an unchecked image through.
        if analysis.get("error"):
            try:
                await storage_service.delete_file(bucket=StorageBucket.MESSAGE_ATTACHMENTS, path=storage_path)
            except Exception as cleanup_error:
                logger.error(f"Failed to cleanup unchecked file: {cleanup_error}")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Images can't be checked right now, so it wasn't sent. Please try again shortly.",
            )
        action = analysis.get("action", "ALLOW")
        
        if action == "BLOCK" or action == "FLAG":
            from app.services.aria import SentimentAnalysis, ToxicityLevel, ToxicityCategory
            
            # Map Vision labels to ToxicityCategory
            categories = []
            for label in analysis.get("labels", []):
                if label["score"] > 0.5:
                    if label["name"] == "Nudity":
                        categories.append(ToxicityCategory.SEXUAL_HARASSMENT)
                    elif label["name"] in ["Violence", "Weapons", "SelfHarm"]:
                        categories.append(ToxicityCategory.THREATENING)
                    elif label["name"] == "HateSymbols":
                        categories.append(ToxicityCategory.HATE_SPEECH)
            
            # Create SentimentAnalysis object for logging
            vision_analysis = SentimentAnalysis(
                original_message=f"Image Attachment: {file.filename}",
                toxicity_level=ToxicityLevel.SEVERE if action == "BLOCK" else ToxicityLevel.HIGH,
                toxicity_score=analysis.get("severity", 1.0),
                categories=categories,
                triggers=[l["name"] for l in analysis.get("labels", []) if l["score"] > 0.5],
                explanation=analysis.get("explanation", "Flagged by ARIA Vision"),
                suggestion=None,
                is_flagged=True,
                block_send=(action == "BLOCK"),
                timestamp=datetime.utcnow()
            )
            
            # Log the event
            await aria_service.log_event(
                db=db,
                user_id=str(current_user.id),
                family_file_id=family_file_id,
                message_id=message_id,  # Note: Message exists, but attachment might be deleted
                content_type="image",
                analysis=vision_analysis,
                context_data={"file_name": file.filename, "storage_path": storage_path}
            )

        if action == "BLOCK":
            logger.warning(f"BLOCKED UNSAFE IMAGE upload for user {current_user.id}: {analysis.get('explanation')}")
            
            # 3. Cleanup: Delete the unsafe file from storage
            try:
                await storage_service.delete_file(
                    bucket=StorageBucket.MESSAGE_ATTACHMENTS,
                    path=storage_path
                )
            except Exception as cleanup_error:
                logger.error(f"Failed to cleanup unsafe file: {cleanup_error}")

            # 4. Cleanup: Remove DB record (since we haven't committed yet? 
            # Actually we typically commit before returning, let's check strict flow)
            # The current code adds and commits at lines 1358-1359.
            # We should move the commit AFTER this check or delete the record.
            
            # 4. The attachment row was never saved (moderation runs first).
            
            # LOG BLOCK EVENT
            try:
                stmt = text("""
                    INSERT INTO aria_events (
                        message_id, user_id, family_file_id, content_type,
                        classification_source, model_version,
                        toxicity_score, severity_level, labels,
                        action_taken, intervention_text, explanation,
                        context_data, original_content
                    ) VALUES (
                        :msg_id, :uid, :ff_id, 'image',
                        'llm', :model_version,
                        :score, 'severe', :labels,
                        'blocked', :explanation, :explanation,
                        :ctx_data, :orig_content
                    )
                """)
                await db.execute(stmt, {
                    "model_version": llm.model_for("smart"),
                    "msg_id": message_id,
                    "uid": str(current_user.id),
                    "ff_id": family_file_id,
                    "score": analysis.get("severity", 1.0),
                    "labels": json.dumps(analysis.get("labels", [])),
                    "explanation": analysis.get("explanation", ""),
                    "ctx_data": None,
                    "orig_content": storage_url
                })
                # Commit deletion and log
                await db.commit()
            except Exception as e:
                logger.error(f"Failed to log ARIA BLOCK event: {e}")
                capture_error(e)
                # Try to commit the deletion at least
                try: 
                    await db.commit()
                except: 
                    pass

            # 5. Return Error to User
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Image blocked by ARIA Safety Shield: {analysis.get('explanation', 'Unsafe content detected')}"
            )
        
        # If not blocked, we can still log the event for the worker (or just create the event here)
        # To avoid duplicate work, we can SKIP the queue since we already have the result.
        # But for now, let's just logging it.
        # Ideally we should save the event here since we paid for the token usage.
        
        # Log Success Event
        try:
            stmt = text("""
                INSERT INTO aria_events (
                    message_id, user_id, family_file_id, content_type,
                    classification_source, model_version,
                    toxicity_score, severity_level, labels,
                    action_taken, intervention_text, explanation,
                    context_data, original_content
                ) VALUES (
                    :msg_id, :uid, :ff_id, 'image',
                     'llm', :model_version,
                    :score, 'computed_now', :labels,
                    :action, :explanation, :explanation,
                    :ctx_data, :orig_content
                )
            """)
            await db.execute(stmt, {
                "model_version": llm.model_for("smart"),
                "msg_id": message_id,
                "uid": str(current_user.id),
                "ff_id": family_file_id,
                "score": analysis.get("severity", 0.0),
                "labels": json.dumps(analysis.get("labels", [])),
                "action": action,
                "explanation": analysis.get("explanation", ""),
                "ctx_data": None,
                "orig_content": storage_url
            })
            await db.commit()
        except Exception as e:
            logger.error(f"Failed to log ARIA event: {e}")
            capture_error(e)


    db.add(attachment)
    await db.commit()
    await db.refresh(attachment)
    logger.info(f"User {current_user.id} uploaded attachment {attachment.id} to message {message_id}")
    # ---------------------------------

    return {
        "attachment": attachment,
        "message": "Attachment uploaded successfully"
    }



@router.delete("/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_message(
    message_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Remove an empty attachment placeholder.

    Sent messages are part of the co-parenting record (and court exports), so
    they can't be deleted. The one exception is the "(Attachment)" placeholder
    the compose screen creates for an attachment-only message: if every
    attachment was blocked, the sender may remove the empty placeholder within
    10 minutes of sending.
    """
    # Get message
    result = await db.execute(
        select(Message).where(Message.id == message_id)
    )
    message = result.scalar_one_or_none()
    
    if not message:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found"
        )
        
    # Only sender can delete (or admin)
    if message.sender_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to delete this message"
        )
        
    from app.models.message_attachment import MessageAttachment

    attachment_count = (
        await db.execute(
            select(func.count()).select_from(MessageAttachment).where(
                MessageAttachment.message_id == message.id
            )
        )
    ).scalar_one()
    is_placeholder = (message.content or "").strip() == "(Attachment)" and attachment_count == 0
    recent = message.sent_at and (datetime.utcnow() - message.sent_at) <= timedelta(minutes=10)
    if not (is_placeholder and recent):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Messages can't be deleted once sent; they're part of your co-parenting record.",
        )

    logger.info(
        "Removed empty attachment placeholder %s (sender %s)", message.id, current_user.id
    )
    await db.delete(message)
    await db.commit()
    
    return None

@router.get("/{message_id}/attachments", response_model=List[MessageAttachmentResponse])
async def get_message_attachments(
    message_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get all attachments for a message.

    Args:
        message_id: Message ID

    Returns:
        List of attachments

    Raises:
        404: Message not found or no access
    """
    # Get message and verify access
    result = await db.execute(
        select(Message).where(Message.id == message_id)
    )
    message = result.scalar_one_or_none()

    if not message:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found"
        )

    # Verify user is sender or recipient
    if message.sender_id != current_user.id and message.recipient_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have access to this message"
        )

    # Get attachments
    attachments_result = await db.execute(
        select(MessageAttachment)
        .where(MessageAttachment.message_id == message_id)
        .order_by(MessageAttachment.uploaded_at)
    )
    attachments = list(attachments_result.scalars().all())

    return attachments


@router.delete("/attachments/{attachment_id}")
async def delete_message_attachment(
    attachment_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Delete a message attachment.

    Only the uploader can delete their own attachments.

    Args:
        attachment_id: Attachment ID

    Returns:
        Success message

    Raises:
        404: Attachment not found
        403: Not authorized to delete
    """
    # Get attachment
    result = await db.execute(
        select(MessageAttachment).where(MessageAttachment.id == attachment_id)
    )
    attachment = result.scalar_one_or_none()

    if not attachment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attachment not found"
        )

    # Verify uploader
    if attachment.uploaded_by != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete your own attachments"
        )
    # Like messages, a sent file is part of the record: it can only be
    # removed while the message is still being sent.
    if not attachment.uploaded_at or datetime.utcnow() - attachment.uploaded_at > ATTACHMENT_WINDOW:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Files can't be deleted once sent; they're part of your co-parenting record.",
        )

    # Delete from storage
    try:
        await storage_service.delete_file(
            bucket=StorageBucket.MESSAGE_ATTACHMENTS,
            path=attachment.storage_path
        )
    except Exception as e:
        logger.warning(f"Failed to delete file from storage: {e}")
        # Continue with database deletion even if storage fails

    # Delete from database
    await db.delete(attachment)
    await db.commit()

    logger.info(f"User {current_user.id} deleted attachment {attachment_id}")

    return {"message": "Attachment deleted successfully"}
