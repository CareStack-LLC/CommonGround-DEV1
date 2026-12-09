"""
KidComs API endpoints for child communication sessions.

KidComs enables children to have video calls, chat, watch movies together,
play games, and use collaborative whiteboards with their approved circle.
"""

import logging
from typing import List, Optional
from datetime import datetime, timedelta
from fastapi import APIRouter, BackgroundTasks, Body, Depends, File, Form, HTTPException, UploadFile, status, Query
from sqlalchemy import select, and_, or_
from sqlalchemy.ext.asyncio import AsyncSession
import secrets

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)

from app.core.database import get_db
from app.core.security import (
    get_current_user,
    get_current_child_user,
    get_current_circle_user,
    get_current_participant_user,
)
from app.services.daily_video import daily_service
from app.services import circle_call_consent as consent_service
from app.services.parental_consent import require_child_consent
from app.services.push import push_service
from app.core.websocket import manager
from app.models.user import User
from app.models.family_file import FamilyFile
from app.models.child import Child
from app.models.circle import CircleContact, ApprovalMode
from app.models.kidcoms import (
    KidComsSettings,
    KidComsSession,
    KidComsMessage,
    KidComsSessionInvite,
    SessionStatus,
    SessionType,
    ParticipantType,
    ChildUser,
    CircleUser,
    CirclePermission,
)
from app.models.circle_call import CircleCallSession, CircleCallStatus
from app.schemas.kidcoms import (
    KidComsSettingsCreate,
    KidComsSettingsUpdate,
    KidComsSettingsResponse,
    KidComsSessionCreate,
    KidComsSessionUpdate,
    KidComsSessionResponse,
    KidComsSessionListResponse,
    KidComsJoinRequest,
    KidComsJoinResponse,
    KidComsEndSessionRequest,
    KidComsMessageCreate,
    KidComsMessageResponse,
    KidComsMessageListResponse,
    KidComsSessionInviteCreate,
    KidComsSessionInviteResponse,
    KidComsInviteAcceptRequest,
    KidComsFamilySummary,
    KidComsChildSummary,
    SessionParticipant,
    ARIAChatAnalyzeRequest,
    ARIAChatAnalyzeResponse,
    SESSION_TYPES,
    ChildSessionCreate,
    CircleContactSessionCreate,
    IncomingCallResponse,
    IncomingCallListResponse,
    KidComsTranscriptChunkCreate,
    KidComsTranscriptChunkResponse,
)
from app.services.aria_call_monitor import aria_call_monitor
from app.services import call_monitor
from pydantic import BaseModel as _HeardModel, ConfigDict as _HeardConfig


class _HeardBase(_HeardModel):
    model_config = _HeardConfig(extra="forbid")

router = APIRouter()


# ============================================================
# Helper Functions
# ============================================================

async def get_family_file_with_access(
    db: AsyncSession, family_file_id: str, user_id: str
) -> FamilyFile:
    """Get family file and verify user has access."""
    result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == family_file_id)
    )
    family_file = result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    if family_file.parent_a_id != user_id and family_file.parent_b_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this family file"
        )

    return family_file


async def get_or_create_settings(
    db: AsyncSession, family_file_id: str
) -> KidComsSettings:
    """Get or create KidComs settings for a family file."""
    result = await db.execute(
        select(KidComsSettings).where(
            KidComsSettings.family_file_id == family_file_id
        )
    )
    settings = result.scalar_one_or_none()

    if not settings:
        settings = KidComsSettings(family_file_id=family_file_id)
        db.add(settings)
        await db.commit()
        await db.refresh(settings)

    return settings


def generate_room_name() -> str:
    """Generate a unique Daily.co room name."""
    return f"cg-kidcoms-{secrets.token_urlsafe(12)}"


def generate_invite_token() -> str:
    """Generate a session invite token."""
    return secrets.token_urlsafe(32)


PRESET_GOODNIGHT = "goodnight"


async def _enforce_call_window(
    db: AsyncSession,
    family_file: FamilyFile,
    child: Child,
    parent_id: str,
    *,
    for_child: bool,
    at: Optional[datetime] = None,
):
    """Parent <-> child calls follow the call windows both parents agreed.

    The parent who has the child now is never blocked; the child's SOS is a
    separate endpoint and never reaches this check.
    """
    from datetime import timezone as _tz

    from app.services import call_windows

    if at is not None and at.tzinfo is not None:  # naive-UTC convention
        at = at.astimezone(_tz.utc).replace(tzinfo=None)
    decision = await call_windows.check_parent_child_call(
        db, family_file, child, str(parent_id), now=at
    )
    if not decision.allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=decision.as_detail(
                for_child=for_child, child_name=child.first_name or "your child"
            ),
        )
    return decision


def _goodnight_room_minutes(minutes: int) -> int:
    from app.services import call_windows

    return call_windows.goodnight_room_minutes(minutes)


async def _goodnight_token_minutes(db: AsyncSession, session: KidComsSession, default: int) -> int:
    """A Goodnight call's tokens expire (and eject) at its deadline."""
    from app.services import call_windows

    minutes = await call_windows.goodnight_token_minutes(db, session)
    return default if minutes is None else min(default, minutes)


async def _goodnight_minutes(db: AsyncSession, family_file_id: str) -> int:
    from app.services import call_windows

    prefs = await call_windows.get_call_settings(db, family_file_id)
    return call_windows.clamp_goodnight_minutes(prefs.goodnight_minutes)


async def _attach_goodnight(
    db: AsyncSession,
    session: KidComsSession,
    *,
    parent_id: str,
    started_by_type: str,
    minutes: int,
    content_kind: Optional[str],
    content_id: Optional[str],
) -> None:
    """Record the Goodnight preset for a call: its server-side deadline and
    the story or calm game it opens into. Goodnight calls are never recorded
    (a safety flag still starts a recording under the existing rules)."""
    from app.models.call_window import GoodnightCall
    from app.services import call_windows

    kind, cid, title = await call_windows.goodnight_content(db, content_kind, content_id)
    created = session.created_at or datetime.utcnow()
    db.add(GoodnightCall(
        session_id=session.id,
        family_file_id=session.family_file_id,
        child_id=session.child_id,
        parent_id=str(parent_id),
        started_by_type=started_by_type,
        minutes=minutes,
        content_kind=kind,
        content_id=cid,
        content_title=title,
        # Until the call connects: ring allowance + timer + goodbye. Once
        # it connects the timer runs from started_at (sync_goodnight_deadline).
        ends_at=call_windows.goodnight_unanswered_deadline(created, minutes),
        recording=False,
    ))
    # Reassign so the JSON change is seen.
    session.features_used = list(session.features_used or []) + ["goodnight"]


# ============================================================
# Settings Endpoints
# ============================================================

@router.get(
    "/settings/{family_file_id}",
    response_model=KidComsSettingsResponse,
    summary="Get KidComs settings",
    description="Get KidComs configuration for a family."
)
async def get_kidcoms_settings(
    family_file_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get KidComs settings for a family file."""
    await get_family_file_with_access(db, family_file_id, current_user.id)
    settings = await get_or_create_settings(db, family_file_id)
    return KidComsSettingsResponse.model_validate(settings)


@router.put(
    "/settings/{family_file_id}",
    response_model=KidComsSettingsResponse,
    summary="Update KidComs settings",
    description="Update KidComs configuration for a family."
)
async def update_kidcoms_settings(
    family_file_id: str,
    update_data: KidComsSettingsUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Update KidComs settings."""
    await get_family_file_with_access(db, family_file_id, current_user.id)
    settings = await get_or_create_settings(db, family_file_id)

    update_fields = update_data.model_dump(exclude_unset=True)
    for field, value in update_fields.items():
        setattr(settings, field, value)

    await db.commit()
    await db.refresh(settings)

    return KidComsSettingsResponse.model_validate(settings)


# ============================================================
# Session Endpoints
# ============================================================

@router.post(
    "/children/{child_id}/coppa-consent",
    summary="Retired: use /parental-consent",
    description="A checkbox is not verifiable parental consent. Use the /parental-consent flow.",
    status_code=status.HTTP_410_GONE,
)
async def grant_coppa_consent(
    child_id: str,
    current_user: User = Depends(get_current_user),
):
    """Retired. Consent now needs the direct notice plus verification
    (card check or paid subscription) at /parental-consent/{child_id}."""
    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail="parental_consent_required",
    )


@router.post(
    "/sessions",
    status_code=status.HTTP_201_CREATED,
    response_model=KidComsSessionResponse,
    summary="Create KidComs session",
    description="Start a new video call, theater, arcade, or whiteboard session."
)
async def create_session(
    session_data: KidComsSessionCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    preset: Optional[str] = Query(None, pattern=r"^goodnight$"),
    goodnight_content: Optional[str] = Query(None, pattern=r"^(story|game)$"),
    goodnight_content_id: Optional[str] = Query(None, max_length=64),
):
    """
    Create a new KidComs session.

    - **session_type**: video_call, theater, arcade, whiteboard, or mixed
    - **child_id**: The child initiating/participating in the session
    - **invited_contact_ids**: Circle contacts to invite

    Requires Complete subscription.
    """
    # Verify access
    family_file = await get_family_file_with_access(
        db, session_data.family_file_id, current_user.id
    )

    # Plan gate: KidSpace calls are Plus; watch-together (theater) and
    # inviting Circle contacts are Complete. Either parent's plan counts.
    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, family_file.id, "kidspace_calls")
    if str(getattr(session_data.session_type, "value", session_data.session_type)) == "theater":
        await feature_gate.ensure_family_feature(db, current_user, family_file.id, "watch_together")
    if getattr(session_data, "invited_contact_ids", None):
        await feature_gate.ensure_family_feature(db, current_user, family_file.id, "circle")

    # Verify child belongs to family
    child_result = await db.execute(
        select(Child).where(
            and_(
                Child.id == session_data.child_id,
                Child.family_file_id == session_data.family_file_id
            )
        )
    )
    child = child_result.scalar_one_or_none()
    if not child:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Child not found in this family file"
        )

    # COPPA: Require verified parental consent before any KidSpace session
    from app.services.parental_consent import require_child_consent

    await require_child_consent(db, child.id)

    # Call windows: the away parent calls inside the agreed times only.
    await _enforce_call_window(
        db, family_file, child, current_user.id,
        for_child=False, at=session_data.scheduled_for,
    )
    is_goodnight = preset == PRESET_GOODNIGHT
    if is_goodnight and (session_data.scheduled_for or session_data.invited_contact_ids):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A Goodnight call is just you and your child, starting now.",
        )

    # Check settings
    settings = await get_or_create_settings(db, session_data.family_file_id)
    goodnight_minutes = (
        await _goodnight_minutes(db, session_data.family_file_id) if is_goodnight else None
    )

    # Check if session type is allowed
    # Map session types to feature keys: video_call -> video, theater -> theater, etc.
    feature_key = session_data.session_type.split("_")[0]
    if not settings.is_feature_allowed(feature_key):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Session type '{session_data.session_type}' is not allowed for this family"
        )

    # Check availability
    if settings.enforce_availability and not settings.is_within_availability():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="KidComs is not available at this time based on family settings"
        )

    # Generate Daily.co room
    room_name = generate_room_name()

    # Create room via Daily.co API
    try:
        room_data = await daily_service.create_room(
            room_name=room_name,
            privacy="private",
            # Goodnight: the room lives only for the timer plus the goodbye minute.
            exp_minutes=(
                _goodnight_room_minutes(goodnight_minutes) if is_goodnight
                else settings.max_session_duration_minutes + 30  # Add buffer
            ),
            max_participants=settings.max_participants_per_session,
            # Daily's in-room chat stays off on calls with a child; KidSpace
            # chat is our own ARIA-checked channel (allowed_features["chat"]).
            enable_chat=False,
            enable_recording=False if is_goodnight else settings.record_sessions,
        )
        room_url = room_data.get("url", f"https://{daily_service.domain}/{room_name}")
    except Exception as e:
        logger.error(f"Failed to create Daily.co room: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to create video room. Please try again later."
        )

    # Create session
    is_immediate_call = not session_data.scheduled_for
    session = KidComsSession(
        family_file_id=session_data.family_file_id,
        child_id=session_data.child_id,
        session_type=session_data.session_type,
        title=session_data.title or f"Call from {current_user.first_name}",
        daily_room_name=room_name,
        daily_room_url=room_url,
        initiated_by_id=current_user.id,
        initiated_by_type=ParticipantType.PARENT.value,
        scheduled_for=session_data.scheduled_for,
        status=SessionStatus.WAITING.value if is_immediate_call else SessionStatus.SCHEDULED.value,
        ringing_started_at=datetime.utcnow() if is_immediate_call else None,  # Track when call started ringing
    )

    # Add creating user as first participant
    session.add_participant(
        participant_id=current_user.id,
        participant_type=ParticipantType.PARENT.value,
        name=f"{current_user.first_name} {current_user.last_name}"
    )

    # Add child as participant
    session.add_participant(
        participant_id=child.id,
        participant_type=ParticipantType.CHILD.value,
        name=child.display_name
    )

    db.add(session)
    await db.commit()
    await db.refresh(session)

    if is_goodnight:
        await _attach_goodnight(
            db, session,
            parent_id=str(current_user.id),
            started_by_type=ParticipantType.PARENT.value,
            minutes=goodnight_minutes,
            content_kind=goodnight_content,
            content_id=goodnight_content_id,
        )

    # Create invites for circle contacts
    for contact_id in session_data.invited_contact_ids:
        contact_result = await db.execute(
            select(CircleContact).where(
                and_(
                    CircleContact.id == contact_id,
                    CircleContact.family_file_id == session_data.family_file_id,
                    CircleContact.is_active == True
                )
            )
        )
        contact = contact_result.scalar_one_or_none()

        if contact:
            invite = KidComsSessionInvite(
                session_id=session.id,
                circle_contact_id=contact.id,
                invited_by_id=current_user.id,
                invited_by_type=ParticipantType.PARENT.value,
                invite_token=generate_invite_token(),
                invite_url=f"{room_url}?token={generate_invite_token()}",
                expires_at=datetime.utcnow() + timedelta(hours=24),
            )
            db.add(invite)

    await db.commit()

    # Send push notification for incoming call
    if is_immediate_call:
        try:
            caller_name = f"{current_user.first_name} {current_user.last_name or ''}".strip()
            child_name = child.display_name

            # Notify the other parent about the call
            other_parent_id = None
            if str(current_user.id) == str(family_file.parent_a_id):
                other_parent_id = family_file.parent_b_id
            else:
                other_parent_id = family_file.parent_a_id

            if other_parent_id:
                await push_service.send_notification(
                    db=db,
                    user_id=str(other_parent_id),
                    title=f"Incoming KidComs Call",
                    body=f"{caller_name} is calling {child_name}",
                    url=f"/kidcoms?session={session.id}",
                    tag="kidcoms-call",
                    data={
                        "session_id": str(session.id),
                        "child_id": str(child.id),
                        "caller_name": caller_name
                    }
                )

                # WS5: Broadcast incoming call via WebSocket for real-time updates
                await manager.broadcast_to_case({
                    "type": "kidcoms_call_incoming",
                    "family_file_id": session.family_file_id,
                    "session_id": str(session.id),
                    "child_id": str(child.id),
                    "child_name": child_name,
                    "caller_id": str(current_user.id),
                    "caller_name": caller_name,
                    "session_type": session.session_type,
                    "timestamp": datetime.utcnow().isoformat()
                }, session.family_file_id)

        except Exception as e:
            logger.warning(f"Failed to send notification for KidComs call: {e}")

    return _session_to_response(session)


@router.get(
    "/sessions",
    response_model=KidComsSessionListResponse,
    summary="List sessions",
    description="List KidComs sessions for a family."
)
async def list_sessions(
    family_file_id: str = Query(..., description="Family file ID"),
    child_id: Optional[str] = Query(None, description="Filter by child"),
    status_filter: Optional[str] = Query(None, description="Filter by status"),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """List KidComs sessions."""
    await get_family_file_with_access(db, family_file_id, current_user.id)

    query = select(KidComsSession).where(
        KidComsSession.family_file_id == family_file_id
    )

    if child_id:
        query = query.where(KidComsSession.child_id == child_id)

    if status_filter:
        query = query.where(KidComsSession.status == status_filter)

    query = query.order_by(KidComsSession.created_at.desc())
    query = query.offset(offset).limit(limit)

    result = await db.execute(query)
    sessions = result.scalars().all()

    # Get total count
    count_query = select(KidComsSession).where(
        KidComsSession.family_file_id == family_file_id
    )
    if child_id:
        count_query = count_query.where(KidComsSession.child_id == child_id)
    if status_filter:
        count_query = count_query.where(KidComsSession.status == status_filter)

    count_result = await db.execute(count_query)
    total = len(count_result.scalars().all())

    return KidComsSessionListResponse(
        items=[_session_to_response(s) for s in sessions],
        total=total
    )


@router.get(
    "/sessions/active/{family_file_id}",
    response_model=KidComsSessionListResponse,
    summary="Get active sessions",
    description="Get active or waiting sessions for a family file that the user can join."
)
async def get_active_sessions(
    family_file_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get active sessions that the current user can join.

    Returns sessions that are:
    - In 'waiting' status ONLY (incoming calls, not yet answered)
    - Belong to the user's family file
    - User is an invited participant (their ID is in the participants list)
    - User hasn't initiated the call themselves
    """
    await get_family_file_with_access(db, family_file_id, current_user.id)

    # Get WAITING sessions only (not active - those are already in progress)
    query = select(KidComsSession).where(
        and_(
            KidComsSession.family_file_id == family_file_id,
            KidComsSession.status == SessionStatus.WAITING.value
        )
    ).order_by(KidComsSession.created_at.desc())

    result = await db.execute(query)
    sessions = result.scalars().all()

    # Filter to sessions where this user is an invited participant
    incoming_sessions = []
    user_id_str = str(current_user.id)

    for session in sessions:
        # Skip if user initiated this call
        if session.initiated_by_id == user_id_str:
            continue

        # Check if user is in the participants list
        if session.participants:
            for participant in session.participants:
                if participant.get("id") == user_id_str and participant.get("type") == "parent":
                    incoming_sessions.append(session)
                    break

    return KidComsSessionListResponse(
        items=[_session_to_response(s) for s in incoming_sessions],
        total=len(incoming_sessions)
    )


@router.get(
    "/sessions/{session_id}",
    response_model=KidComsSessionResponse,
    summary="Get session",
    description="Get a KidComs session by ID."
)
async def get_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get a KidComs session by ID."""
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    await get_family_file_with_access(db, session.family_file_id, current_user.id)

    return _session_to_response(session)


@router.post(
    "/sessions/{session_id}/join",
    response_model=KidComsJoinResponse,
    summary="Join session",
    description="Join an existing KidComs session."
)
async def join_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Join a KidComs session and get a Daily.co token."""
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    await get_family_file_with_access(db, session.family_file_id, current_user.id)

    # COPPA: every session involves a child; no verified consent, no join.
    await require_child_consent(db, session.child_id)

    # Plan: KidSpace calls (Plus); a downgrade mid-ring stops new joins.
    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, session.family_file_id, "kidspace_calls")

    if session.status not in [SessionStatus.WAITING.value, SessionStatus.ACTIVE.value]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot join session with status: {session.status}"
        )

    # Add as participant if not already
    participant_ids = [p["id"] for p in (session.participants or [])]
    if current_user.id not in participant_ids:
        session.add_participant(
            participant_id=current_user.id,
            participant_type=ParticipantType.PARENT.value,
            name=f"{current_user.first_name} {current_user.last_name}"
        )

    # Only mark session as active if:
    # 1. It's already waiting AND
    # 2. The person joining is NOT the one who initiated the call
    # This keeps the session in WAITING status so the recipient can see the incoming call
    if session.status == SessionStatus.WAITING.value:
        user_id_str = str(current_user.id)
        if session.initiated_by_id != user_id_str:
            # Recipient is joining - mark as active
            session.start()

    # Supervised visits: a supervised parent joins as a non-owner (can't mute
    # or eject others or stop monitoring), limited to the visit's duration.
    from app.services import supervision as supervision_service

    try:
        supervised = await supervision_service.prepare_join(db, session, current_user)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))

    # A court-ordered supervision profile requires the visit to be recorded
    # (the only case besides a safety flag where a call with a child is
    # recorded). Never raises; a recording that can't start is noted on the
    # call and the visit goes on under live supervision.
    if supervised is not None and supervised[1].source == "court_order":
        from app.services.recording import start_safety_recording

        await start_safety_recording(db, reason="court_order", kidcoms_session_id=session.id)

    # Ordinary parent <-> child calls: live speech checks when the family's
    # `call_monitoring` flag is on. Fails soft: if the monitor can't start the
    # call still happens, and the status endpoint says it isn't monitored.
    if supervised is None:
        try:
            if await call_monitor.is_enabled_for_family(db, session.family_file_id):
                await call_monitor.start(
                    db,
                    policy="parent_child",
                    family_file_id=session.family_file_id,
                    room_name=session.daily_room_name,
                    child_id=session.child_id,
                    party_type="parent",
                    party_id=str(current_user.id),
                    daily_user_id=str(current_user.id),
                    kidcoms_session_id=session.id,
                )
        except Exception as e:
            logger.error(f"Could not start call monitoring for KidComs session {session.id}: {e}")
            capture_error(e)

    # Goodnight: the parent's token expires (and ejects) at the call's deadline.
    token_minutes = await _goodnight_token_minutes(
        db, session, supervised[1].max_duration_minutes if supervised else 120
    )
    await db.commit()

    # Generate Daily.co meeting token
    participant_name = f"{current_user.first_name} {current_user.last_name}"
    try:
        token = await daily_service.create_meeting_token(
            room_name=session.daily_room_name,
            user_name=participant_name,
            user_id=str(current_user.id),
            is_owner=supervised is None,  # supervised parents are not owners
            exp_minutes=token_minutes,
        )
    except Exception as e:
        logger.error(f"Failed to create meeting token: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to generate meeting token. Please try again."
        )

    supervision_info = None
    if supervised:
        sup, profile = supervised
        supervision_info = {
            "session_id": sup.id,
            "status": sup.status,
            "consent_text": supervision_service.CONSENT_TEXT,
            "rules": profile.prohibited_topics,
            "max_duration_minutes": profile.max_duration_minutes,
            "audio_chunk_seconds": 8,
            "assurance": sup.assurance,
        }

    return KidComsJoinResponse(
        session_id=session.id,
        room_url=session.daily_room_url,
        token=token,
        participant_name=participant_name,
        participant_type=ParticipantType.PARENT.value,
        supervision=supervision_info,
    )


@router.post(
    "/sessions/{session_id}/end",
    response_model=KidComsSessionResponse,
    summary="End session",
    description=(
        "End a KidComs session. Anyone on the call can hang up: a parent of "
        "the family, the child on the call, or the circle contact on it."
    ),
)
async def end_session(
    session_id: str,
    background_tasks: BackgroundTasks,
    end_data: Optional[KidComsEndSessionRequest] = None,
    participant: dict = Depends(get_current_participant_user),
    db: AsyncSession = Depends(get_db)
):
    """End a KidComs session.

    The session is marked COMPLETED and committed before Daily is touched,
    so a Daily outage can never leave it ACTIVE. Ending an already-ended
    session is not an error: both sides often hang up at once.
    """
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    await _require_on_call(db, session, participant)

    if session.status == SessionStatus.COMPLETED.value:
        return _session_to_response(session)

    session.end()
    if end_data and end_data.notes and participant.get("type") == "parent":
        session.notes = end_data.notes

    # Close the speech monitors (sends the summary if anything was flagged).
    await call_monitor.finish_for_call(db, kidcoms_session_id=session.id)

    await db.commit()
    await db.refresh(session)

    # Close the Daily room last: a failure here is logged, never undoes the end
    # (the room's own exp and the cleanup sweeper remove it later).
    try:
        if not await daily_service.delete_room(session.daily_room_name):
            logger.warning("Daily room %s was not deleted after session %s ended",
                           session.daily_room_name, session.id)
    except Exception as e:  # noqa: BLE001
        logger.error("Deleting Daily room %s failed: %s", session.daily_room_name, e)
        capture_error(e)

    # Post-call ARIA analysis of the full transcript (child safety).
    # Runs after the response with its own DB session; severe findings
    # notify both parents.
    from app.services.aria_call_monitor import analyze_and_report_kidcoms_session
    background_tasks.add_task(analyze_and_report_kidcoms_session, session.id)

    return _session_to_response(session)


async def _require_on_call(db: AsyncSession, session: KidComsSession, participant: dict) -> None:
    """403 unless this parent, child or circle contact belongs on the call."""
    kind, who = participant.get("type"), participant.get("user")
    if kind == "parent":
        await get_family_file_with_access(db, session.family_file_id, who.id)
        return
    if kind == "child" and str(who.child_id) == str(session.child_id):
        return
    if kind == "circle_contact":
        contact_id = str(who.circle_contact_id)
        if str(session.circle_contact_id or "") == contact_id or any(
            str(p.get("id")) == contact_id
            and p.get("type") == ParticipantType.CIRCLE_CONTACT.value
            for p in (session.participants or [])
        ):
            return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Not a participant in this session",
    )


@router.get(
    "/sessions/{session_id}/call-report",
    summary="Get post-call ARIA report",
    description="Court-ready ARIA analysis of a completed KidComs session."
)
async def get_kidcoms_call_report(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get the post-call ARIA report for a KidComs session.

    Access: family-file parents, or professionals with approved access
    (same model as the parent-call report endpoint).
    """
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    ff_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == session.family_file_id)
    )
    family_file = ff_result.scalar_one_or_none()
    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    is_parent = current_user.id in [family_file.parent_a_id, family_file.parent_b_id]
    if not is_parent:
        from app.models.professional import ProfessionalAccessRequest
        pro_result = await db.execute(
            select(ProfessionalAccessRequest).where(
                ProfessionalAccessRequest.family_file_id == family_file.id,
                ProfessionalAccessRequest.professional_user_id == current_user.id,
                ProfessionalAccessRequest.status == "approved",
            )
        )
        if not pro_result.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You don't have access to this call report"
            )

    if session.aria_report:
        return session.aria_report

    # Not yet analyzed (e.g., legacy session) — analyze on demand.
    try:
        report = await aria_call_monitor.analyze_full_kidcoms_session(db, session_id)
    except Exception as e:
        logger.error(f"Failed to generate KidComs call report: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate call report"
        )
    return report or {}


# ============================================================
# Child-Initiated Session Endpoints
# ============================================================

async def _require_child_call_permission(
    db: AsyncSession, contact: CircleContact, child: Child, session_type: str
) -> None:
    """Refuse (403) a child's call to a Circle contact the parents haven't
    allowed this child to call this way, right now."""
    if contact.child_id and str(contact.child_id) != str(child.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This contact is not in your circle",
        )
    permission = (
        await db.execute(
            select(CirclePermission).where(
                and_(
                    CirclePermission.circle_contact_id == contact.id,
                    CirclePermission.child_id == child.id,
                    CirclePermission.family_file_id == contact.family_file_id,
                )
            )
        )
    ).scalar_one_or_none()
    feature = "voice_call" if session_type == "voice_call" else "video_call"
    if permission is None or not permission.can_use_feature(feature):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your parents haven't turned on calls with this contact",
        )
    from app.services.my_circle import permission_open_now

    if not await permission_open_now(db, permission):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Calls with this contact aren't allowed right now",
        )


@router.post(
    "/sessions/child/create",
    status_code=status.HTTP_201_CREATED,
    response_model=KidComsJoinResponse,
    summary="Child creates session",
    description="Allow a child to initiate a video/voice call to a parent or circle contact."
)
async def create_child_session(
    session_data: ChildSessionCreate,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
    preset: Optional[str] = Query(None, pattern=r"^goodnight$"),
    goodnight_content: Optional[str] = Query(None, pattern=r"^(story|game)$"),
    goodnight_content_id: Optional[str] = Query(None, max_length=64),
):
    """
    Create a new KidComs session initiated by a child.

    - Child clicks on a contact (parent or circle member)
    - Creates a session and returns join info
    - Notifies the target contact of incoming call
    """
    # Kill-switch (default ON): new KidSpace calls can be turned off for
    # everyone (FLAG_DEFAULT_KIDCOMS_CALLS_ENABLED=false) or for one family.
    from app.services import feature_flags
    if not await feature_flags.is_enabled(
        db, current_child.family_file_id, "kidcoms_calls_enabled"
    ):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="KidSpace calling is temporarily unavailable. Please try again later.",
        )

    # Get child info
    child_result = await db.execute(
        select(Child).where(Child.id == current_child.child_id)
    )
    child = child_result.scalar_one_or_none()
    if not child:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Child not found"
        )

    # COPPA: checked here too, not only in the child-auth dependency.
    await require_child_consent(db, child.id)

    family_file_id = current_child.family_file_id

    # Get family file to verify parent contacts
    family_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == family_file_id)
    )
    family_file = family_result.scalar_one_or_none()
    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    # Plan: KidSpace calls are Plus; watch-together is Complete.
    from app.services.feature_gate import ensure_child_surface
    await ensure_child_surface(db, family_file_id, "kidspace_calls")
    if str(getattr(session_data, "session_type", "") or "") == "theater":
        await ensure_child_surface(db, family_file_id, "watch_together")

    # Check settings
    settings = await get_or_create_settings(db, family_file_id)

    # Check if child can initiate calls
    if not settings.allow_child_to_initiate:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Children are not allowed to initiate calls in this family"
        )

    # Check availability
    if settings.enforce_availability and not settings.is_within_availability():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="KidComs is not available at this time"
        )

    # Validate target contact based on type
    target_user_name = None
    target_user_id = None
    target_circle_contact_id = None

    if session_data.contact_type == "parent_a":
        if family_file.parent_a_id != session_data.contact_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid parent_a contact ID"
            )
        target_user_id = family_file.parent_a_id
        # Get parent name
        parent_result = await db.execute(
            select(User).where(User.id == family_file.parent_a_id)
        )
        parent = parent_result.scalar_one_or_none()
        target_user_name = f"{parent.first_name} {parent.last_name}" if parent else "Parent A"

    elif session_data.contact_type == "parent_b":
        if family_file.parent_b_id != session_data.contact_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid parent_b contact ID"
            )
        target_user_id = family_file.parent_b_id
        # Get parent name
        parent_result = await db.execute(
            select(User).where(User.id == family_file.parent_b_id)
        )
        parent = parent_result.scalar_one_or_none()
        target_user_name = f"{parent.first_name} {parent.last_name}" if parent else "Parent B"

    elif session_data.contact_type == "circle":
        # Plan: calling a Circle contact needs Complete.
        from app.services.feature_gate import ensure_child_surface
        await ensure_child_surface(db, family_file_id, "circle")
        # Verify circle contact exists and is active
        contact_result = await db.execute(
            select(CircleContact).where(
                and_(
                    CircleContact.id == session_data.contact_id,
                    CircleContact.family_file_id == family_file_id,
                    CircleContact.is_active == True
                )
            )
        )
        circle_contact = contact_result.scalar_one_or_none()
        if not circle_contact:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Circle contact not found or not active"
            )

        # Verify contact is approved based on family approval mode
        kidcoms_settings_result = await db.execute(
            select(KidComsSettings).where(
                KidComsSettings.family_file_id == family_file_id
            )
        )
        kidcoms_settings = kidcoms_settings_result.scalar_one_or_none()
        approval_mode = kidcoms_settings.circle_approval_mode if kidcoms_settings else "both_parents"
        if not circle_contact.can_communicate(approval_mode):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This contact has not been fully approved yet"
            )
        # The parents' per-child call permission, the same rule as Circle
        # calls: a contact for a sibling, a contact with calls switched off,
        # or outside the allowed hours is refused.
        await _require_child_call_permission(
            db, circle_contact, child, session_data.session_type
        )

        target_user_name = circle_contact.contact_name
        target_circle_contact_id = circle_contact.id

    # Call windows: calling the away parent only inside the agreed times.
    # Calling the parent the child is with is always allowed.
    is_goodnight = preset == PRESET_GOODNIGHT
    if is_goodnight and not target_user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Goodnight calls are with a parent.",
        )
    if target_user_id:
        await _enforce_call_window(
            db, family_file, child, target_user_id, for_child=True
        )
    goodnight_minutes = await _goodnight_minutes(db, family_file_id) if is_goodnight else None

    # Generate Daily.co room
    room_name = generate_room_name()

    # Create room via Daily.co API
    try:
        room_data = await daily_service.create_room(
            room_name=room_name,
            privacy="private",
            exp_minutes=(
                _goodnight_room_minutes(goodnight_minutes) if is_goodnight
                else settings.max_session_duration_minutes + 30
            ),
            max_participants=settings.max_participants_per_session,
            # Daily's in-room chat stays off on calls with a child; KidSpace
            # chat is our own ARIA-checked channel (allowed_features["chat"]).
            enable_chat=False,
            enable_recording=False if is_goodnight else settings.record_sessions,
        )
        room_url = room_data.get("url", f"https://{daily_service.domain}/{room_name}")
    except Exception as e:
        logger.error(f"Failed to create Daily.co room: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to create video room. Please try again later."
        )

    # Create session
    session = KidComsSession(
        family_file_id=family_file_id,
        child_id=current_child.child_id,
        circle_contact_id=target_circle_contact_id,  # Set if calling a circle contact
        session_type=session_data.session_type,
        title=f"Call from {child.display_name}",
        daily_room_name=room_name,
        daily_room_url=room_url,
        initiated_by_id=current_child.id,
        initiated_by_type=ParticipantType.CHILD.value,
        status=SessionStatus.WAITING.value,
        ringing_started_at=datetime.utcnow(),  # Track when the call started ringing
    )

    # Add child as first participant
    session.add_participant(
        participant_id=current_child.child_id,
        participant_type=ParticipantType.CHILD.value,
        name=child.display_name
    )

    # Add target as invited participant (parent or circle contact)
    if target_user_id:
        # Parent is the target
        session.add_participant(
            participant_id=target_user_id,
            participant_type=ParticipantType.PARENT.value,
            name=target_user_name
        )
    elif target_circle_contact_id:
        # Circle contact is the target
        session.add_participant(
            participant_id=target_circle_contact_id,
            participant_type=ParticipantType.CIRCLE_CONTACT.value,
            name=target_user_name
        )

    db.add(session)
    await db.commit()
    await db.refresh(session)

    if is_goodnight:
        await _attach_goodnight(
            db, session,
            parent_id=str(target_user_id),
            started_by_type=ParticipantType.CHILD.value,
            minutes=goodnight_minutes,
            content_kind=goodnight_content,
            content_id=goodnight_content_id,
        )
        await db.commit()

    # Generate Daily.co meeting token for the child
    try:
        token = await daily_service.create_meeting_token(
            room_name=session.daily_room_name,
            user_name=child.display_name,
            user_id=str(current_child.child_id),
            is_owner=False,  # Child is not owner
            # The token ejects at expiry: a Goodnight call ends for the child
            # when the timer and goodbye minute are over.
            exp_minutes=(
                _goodnight_room_minutes(goodnight_minutes) if is_goodnight
                else settings.max_session_duration_minutes
            ),
        )
    except Exception as e:
        logger.error(f"Failed to create meeting token: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to generate meeting token. Please try again."
        )

    # Send notification to target contact about incoming call
    try:
        child_name = child.display_name

        # Send push notification to target
        if target_user_id:
            await push_service.send_notification(
                db=db,
                user_id=str(target_user_id),
                title=f"Incoming KidComs Call",
                body=f"{child_name} is calling you",
                url=f"/kidcoms?session={session.id}",
                tag="kidcoms-call",
                data={
                    "session_id": str(session.id),
                    "child_id": str(current_child.child_id),
                    "caller_name": child_name
                }
            )

        # WS5: Broadcast incoming call via WebSocket for real-time updates
        await manager.broadcast_to_case({
            "type": "kidcoms_call_incoming",
            "family_file_id": family_file_id,
            "session_id": str(session.id),
            "child_id": str(current_child.child_id),
            "child_name": child_name,
            "caller_id": str(current_child.id),
            "caller_name": child_name,
            "session_type": session.session_type,
            "target_user_id": str(target_user_id) if target_user_id else None,
            "target_contact_id": str(target_circle_contact_id) if target_circle_contact_id else None,
            "timestamp": datetime.utcnow().isoformat()
        }, family_file_id)

    except Exception as e:
        logger.warning(f"Failed to send notification for child-initiated KidComs call: {e}")

    return KidComsJoinResponse(
        session_id=session.id,
        room_url=session.daily_room_url,
        token=token,
        participant_name=child.display_name,
        participant_type=ParticipantType.CHILD.value,
        allowed_features=(await get_or_create_settings(db, session.family_file_id)).allowed_features,
    )


@router.get(
    "/sessions/child/active",
    response_model=KidComsSessionListResponse,
    summary="Get active sessions for child",
    description="Get active/waiting sessions where the child is a participant."
)
async def get_child_active_sessions(
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get active sessions for a child to show incoming call notifications.
    Returns sessions where:
    - Child is a participant
    - Status is 'waiting' or 'active'
    """
    # Get sessions where child is participant
    result = await db.execute(
        select(KidComsSession)
        .where(
            and_(
                KidComsSession.child_id == current_child.child_id,
                KidComsSession.status.in_([
                    SessionStatus.WAITING.value,
                    SessionStatus.ACTIVE.value
                ])
            )
        )
        .order_by(KidComsSession.created_at.desc())
        .limit(10)
    )
    sessions = result.scalars().all()

    return KidComsSessionListResponse(
        items=[_session_to_response(s) for s in sessions],
        total=len(sessions),
    )


@router.post(
    "/sessions/child/{session_id}/join",
    response_model=KidComsJoinResponse,
    summary="Child joins session",
    description="Allow a child to join an existing session they're part of."
)
async def child_join_session(
    session_id: str,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db)
):
    """Join a KidComs session as a child and get a Daily.co token."""
    # Get session
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    # Verify child is part of this session
    if session.child_id != current_child.child_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a participant in this session"
        )

    if session.status not in [SessionStatus.WAITING.value, SessionStatus.ACTIVE.value]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot join session with status: {session.status}"
        )

    # Get child info for name
    child_result = await db.execute(
        select(Child).where(Child.id == current_child.child_id)
    )
    child = child_result.scalar_one_or_none()
    child_name = child.display_name if child else "Child"

    # Only mark session as active if:
    # 1. It's currently waiting AND
    # 2. The child joining is NOT the one who initiated the call
    # This keeps the session in WAITING status so the recipient can see the incoming call
    if session.status == SessionStatus.WAITING.value:
        child_id_str = str(current_child.child_id)
        # If child initiated the call, they're waiting for someone else - don't mark as active
        # If someone else initiated (parent/circle), child is answering - mark as active
        if session.initiated_by_id != child_id_str:
            session.start()
            await db.commit()

    # Goodnight: the timer starts when the child joins; the token ends with it.
    token_minutes = await _goodnight_token_minutes(db, session, 120)
    await db.commit()

    # Generate Daily.co meeting token
    try:
        token = await daily_service.create_meeting_token(
            room_name=session.daily_room_name,
            user_name=child_name,
            user_id=str(current_child.child_id),
            is_owner=False,  # Children are not owners
            exp_minutes=token_minutes,
        )
    except Exception as e:
        logger.error(f"Failed to create meeting token: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to generate meeting token. Please try again."
        )

    return KidComsJoinResponse(
        session_id=session.id,
        room_url=session.daily_room_url,
        token=token,
        participant_name=child_name,
        participant_type=ParticipantType.CHILD.value,
        allowed_features=(await get_or_create_settings(db, session.family_file_id)).allowed_features,
    )


# ============================================================
# Circle Contact Session Endpoints
# ============================================================

# POST /sessions/circle/create was removed. It opened a room for a Circle
# contact with no recording and no speech checks (and crashed on an undefined
# name before it got that far). Nothing in the app called it. Contacts start
# calls through POST /circle-calls/initiate, which is recorded and monitored.


# ============================================================
# Incoming Call Notification Endpoints
# ============================================================

@router.get(
    "/sessions/incoming/child",
    response_model=IncomingCallListResponse,
    summary="Get incoming calls for child",
    description="Poll for incoming calls. Returns waiting sessions where the child is the recipient."
)
async def get_incoming_calls_for_child(
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get incoming calls for a child.

    Returns sessions where:
    - Child is the target (child_id matches)
    - Status is 'waiting'
    - Call was initiated by a parent or circle contact (not by the child)
    """
    # Get waiting sessions for this child from parents or circle contacts
    result = await db.execute(
        select(KidComsSession)
        .where(
            and_(
                KidComsSession.child_id == current_child.child_id,
                KidComsSession.status == SessionStatus.WAITING.value,
                or_(
                    KidComsSession.initiated_by_type == ParticipantType.CIRCLE_CONTACT.value,
                    KidComsSession.initiated_by_type == ParticipantType.PARENT.value
                )
            )
        )
        .order_by(KidComsSession.created_at.desc())
    )
    sessions = result.scalars().all()

    # Check for timed-out calls (more than 3 minutes waiting - gives time to notice and respond)
    from datetime import datetime as dt, timedelta
    timeout_threshold = dt.utcnow() - timedelta(minutes=3)

    incoming_calls = []
    for session in sessions:
        # Use ringing_started_at if available, fall back to created_at
        ring_time = session.ringing_started_at or session.created_at

        # Mark as cancelled if timed out
        if ring_time and ring_time < timeout_threshold:
            session.status = SessionStatus.CANCELLED.value
            await db.commit()
            continue

        # Get caller info from session title and participants
        caller_name = session.title.replace("Call from ", "") if session.title else "Unknown Caller"
        caller_type = session.initiated_by_type  # "parent" or "circle_contact"

        # Get child info
        child_result = await db.execute(
            select(Child).where(Child.id == session.child_id)
        )
        child = child_result.scalar_one_or_none()

        incoming_calls.append(IncomingCallResponse(
            session_id=session.id,
            caller_name=caller_name,
            caller_type=caller_type,
            session_type=session.session_type,
            room_url=session.daily_room_url,
            started_ringing_at=ring_time,
            child_id=session.child_id,
            child_name=child.display_name if child else None,
            circle_contact_id=session.circle_contact_id,
            contact_name=caller_name,
        ))
    # Also check CircleCallSession (My Circle calls from contacts)
    circle_call_result = await db.execute(
        select(CircleCallSession)
        .where(
            and_(
                CircleCallSession.child_id == current_child.child_id,
                CircleCallSession.status == CircleCallStatus.RINGING.value,
                CircleCallSession.initiated_by_type == ParticipantType.CIRCLE_CONTACT.value
            )
        )
        .order_by(CircleCallSession.initiated_at.desc())
    )
    circle_sessions = circle_call_result.scalars().all()

    for session in circle_sessions:
        ring_time = session.initiated_at

        # Mark as missed if timed out
        if ring_time and ring_time < timeout_threshold:
            session.status = CircleCallStatus.MISSED.value
            await db.commit()
            continue

        # Get caller info
        contact_result = await db.execute(select(CircleContact).where(CircleContact.id == session.circle_contact_id))
        contact = contact_result.scalar_one_or_none()
        caller_name = contact.contact_name if contact else "Circle Contact"
        
        # Get child info for display
        child_result = await db.execute(select(Child).where(Child.id == session.child_id))
        child = child_result.scalar_one_or_none()

        incoming_calls.append(IncomingCallResponse(
            session_id=session.id,
            caller_name=caller_name,
            caller_type="circle_contact",
            session_type=f"{session.call_type}_call",
            room_url=session.daily_room_url,
            started_ringing_at=ring_time,
            is_circle_call=True,
            child_id=session.child_id,
            child_name=child.display_name if child else None,
            circle_contact_id=session.circle_contact_id,
            contact_name=caller_name,
        ))

    return IncomingCallListResponse(
        items=incoming_calls,
        total=len(incoming_calls)
    )


@router.get(
    "/sessions/incoming/circle",
    response_model=IncomingCallListResponse,
    summary="Get incoming calls for circle contact",
    description="Poll for incoming calls. Returns ringing sessions where the circle contact is the recipient."
)
async def get_incoming_calls_for_circle(
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get incoming calls for a circle contact.

    Returns sessions where:
    - Circle contact is invited
    - Status is 'ringing' or 'waiting'
    - Call was initiated by a child
    """
    # Get the circle contact
    contact_result = await db.execute(
        select(CircleContact).where(
            CircleContact.id == current_circle_user.circle_contact_id
        )
    )
    contact = contact_result.scalar_one_or_none()

    if not contact:
        return IncomingCallListResponse(items=[], total=0)

    # Get sessions where child is calling this circle contact
    # These would have been created by child and include this contact as participant
    result = await db.execute(
        select(KidComsSession)
        .where(
            and_(
                KidComsSession.family_file_id == contact.family_file_id,
                KidComsSession.status.in_([
                    SessionStatus.RINGING.value,
                    SessionStatus.WAITING.value
                ]),
                KidComsSession.initiated_by_type == ParticipantType.CHILD.value
            )
        )
        .order_by(KidComsSession.created_at.desc())
    )
    sessions = result.scalars().all()

    # Check for timed-out calls (more than 3 minutes ringing - gives time to notice and respond)
    from datetime import datetime as dt, timedelta
    timeout_threshold = dt.utcnow() - timedelta(minutes=3)

    incoming_calls = []
    for session in sessions:
        # Check if this contact is a participant
        participants = session.participants or []
        is_participant = any(
            p.get("id") == contact.id and p.get("type") == ParticipantType.CIRCLE_CONTACT.value
            for p in participants
        )

        if not is_participant:
            continue

        # Use ringing_started_at if available, fall back to created_at
        ring_time = session.ringing_started_at or session.created_at

        # Mark as missed if timed out
        if ring_time and ring_time < timeout_threshold:
            session.status = SessionStatus.MISSED.value
            await db.commit()
            continue

        # Get child info (the caller)
        child_result = await db.execute(
            select(Child).where(Child.id == session.child_id)
        )
        child = child_result.scalar_one_or_none()

        caller_name = child.display_name if child else "Unknown Caller"

        incoming_calls.append(IncomingCallResponse(
            session_id=session.id,
            caller_name=caller_name,
            caller_type="child",
            session_type=session.session_type,
            room_url=session.daily_room_url,
            started_ringing_at=session.ringing_started_at,
            child_id=session.child_id,
            child_name=caller_name,
            circle_contact_id=contact.id,
            contact_name=contact.contact_name,
        ))

    # Also check CircleCallSession (My Circle calls initiated by child)
    circle_call_result = await db.execute(
        select(CircleCallSession)
        .where(
            and_(
                CircleCallSession.circle_contact_id == contact.id,
                CircleCallSession.status == CircleCallStatus.RINGING.value,
                CircleCallSession.initiated_by_type == ParticipantType.CHILD.value
            )
        )
        .order_by(CircleCallSession.initiated_at.desc())
    )
    circle_sessions = circle_call_result.scalars().all()

    for session in circle_sessions:
        ring_time = session.initiated_at

        if ring_time and ring_time < timeout_threshold:
            session.status = CircleCallStatus.MISSED.value
            await db.commit()
            continue

        child_result = await db.execute(select(Child).where(Child.id == session.child_id))
        child = child_result.scalar_one_or_none()
        caller_name = child.display_name if child else "Child"

        incoming_calls.append(IncomingCallResponse(
            session_id=session.id,
            caller_name=caller_name,
            caller_type="child",
            session_type=f"{session.call_type}_call",
            room_url=session.daily_room_url,
            started_ringing_at=ring_time,
            is_circle_call=True,
            child_id=session.child_id,
            child_name=caller_name,
            circle_contact_id=contact.id,
            contact_name=contact.contact_name,
        ))

    return IncomingCallListResponse(
        items=incoming_calls,
        total=len(incoming_calls)
    )


@router.post(
    "/sessions/{session_id}/accept",
    response_model=KidComsJoinResponse,
    summary="Accept incoming call",
    description="Accept a ringing call and get the token to join."
)
async def accept_incoming_call(
    session_id: str,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Accept an incoming call as a child.

    - Changes session status from RINGING to ACTIVE
    - Returns join token for Daily.co room
    """
    # Get the session
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    # Verify child is the recipient
    if session.child_id != current_child.child_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not the recipient of this call"
        )

    # Check status
    if session.status not in [SessionStatus.RINGING.value, SessionStatus.WAITING.value]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot accept call with status: {session.status}"
        )

    # Get child info
    child_result = await db.execute(
        select(Child).where(Child.id == current_child.child_id)
    )
    child = child_result.scalar_one_or_none()
    child_name = child.display_name if child else "Child"

    # Update session status to ACTIVE
    session.start()  # This sets status to ACTIVE and started_at
    # Goodnight: the timer starts now; the child's token ends with it.
    token_minutes = await _goodnight_token_minutes(db, session, 120)
    await db.commit()

    # Generate Daily.co meeting token
    try:
        token = await daily_service.create_meeting_token(
            room_name=session.daily_room_name,
            user_name=child_name,
            user_id=str(current_child.child_id),
            is_owner=False,
            exp_minutes=token_minutes,
        )
    except Exception as e:
        logger.error(f"Failed to create meeting token: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to generate meeting token. Please try again."
        )

    return KidComsJoinResponse(
        session_id=session.id,
        room_url=session.daily_room_url,
        token=token,
        participant_name=child_name,
        participant_type=ParticipantType.CHILD.value,
        allowed_features=(await get_or_create_settings(db, session.family_file_id)).allowed_features,
    )


@router.post(
    "/sessions/{session_id}/reject",
    response_model=KidComsSessionResponse,
    summary="Reject incoming call",
    description="Reject a ringing call."
)
async def reject_incoming_call(
    session_id: str,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Reject an incoming call as a child.

    - Changes session status to REJECTED
    - Notifies the caller
    """
    # Get the session
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    # Verify child is the recipient
    if session.child_id != current_child.child_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not the recipient of this call"
        )

    # Check status
    if session.status not in [SessionStatus.RINGING.value, SessionStatus.WAITING.value]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot reject call with status: {session.status}"
        )

    # Update session status to REJECTED
    session.status = SessionStatus.REJECTED.value
    session.ended_at = datetime.utcnow()

    # Clean up Daily.co room
    try:
        await daily_service.delete_room(session.daily_room_name)
    except Exception as e:
        logger.warning(f"Failed to delete Daily.co room: {e}")

    await db.commit()
    await db.refresh(session)

    return _session_to_response(session)


@router.post(
    "/sessions/{session_id}/circle/accept",
    response_model=KidComsJoinResponse,
    summary="Accept incoming call as circle contact",
    description="Accept a ringing call from a child and get the token to join."
)
async def accept_incoming_call_as_circle(
    session_id: str,
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Accept an incoming call as a circle contact.

    - Changes session status from WAITING to ACTIVE
    - Returns join token for Daily.co room
    """
    # Get the session
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    # Get the circle contact
    contact_result = await db.execute(
        select(CircleContact).where(
            CircleContact.id == current_circle_user.circle_contact_id
        )
    )
    contact = contact_result.scalar_one_or_none()

    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Circle contact not found"
        )

    # Verify circle contact is a participant
    participants = session.participants or []
    is_participant = any(
        p.get("id") == contact.id and p.get("type") == ParticipantType.CIRCLE_CONTACT.value
        for p in participants
    )

    if not is_participant:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a participant in this call"
        )

    # COPPA: the child on the call must have verified parental consent.
    await require_child_consent(db, session.child_id)

    # Recording consent: checked before the call goes ACTIVE.
    await consent_service.require_consent(db, contact.id)

    # Check status
    if session.status not in [SessionStatus.RINGING.value, SessionStatus.WAITING.value]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot accept call with status: {session.status}"
        )

    # Speech checks for the contact start before they get a token (fail
    # closed): no monitor, no call. The watchdog mutes the contact and then
    # ends the call if their device doesn't send audio for checking.
    try:
        await call_monitor.start(
            db,
            policy="circle",
            family_file_id=session.family_file_id,
            room_name=session.daily_room_name,
            child_id=session.child_id,
            party_type="circle_contact",
            party_id=str(contact.id),
            daily_user_id=str(contact.id),
            kidcoms_session_id=session.id,
        )
    except Exception as e:
        logger.error(f"Could not start call monitoring for KidComs session {session.id}: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Safety checks aren't available right now, so this call can't start. Please try again soon.",
        )

    # Update session status to ACTIVE
    session.start()  # This sets status to ACTIVE and started_at
    await db.commit()

    # Generate Daily.co meeting token
    try:
        token = await daily_service.create_meeting_token(
            room_name=session.daily_room_name,
            user_name=contact.contact_name,
            user_id=str(contact.id),
            is_owner=False,
            exp_minutes=120,
            # No admin rights: a server-side mute can't be undone from the app.
            permissions={"hasPresence": True, "canSend": True, "canAdmin": []},
        )
    except Exception as e:
        logger.error(f"Failed to create meeting token: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to generate meeting token. Please try again."
        )

    return KidComsJoinResponse(
        session_id=session.id,
        room_url=session.daily_room_url,
        token=token,
        participant_name=contact.contact_name,
        participant_type=ParticipantType.CIRCLE_CONTACT.value,
    )


# ============================================================
# Live speech monitoring (the adult's own microphone relay)
# ============================================================

async def _monitor_context(db: AsyncSession, session_id: str, participant: dict):
    """Return (session, role, party_id) for someone on this KidComs call.

    role is "parent", "circle_contact" or "child"; party_id is the id their
    speech monitor is filed under (None for the child).
    """
    session = (
        await db.execute(select(KidComsSession).where(KidComsSession.id == session_id))
    ).scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    kind, who = participant.get("type"), participant.get("user")
    if kind == "parent":
        fam = (
            await db.execute(select(FamilyFile).where(FamilyFile.id == session.family_file_id))
        ).scalar_one_or_none()
        if fam and who.id in (fam.parent_a_id, fam.parent_b_id):
            return session, "parent", str(who.id)
    elif kind == "child" and str(who.child_id) == str(session.child_id):
        return session, "child", None
    elif (
        kind == "circle_contact"
        and session.circle_contact_id
        and str(who.circle_contact_id) == str(session.circle_contact_id)
    ):
        return session, "circle_contact", str(who.circle_contact_id)
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a participant in this session")


@router.post(
    "/sessions/{session_id}/monitor/audio",
    summary="Relay microphone audio for checking",
)
async def relay_monitor_audio(
    session_id: str,
    state: str = Form("audio", max_length=10),
    audio: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
    participant: dict = Depends(get_current_participant_user),
) -> dict:
    """An adult's device sends ~8s of its OWN microphone, or a heartbeat.

    state=audio a clip to check; state=silent the mic was on but quiet;
    state=muted the mic is off. The reply carries the action taken and the
    wording to show that adult. Children never call this.
    """
    session, role, party_id = await _monitor_context(db, session_id, participant)
    if role == "child":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only adults send audio for checking.")
    await require_child_consent(db, session.child_id)
    monitor = await call_monitor.monitor_for_party(db, party_id, kidcoms_session_id=session.id)
    if monitor is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This call isn't being monitored.")
    try:
        return await call_monitor.ingest_upload(db, monitor, state, audio)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Audio clip too large")


@router.post(
    "/sessions/{session_id}/monitor/acknowledge",
    summary="Acknowledge a pause",
)
async def acknowledge_monitor_pause(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    participant: dict = Depends(get_current_participant_user),
) -> dict:
    """A contact agrees to the call guidelines after being paused for what they said."""
    session, role, party_id = await _monitor_context(db, session_id, participant)
    monitor = (
        await call_monitor.monitor_for_party(db, party_id, kidcoms_session_id=session.id)
        if party_id else None
    )
    if monitor is None or monitor.status != "paused" or monitor.pause_kind != "violation":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="There is nothing to acknowledge.")
    await call_monitor.acknowledge(db, monitor)
    await db.commit()
    return call_monitor.status_payload(monitor)


@router.get(
    "/sessions/{session_id}/monitor/status",
    summary="Safety-check status for the call screen",
)
async def get_monitor_status(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    participant: dict = Depends(get_current_participant_user),
) -> dict:
    """What the call screen may say about safety checks right now.

    `protected` is true only while the server checked an adult's audio in the
    last 30 seconds. state "off" means this family has call monitoring turned
    off. A child's device gets the state and fixed, calm text only.
    """
    session, role, party_id = await _monitor_context(db, session_id, participant)
    monitors = await call_monitor.monitors_for_call(db, kidcoms_session_id=session.id, include_ended=True)

    # A supervised visit is checked by its own, stricter relay.
    from app.models.supervision import SupervisedSession

    supervised = (
        await db.execute(
            select(SupervisedSession).where(
                SupervisedSession.kidcoms_session_id == session.id,
                SupervisedSession.status != "ended",
            )
        )
    ).scalars().first()

    if supervised is not None:
        fresh = datetime.utcnow() - supervised.last_heartbeat_at <= call_monitor.FRESH_FOR
        if supervised.status == "paused":
            out: dict = {"state": "paused", "protected": False,
                         "child_text": call_monitor.CHILD_BREAK_TEXT}
        elif fresh and not supervised.analysis_failures:
            out = {"state": "active", "protected": True}
        else:
            out = {"state": "unavailable", "protected": False}
        out["policy"] = "supervised_visit"
    elif not monitors and not session.circle_contact_id and not await call_monitor.is_enabled_for_family(
        db, session.family_file_id
    ):
        out = {"state": "off", "protected": False}
    else:
        out = dict(call_monitor.combined_status(monitors))
    if role == "child":
        child_out = {k: out[k] for k in ("state", "protected", "child_text") if k in out}
        if supervised is None:
            child_out["listen_for"] = call_monitor.listen_for(monitors)
        return child_out
    mine = next(
        (m for m in reversed(monitors) if m.monitored_party_id == party_id and m.status != "ended"), None
    )
    if mine is not None:
        # This adult's own monitor decides what their screen shows and relays.
        out = dict(call_monitor.status_payload(mine))
        out["relay"] = call_monitor.relay_info(mine)
    return out


class _HeardIn(_HeardBase):
    user_id: str


@router.post(
    "/sessions/{session_id}/monitor/heard",
    summary="Child's device heard an adult speaking",
)
async def child_heard_adult(
    session_id: str,
    body: _HeardIn,
    db: AsyncSession = Depends(get_db),
    participant: dict = Depends(get_current_participant_user),
) -> dict:
    """The child's device heard speech-level audio from a monitored adult.

    A yes only: no audio, words or levels are sent. If that adult's device is
    saying its microphone is off or quiet at the same time, the server treats
    the safety checks as failing (see call_monitor.ingest).
    """
    session, role, _party = await _monitor_context(db, session_id, participant)
    if role != "child":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the child's device sends this")
    monitors = await call_monitor.monitors_for_call(db, kidcoms_session_id=session.id)
    known = await call_monitor.child_heard(db, monitors, body.user_id)
    await db.commit()
    return {"ok": known}


@router.get(
    "/sessions/{session_id}/monitor/report",
    summary="Safety record for a call (parents)",
)
async def get_monitor_report(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict:
    """Parents: flags, pauses and gaps for this call.

    A parent sees the full record for a Circle contact, and for themselves.
    For the other parent they see the summary (what kind of thing was flagged
    and when), not the words.
    """
    session = (
        await db.execute(select(KidComsSession).where(KidComsSession.id == session_id))
    ).scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    await get_family_file_with_access(db, session.family_file_id, current_user.id)
    monitors = await call_monitor.monitors_for_call(db, kidcoms_session_id=session.id, include_ended=True)
    records = []
    for m in monitors:
        record = await call_monitor.build_report(db, m)
        if m.monitored_party_type == "parent" and m.monitored_party_id != str(current_user.id):
            for flag in record["flags"]:
                flag["text"] = None
        records.append(record)
    return {"session_id": session.id, "monitored": bool(monitors), "records": records}


# ============================================================
# Message Endpoints
# ============================================================

@router.post(
    "/sessions/{session_id}/messages",
    status_code=status.HTTP_201_CREATED,
    response_model=KidComsMessageResponse,
    summary="Send message",
    description="Send a chat message in a session (analyzed by ARIA)."
)
async def send_message(
    session_id: str,
    message_data: KidComsMessageCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Send a message in a KidComs session.

    All messages are analyzed by ARIA for child safety before being delivered.
    """
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    await get_family_file_with_access(db, session.family_file_id, current_user.id)
    await require_child_consent(db, session.child_id)

    if session.status != SessionStatus.ACTIVE.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Can only send messages in active sessions"
        )

    # If this session is with a circle contact, keep enforcing access for the
    # life of the conversation — not just at session start. Blocking the contact
    # or messaging outside their allowed window freezes the thread.
    if session.circle_contact_id:
        contact_result = await db.execute(
            select(CircleContact).where(CircleContact.id == session.circle_contact_id)
        )
        contact = contact_result.scalar_one_or_none()
        if contact is not None and not contact.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This contact is blocked. Messaging is disabled.",
            )
        perm_result = await db.execute(
            select(CirclePermission).where(
                CirclePermission.circle_contact_id == session.circle_contact_id,
                CirclePermission.child_id == session.child_id,
            )
        )
        permission = perm_result.scalar_one_or_none()
        from app.services.my_circle import permission_open_now

        if permission is not None and not await permission_open_now(db, permission):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Messaging is outside the allowed time window for this contact.",
            )

    # Run ARIA analysis on the message
    from app.services.aria_child_chat import aria_child_chat_monitor

    aria_result = aria_child_chat_monitor.analyze_message(
        content=message_data.content,
        sender_type="parent",  # Messages from parent app
        sender_name=f"{current_user.first_name} {current_user.last_name}",
    )

    # Create message with ARIA analysis results
    message = KidComsMessage(
        session_id=session_id,
        sender_id=current_user.id,
        sender_type=ParticipantType.PARENT.value,
        sender_name=f"{current_user.first_name} {current_user.last_name}",
        content=message_data.content if not aria_result.should_hide else "[Message hidden by safety filter]",
        aria_analyzed=True,
        aria_flagged=aria_result.should_flag,
        aria_reason=aria_result.reason if aria_result.should_flag else None,
        aria_category=aria_result.category.value if aria_result.category else None,
        aria_score=aria_result.confidence_score,
    )

    # If message should be hidden, store original content separately for parent review
    if aria_result.should_hide:
        message.original_content = message_data.content

    db.add(message)

    # Update session stats
    session.total_messages += 1
    if aria_result.should_flag:
        session.flagged_messages += 1

        # Log for parent notification
        logger.warning(
            f"ARIA flagged message in session {session_id}: "
            f"category={aria_result.category}, reason={aria_result.reason}"
        )

    await db.commit()
    await db.refresh(message)

    # Track feature usage
    session.add_feature_used("chat")
    await db.commit()

    return KidComsMessageResponse.model_validate(message)


@router.get(
    "/sessions/{session_id}/messages",
    response_model=KidComsMessageListResponse,
    summary="Get messages",
    description="Get chat messages from a session."
)
async def get_messages(
    session_id: str,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get messages from a session."""
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    await get_family_file_with_access(db, session.family_file_id, current_user.id)

    # Get messages
    msg_query = select(KidComsMessage).where(
        KidComsMessage.session_id == session_id
    ).order_by(KidComsMessage.sent_at.asc())

    msg_result = await db.execute(msg_query.offset(offset).limit(limit))
    messages = msg_result.scalars().all()

    # Get counts
    total_result = await db.execute(
        select(KidComsMessage).where(KidComsMessage.session_id == session_id)
    )
    total = len(total_result.scalars().all())

    flagged_result = await db.execute(
        select(KidComsMessage).where(
            and_(
                KidComsMessage.session_id == session_id,
                KidComsMessage.aria_flagged == True
            )
        )
    )
    flagged_count = len(flagged_result.scalars().all())

    return KidComsMessageListResponse(
        items=[KidComsMessageResponse.model_validate(m) for m in messages],
        total=total,
        flagged_count=flagged_count,
    )


# ============================================================
# ARIA Chat Analysis
# ============================================================

@router.post(
    "/aria/analyze",
    response_model=ARIAChatAnalyzeResponse,
    summary="Analyze chat message",
    description="Analyze a chat message with ARIA for child safety."
)
async def analyze_chat_message(
    analyze_data: ARIAChatAnalyzeRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Analyze a chat message with ARIA for child safety.

    Returns safety assessment, flags concerning content, and optionally
    suggests rewrites or hides inappropriate messages.

    Categories monitored:
    - Inappropriate language
    - Personal information sharing
    - Stranger danger signals
    - Bullying
    - Mature content references
    - Emotional distress signals
    """
    from app.services.aria_child_chat import aria_child_chat_monitor

    # Run ARIA analysis
    result = aria_child_chat_monitor.analyze_message(
        content=analyze_data.content,
        sender_type=analyze_data.sender_type,
        sender_name=analyze_data.sender_name,
        context=analyze_data.context,
    )

    # Log flagged messages for parent review
    if result.should_flag:
        logger.info(
            f"ARIA flagged message: category={result.category}, "
            f"severity={result.severity}, sender={analyze_data.sender_name}"
        )

    return ARIAChatAnalyzeResponse(
        is_safe=result.is_safe,
        should_flag=result.should_flag,
        category=result.category.value if result.category else None,
        reason=result.reason,
        confidence_score=result.confidence_score,
        suggested_rewrite=result.suggested_rewrite,
        should_hide=result.should_hide,
        should_notify_parents=result.should_notify_parents,
    )


# ============================================================
# ARIA Sentiment Shield - Transcript Chunk Processing
# ============================================================

@router.post(
    "/sessions/{session_id}/transcript-chunk",
    response_model=KidComsTranscriptChunkResponse,
    summary="Process transcript chunk",
    description="Process a transcript chunk from Daily.co for ARIA Sentiment Shield analysis."
)
async def process_transcript_chunk(
    session_id: str,
    chunk_data: KidComsTranscriptChunkCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Process a transcript chunk from Daily.co transcription.

    This endpoint receives real-time transcription from Daily.co and runs
    ARIA Sentiment Shield analysis to detect harmful content in calls.

    For child safety, this monitors:
    - Inappropriate language
    - Concerning topics
    - Signs of manipulation or grooming
    - Hostile or threatening content

    Args:
        session_id: KidComs session ID
        chunk_data: Transcript chunk with speaker info and content

    Returns:
        Processing result, optionally with ARIA intervention

    Note:
        Requires a signed-in parent of the session's family. Daily.co does not
        deliver live transcript lines by webhook, so there is no unauthenticated
        caller; accepting anonymous chunks let anyone forge audit records and
        trigger interventions. Sensitivity comes from the family's KidComs
        settings, never from the client (a child call can't be set to "off").
    """
    # Get session
    result = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found"
        )

    family_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == session.family_file_id)
    )
    family_file = family_result.scalar_one_or_none()
    if not family_file or current_user.id not in (
        family_file.parent_a_id,
        family_file.parent_b_id,
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not a participant in this session",
        )
    await require_child_consent(db, session.child_id)

    # Sensitivity is server-controlled; child calls are always monitored.
    kidcoms_settings = await get_or_create_settings(db, session.family_file_id)
    strictness = (getattr(kidcoms_settings, "aria_call_strictness", None) or "strict").lower()
    sensitivity_level = "strict" if strictness == "strict" else "moderate"

    # Store the transcript chunk as a KidComs message for audit trail
    message = KidComsMessage(
        session_id=session_id,
        sender_id=chunk_data.speaker_id,
        sender_type=_determine_participant_type(session, chunk_data.speaker_id),
        sender_name=chunk_data.speaker_name,
        content=chunk_data.content,
        aria_analyzed=True,
    )
    db.add(message)
    await db.flush()  # Get the message ID

    # Run ARIA analysis using the call monitor
    try:
        # Create a lightweight chunk object matching the interface expected by ARIA
        from dataclasses import dataclass, field
        @dataclass
        class TranscriptChunkProxy:
            id: str
            session_id: str
            speaker_id: str
            speaker_name: str
            content: str
            confidence: float
            start_time: float
            end_time: float

        chunk_obj = TranscriptChunkProxy(
            id=str(message.id),
            session_id=session_id,
            speaker_id=chunk_data.speaker_id or "",
            speaker_name=chunk_data.speaker_name or "",
            content=chunk_data.content,
            confidence=chunk_data.confidence or 1.0,
            start_time=chunk_data.start_time or 0.0,
            end_time=chunk_data.end_time or 0.0,
        )

        flag = await aria_call_monitor.analyze_transcript_chunk_realtime(
            db=db,
            chunk=chunk_obj,
            sensitivity_level=sensitivity_level
        )

        # If flagged, handle intervention
        if flag and flag.intervention_needed:
            # Update message with flag info
            message.aria_flagged = True
            message.aria_category = flag.categories[0] if flag.categories else "unknown"
            message.aria_reason = flag.flagged_content
            message.aria_score = flag.toxicity_score

            # Get family file for parent notifications
            family_file_result = await db.execute(
                select(FamilyFile).where(FamilyFile.id == session.family_file_id)
            )
            family_file = family_file_result.scalar_one_or_none()

            # Build intervention data
            intervention_data = {
                "type": "aria_intervention",
                "session_id": session_id,
                "intervention_type": flag.intervention_type.value if flag.intervention_type else "warning",
                "warning_message": _get_child_safe_warning(flag),
                "severity": flag.severity.value if flag.severity else "low",
                "mute_speaker_id": chunk_data.speaker_id if flag.intervention_type and flag.intervention_type.value == "mute" else None,
                "mute_duration_seconds": flag.mute_duration_seconds,
                "flag_id": str(message.id),
            }

            # Broadcast to parents via WebSocket
            if family_file:
                for parent_id in [family_file.parent_a_id, family_file.parent_b_id]:
                    if parent_id:
                        await manager.send_personal_message(
                            message=intervention_data,
                            user_id=str(parent_id)
                        )

            # Update session flag count
            session.flagged_messages += 1

            await db.commit()

            logger.warning(
                f"ARIA intervention in KidComs session {session_id}: "
                f"type={flag.intervention_type.value if flag.intervention_type else 'warning'}, "
                f"speaker={chunk_data.speaker_id}"
            )

            return KidComsTranscriptChunkResponse(
                message="Transcript chunk processed with intervention",
                chunk_id=str(message.id),
                intervention=intervention_data
            )

    except Exception as e:
        logger.error(f"ARIA analysis failed for KidComs session {session_id}: {e}")
        capture_error(e)
        # Continue even if ARIA fails - don't block the call

    # Update session message count
    session.total_messages += 1
    await db.commit()

    return KidComsTranscriptChunkResponse(
        message="Transcript chunk processed successfully",
        chunk_id=str(message.id)
    )


def _determine_participant_type(session: KidComsSession, speaker_id: str) -> str:
    """Determine participant type from session participants."""
    if session.participants:
        for participant in session.participants:
            if participant.get("id") == speaker_id:
                return participant.get("type", ParticipantType.PARENT.value)
    return ParticipantType.PARENT.value


def _get_child_safe_warning(flag) -> str:
    """Get a child-appropriate warning message."""
    if flag.intervention_type and flag.intervention_type.value == "terminate":
        return "This call is being ended because of something that was said. A parent will be notified."
    elif flag.intervention_type and flag.intervention_type.value == "mute":
        return "Please be kind and respectful to each other."
    else:
        return "Remember to be kind and respectful in your conversation."


# ============================================================
# Summary/Dashboard Endpoints
# ============================================================

@router.get(
    "/summary/{family_file_id}",
    response_model=KidComsFamilySummary,
    summary="Get KidComs summary",
    description="Get KidComs activity summary for a family."
)
async def get_family_summary(
    family_file_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get KidComs activity summary for a family."""
    family_file = await get_family_file_with_access(
        db, family_file_id, current_user.id
    )
    settings = await get_or_create_settings(db, family_file_id)

    # Get children
    children_result = await db.execute(
        select(Child).where(Child.family_file_id == family_file_id)
    )
    children = children_result.scalars().all()

    # Get session counts
    sessions_result = await db.execute(
        select(KidComsSession).where(
            KidComsSession.family_file_id == family_file_id
        )
    )
    all_sessions = sessions_result.scalars().all()

    # Week threshold
    week_ago = datetime.utcnow() - timedelta(days=7)

    child_summaries = []
    feature_usage = {
        "video_call": 0,
        "theater": 0,
        "arcade": 0,
        "whiteboard": 0,
        "chat": 0,
    }

    for child in children:
        child_sessions = [s for s in all_sessions if s.child_id == child.id]
        child_sessions_week = [s for s in child_sessions if s.created_at >= week_ago]

        total_duration = sum(s.duration_seconds or 0 for s in child_sessions)
        total_messages = sum(s.total_messages for s in child_sessions)
        flagged_messages = sum(s.flagged_messages for s in child_sessions)

        # Get circle contacts count
        contacts_result = await db.execute(
            select(CircleContact).where(
                and_(
                    CircleContact.family_file_id == family_file_id,
                    or_(
                        CircleContact.child_id == child.id,
                        CircleContact.child_id.is_(None)
                    ),
                    CircleContact.is_active == True
                )
            )
        )
        contacts = contacts_result.scalars().all()

        last_session = child_sessions[0] if child_sessions else None

        # Calculate favorite contacts by session count
        contact_session_counts = {}
        for s in child_sessions:
            if s.circle_contact_id:
                contact_session_counts[s.circle_contact_id] = contact_session_counts.get(s.circle_contact_id, 0) + 1
        top_contacts = sorted(contact_session_counts.items(), key=lambda x: x[1], reverse=True)[:3]
        fav_contact_names = []
        for contact_id, _ in top_contacts:
            for c in contacts:
                if c.id == contact_id:
                    fav_contact_names.append(c.contact_name)
                    break

        # Determine last session partner
        last_session_partner = None
        if last_session and last_session.circle_contact_id:
            for c in contacts:
                if c.id == last_session.circle_contact_id:
                    last_session_partner = c.contact_name
                    break

        child_summaries.append(KidComsChildSummary(
            child_id=child.id,
            child_name=child.display_name,
            total_sessions=len(child_sessions),
            sessions_this_week=len(child_sessions_week),
            total_duration_minutes=total_duration // 60,
            circle_contacts_count=len(contacts),
            favorite_contacts=fav_contact_names,
            messages_sent=total_messages,
            messages_flagged=flagged_messages,
            last_session_at=last_session.created_at if last_session else None,
            last_session_with=last_session_partner,
        ))

    # Aggregate feature usage
    for session in all_sessions:
        if session.session_type in feature_usage:
            feature_usage[session.session_type] += 1
        for feature in (session.features_used or []):
            if feature in feature_usage:
                feature_usage[feature] += 1

    return KidComsFamilySummary(
        family_file_id=family_file_id,
        total_sessions=len(all_sessions),
        sessions_this_week=len([s for s in all_sessions if s.created_at >= week_ago]),
        children=child_summaries,
        feature_usage=feature_usage,
        is_within_availability=settings.is_within_availability(),
    )


@router.get(
    "/session-types",
    summary="Get session types",
    description="Get list of available session types."
)
async def get_session_types():
    """Get the list of session types."""
    return SESSION_TYPES


# ============================================================
# Helper Functions
# ============================================================

def _session_to_response(session: KidComsSession) -> KidComsSessionResponse:
    """Convert KidComsSession model to response schema."""
    participants = [
        SessionParticipant(
            id=p["id"],
            type=p["type"],
            name=p["name"],
            joined_at=p.get("joined_at")
        )
        for p in (session.participants or [])
    ]

    return KidComsSessionResponse(
        id=session.id,
        family_file_id=session.family_file_id,
        child_id=session.child_id,
        session_type=session.session_type,
        title=session.title,
        status=session.status,
        daily_room_name=session.daily_room_name,
        daily_room_url=session.daily_room_url,
        initiated_by_id=session.initiated_by_id,
        initiated_by_type=session.initiated_by_type,
        participants=participants,
        scheduled_for=session.scheduled_for,
        started_at=session.started_at,
        ended_at=session.ended_at,
        duration_seconds=session.duration_seconds,
        features_used=session.features_used or [],
        total_messages=session.total_messages,
        flagged_messages=session.flagged_messages,
        notes=session.notes,
        created_at=session.created_at,
        updated_at=session.updated_at,
    )


# =============================================================================
# Media Progress Persistence (cross-device sync)
# =============================================================================

@router.get(
    "/progress/{child_user_id}",
    summary="Get media progress for a child",
    description="Returns saved watch/reading progress for cross-device resume."
)
async def get_media_progress(
    child_user_id: str,
    db: AsyncSession = Depends(get_db),
    current_child: ChildUser = Depends(get_current_child_user),
):
    """Get all media progress records for this child."""
    if str(current_child.id) != child_user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    from app.models.kidcoms import KidComsSession
    # Return progress from completed/active theater sessions
    result = await db.execute(
        select(KidComsSession).where(
            and_(
                KidComsSession.child_id == current_child.child_id,
                KidComsSession.session_type.in_(["theater", "mixed"]),
            )
        ).order_by(KidComsSession.created_at.desc()).limit(50)
    )
    sessions = result.scalars().all()

    progress_items = []
    for s in sessions:
        if s.category_data and isinstance(s.category_data, dict):
            media_id = s.category_data.get("media_id")
            if media_id:
                progress_items.append({
                    "media_id": media_id,
                    "media_type": s.category_data.get("media_type", "video"),
                    "progress": s.category_data.get("progress", 0),
                    "current_position": s.category_data.get("current_position", 0),
                    "completed": s.category_data.get("completed", False),
                    "last_watched": s.updated_at.isoformat() if s.updated_at else None,
                })

    return {"progress": progress_items}


@router.post(
    "/progress/{child_user_id}",
    status_code=status.HTTP_200_OK,
    summary="Save media progress for a child",
    description="Persists watch/reading progress for cross-device resume."
)
async def save_media_progress(
    child_user_id: str,
    progress_data: dict = Body(...),
    db: AsyncSession = Depends(get_db),
    current_child: ChildUser = Depends(get_current_child_user),
):
    """Save media progress (video position, book page, completion status)."""
    if str(current_child.id) != child_user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    media_id = progress_data.get("media_id")
    if not media_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="media_id required")

    # Find or create a theater session for this media item
    from app.models.kidcoms import KidComsSession
    result = await db.execute(
        select(KidComsSession).where(
            and_(
                KidComsSession.child_id == current_child.child_id,
                KidComsSession.session_type == "theater",
                KidComsSession.category_data["media_id"].as_string() == media_id,
            )
        ).order_by(KidComsSession.created_at.desc()).limit(1)
    )
    session = result.scalar_one_or_none()

    category_data = {
        "media_id": media_id,
        "media_type": progress_data.get("media_type", "video"),
        "progress": progress_data.get("progress", 0),
        "current_position": progress_data.get("current_position", 0),
        "completed": progress_data.get("completed", False),
    }

    if session:
        session.category_data = category_data
    else:
        session = KidComsSession(
            family_file_id=current_child.family_file_id,
            child_id=current_child.child_id,
            session_type="theater",
            status="completed",
            category_data=category_data,
        )
        db.add(session)

    await db.commit()
    return {"saved": True, "media_id": media_id}


# === COPPA: CHILD DATA DELETION ===

from pydantic import BaseModel as _BaseModel  # noqa: E402


class ChildDataDeleteBody(_BaseModel):
    confirmation_token: str


@router.delete(
    "/children/{child_id}/data",
    summary="Delete child KidSpace data (COPPA compliance)",
    description=(
        "Deprecated: use DELETE /child-data/{child_id}. Removes every KidSpace "
        "record and file about the child (messages, calls, recordings, usage, "
        "chores, child login) through the same service; the child profile is "
        "kept. Needs a token from POST /child-data/{child_id}/deletion-token."
    ),
)
async def delete_child_kidspace_data(
    child_id: str,
    body: ChildDataDeleteBody,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """KidSpace-only deletion via services/child_data (scope="kidspace")."""
    from app.api.v1.endpoints import child_data as child_data_ep
    from app.core.config import settings as _settings
    from app.services import child_data as child_data_service

    child, fam = await child_data_ep.child_for_parent(db, child_id, current_user)
    if not child_data_service.check_deletion_token(
        body.confirmation_token, child.id, current_user.id, _settings.SECRET_KEY
    ):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="This confirmation has expired. Please start again.")
    report = await child_data_ep.run_deletion(db, child, fam, current_user, scope="kidspace")
    return {
        "status": "deleted",
        "child_id": child_id,
        "sessions_deleted": report["deleted"].get("kidcoms_sessions", 0),
        "report": report,
        "message": "All KidSpace data has been removed. The child profile is preserved for custody records.",
    }


# ──────────────────────────────────────────────────────────────────────────────
# Theater content validation
# ──────────────────────────────────────────────────────────────────────────────
# Watch Together plays titles from the KidSpace library only. A link (YouTube
# or any other address) is never allowed: the caller used to be able to pass
# `strict: false` or its own `override_video_ids` and approve any video.
# Playback of a library title goes through `POST /kidspace/playback/start`,
# which applies the child's age band, hidden titles and screen time.


@router.post(
    "/theater/validate-content",
    summary="Validate theater content (library titles only; links are refused)",
    description=(
        "Returns `{allowed, reason}`. Any content given as a URL is refused "
        "with reason `library_only`. Send a library title id to "
        "`POST /kidspace/playback/start` instead."
    ),
)
async def validate_theater_content(
    payload: dict = Body(...),
    current_user: User = Depends(get_current_user),
):
    content_type = (payload or {}).get("content_type") or ""
    url = (payload or {}).get("url") or ""

    if not content_type or not url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="content_type and url are required",
        )
    if content_type not in ("video", "pdf", "youtube"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="content_type must be video|pdf|youtube",
        )

    # Client-sent `strict` / `override_video_ids` are ignored on purpose.
    return {"allowed": False, "reason": "library_only"}


# ──────────────────────────────────────────────────────────────────────────────
# Theater audit log (Wave 2 B5)
# ──────────────────────────────────────────────────────────────────────────────
# Writes a server-side trail of Watch Together events so court exports and
# safety review have ground truth independent of the peer-to-peer Daily.co
# sendAppMessage channel. Any participant (parent, child, circle contact) may
# post an event — we verify they belong to the session before recording.

_THEATER_EVENT_ACTIONS = {
    "content_selected",  # presenter picked a video/pdf/youtube URL
    "play",
    "pause",
    "seek",
    "page",              # pdf page change
    "stop",
    "presenter_left",    # B6: presenter disconnected mid-session
    "participant_left",  # non-presenter left
}


@router.post(
    "/theater/audit",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Log a theater-mode sync event (Wave 2 B5)",
    description=(
        "Records a server-side audit entry for a Watch Together event. "
        "Callers must be a participant of the referenced session."
    ),
)
async def log_theater_event(
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from app.models.audit import AuditLog

    session_id = payload.get("session_id")
    action = payload.get("action")
    content_url = payload.get("content_url")
    content_title = payload.get("content_title")
    content_type = payload.get("content_type")
    current_time = payload.get("current_time")
    current_page = payload.get("current_page")
    is_playing = payload.get("is_playing")

    if not session_id or not action:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="session_id and action are required",
        )
    if action not in _THEATER_EVENT_ACTIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown theater action: {action}",
        )

    # Verify the caller is a participant on this session and it's a theater
    # or mixed-type session. Rejecting other session types stops abuse where
    # a parent tries to back-fill fake theater history on an unrelated call.
    session_row = await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )
    session = session_row.scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    if session.session_type not in ("theater", "mixed"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Theater audit is only allowed on theater/mixed sessions",
        )
    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, session.family_file_id, "watch_together")

    # Participant check: user must be parent of the family file OR the
    # circle contact referenced on the session. Children auth on a separate
    # token and call the child-audit path (out of scope for this endpoint).
    if session.family_file_id:
        ff_row = await db.execute(
            select(FamilyFile).where(FamilyFile.id == session.family_file_id)
        )
        ff = ff_row.scalar_one_or_none()
        if not ff:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family file missing")
        allowed_ids = {str(ff.parent_a_id), str(ff.parent_b_id)}
        if session.circle_contact_id:
            allowed_ids.add(str(session.circle_contact_id))
        if str(current_user.id) not in allowed_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not a participant of this session",
            )

    metadata = {
        "action": action,
        "content_type": content_type,
        "content_url": content_url,
        "content_title": content_title,
        "current_time": current_time,
        "current_page": current_page,
        "is_playing": is_playing,
    }
    # Strip Nones to keep the row compact.
    metadata = {k: v for k, v in metadata.items() if v is not None}

    entry = AuditLog(
        user_id=str(current_user.id),
        user_email=current_user.email,
        action=f"theater.{action}",
        resource_type="kidcoms_session",
        resource_id=str(session_id),
        case_id=str(session.family_file_id) if session.family_file_id else None,
        method="POST",
        endpoint="/api/v1/kidcoms/theater/audit",
        status="success",
        status_code=202,
        description=f"Theater event: {action}",
        extra_metadata=metadata,
    )
    db.add(entry)
    await db.commit()
    return {"logged": True, "action": action}
