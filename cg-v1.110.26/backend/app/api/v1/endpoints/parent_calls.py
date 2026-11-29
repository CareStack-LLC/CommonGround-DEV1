"""
Parent Call endpoints - Video/audio calling for parent-to-parent communication.

Provides:
- Call initiation and session management
- Daily.co integration with permanent rooms
- Real-time ARIA monitoring
- Transcript processing and analysis
- Court-ready call reports
"""

import logging
from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks, File, UploadFile, Form
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_
from pydantic import BaseModel, Field

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import User
from app.models.family_file import FamilyFile
from app.models.parent_call import (
    ParentCallSession,
    ParentCallRoom,
    CallTranscriptChunk,
    CallFlag,
    CallStatus,
)
from app.schemas.parent_call import (
    CallSessionCreate,
    CallSessionJoin,
    CallSessionJoinResponse,
    CallSessionResponse,
    TranscriptChunkCreate,
    CallReportResponse,
    CallARIAAnalysisResponse,
    CallFlagResponse,
    ARIASettingsUpdate,
)
from app.models.call_video_flag import CallViolationTracker
from app.services.parent_call import parent_call_service
from app.services.aria_call_monitor import aria_call_monitor
from app.services.aria_vision_monitor import aria_vision_monitor
from app.services.aria_violation_tracker import ARIAViolationTrackerService
from app.services.daily_video import daily_service
from app.services.whisper_transcription import whisper_service
from app.services.storage import storage_service, StorageBucket, build_recording_path
from app.core.config import settings
from app.core.websocket import manager

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)

router = APIRouter()

def _require_call_parent(session: "ParentCallSession", user: User) -> None:
    """Only the two parents on a call may submit monitoring data for it.

    These endpoints write audit records and trigger interventions, so an
    anonymous or outside caller must never reach them.
    """
    if user.id not in (session.parent_a_id, session.parent_b_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not a participant in this call",
        )


class VideoFrameIn(BaseModel):
    frame_b64: str = Field(..., max_length=2_000_000)
    participant_id: str = Field(..., max_length=200)
    frame_number: int = 0
    call_time_seconds: float = 0.0



@router.post("/", response_model=CallSessionJoinResponse)
async def initiate_call(
    call_create: CallSessionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Initiate a new parent-to-parent call.

    Creates a call session using the family file's permanent Daily.co room.
    Returns room URL and meeting token for the initiating parent.

    Args:
        call_create: Call session details (family_file_id, call_type)

    Returns:
        Room URL and token for joining

    Raises:
        404: Family file not found
        403: User not a parent in family file
    """
    # Verify family file access
    result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == call_create.family_file_id)
    )
    family_file = result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    # Verify user is a parent
    if current_user.id not in [family_file.parent_a_id, family_file.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be a parent in this family file to initiate calls"
        )

    # Check if parent B has joined (required for calling)
    if not family_file.parent_b_id or not family_file.parent_b_joined_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Both parents must join the family file before calling is enabled. Only messaging is available until both parents have joined."
        )

    # Validate call type
    if call_create.call_type not in ["video", "audio"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Call type must be 'video' or 'audio'"
        )

    # Tier-gate: voice and video calls require Plus or Complete
    from app.services.feature_gate import feature_gate
    if call_create.call_type == "video":
        if not feature_gate.has_feature(current_user, "parent_video_call"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Video calls require a Plus or Complete subscription. "
                       "Upgrade your plan to enable parent-to-parent video calling."
            )
    else:
        if not feature_gate.has_feature(current_user, "parent_voice_call"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Voice calls require a Plus or Complete subscription. "
                       "Upgrade your plan to enable parent-to-parent calling."
            )

    # Create call session with ARIA sensitivity settings
    try:
        session = await parent_call_service.create_call_session(
            db=db,
            family_file_id=call_create.family_file_id,
            initiator_id=current_user.id,
            call_type=call_create.call_type,
            aria_sensitivity_level=call_create.aria_sensitivity_level
        )
    except ValueError as e:
        # ValueError indicates configuration issue (e.g., missing API key)
        logger.error(f"Failed to create call session: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to create call session"
        )
    except Exception as e:
        logger.error(f"Failed to create call session: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create call session"
        )

    # Join the call (get token for initiator)
    try:
        join_data = await parent_call_service.join_call(
            db=db,
            session_id=session.id,
            user_id=current_user.id,
            user_name=current_user.profile.display_name if current_user.profile else current_user.email
        )
    except ValueError as e:
        # ValueError indicates configuration issue (e.g., missing API key)
        logger.error(f"Failed to join call: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to join call session"
        )
    except Exception as e:
        logger.error(f"Failed to join call: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to join call session"
        )

    # Broadcast call notification to other parent via WebSocket
    other_parent_id = family_file.parent_b_id if current_user.id == family_file.parent_a_id else family_file.parent_a_id
    if other_parent_id:
        # Convert UUID to string for WebSocket manager lookup
        other_parent_id_str = str(other_parent_id)
        caller_name = current_user.profile.display_name if current_user.profile else current_user.email
        notification_payload = {
            "type": "incoming_call",
            "session_id": str(session.id),
            "caller_id": str(current_user.id),
            "caller_name": caller_name,
            "call_type": call_create.call_type,
            "family_file_id": str(call_create.family_file_id),
        }
        logger.info(f"Sending incoming_call notification to {other_parent_id_str}: {notification_payload}")

        # Check if user is connected
        is_connected = other_parent_id_str in manager.active_connections
        logger.info(f"Other parent {other_parent_id_str} connected: {is_connected}, connections: {len(manager.active_connections.get(other_parent_id_str, set()))}")

        await manager.send_personal_message(
            message=notification_payload,
            user_id=other_parent_id_str
        )
        logger.info(f"Incoming call notification sent to {other_parent_id_str}")
    else:
        logger.warning(f"No other parent found to notify for family file {family_file.id}")

    logger.info(f"Call session {session.id} initiated by {current_user.id}")

    return join_data


@router.post("/{session_id}/join", response_model=CallSessionJoinResponse)
async def join_call(
    session_id: str,
    join_data: CallSessionJoin,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Join an existing call session.

    Second parent joins the call. Generates a meeting token and updates session status.

    Args:
        session_id: Call session ID
        join_data: Join details (user_name)

    Returns:
        Room URL and token for joining

    Raises:
        404: Session not found
        403: User not authorized to join
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    # Verify family file access
    ff_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == session.family_file_id)
    )
    family_file = ff_result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    # Verify user is a parent
    if current_user.id not in [family_file.parent_a_id, family_file.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be a parent in this family file to join calls"
        )

    # Join the call
    try:
        join_response = await parent_call_service.join_call(
            db=db,
            session_id=session_id,
            user_id=current_user.id,
            user_name=join_data.user_name
        )
    except ValueError as e:
        # ValueError indicates configuration issue (e.g., missing API key)
        logger.error(f"Failed to join call: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to join call session"
        )
    except Exception as e:
        logger.error(f"Failed to join call: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to join call session"
        )

    # Refresh session to get updated status
    await db.refresh(session)

    # If call just started (second parent joined), start recording and transcription
    if session.status == CallStatus.ACTIVE.value and session.recording_enabled:
        try:
            # Build webhook URL for transcript chunks
            api_url = getattr(settings, 'API_URL', 'http://localhost:8000')
            webhook_url = f"{api_url}/api/v1/parent-calls/{session_id}/transcript-chunk"

            # Start recording
            await daily_service.start_recording(
                room_name=session.daily_room_name,
                webhook_url=None  # Recording webhook handled separately
            )
            logger.info(f"Started recording for session {session_id}")

            # Start transcription
            await daily_service.start_transcription(
                room_name=session.daily_room_name,
                webhook_url=webhook_url
            )
            logger.info(f"Started transcription for session {session_id} (webhook: {webhook_url})")

        except Exception as e:
            logger.error(f"Failed to start recording/transcription for session {session_id}: {e}")
            capture_error(e)
            # Don't fail the join if recording/transcription fails

    logger.info(f"User {current_user.id} joined call session {session_id}")

    return join_response


@router.post("/{session_id}/decline")
async def decline_call(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Decline an incoming call.

    Notifies the caller via WebSocket that the call was declined and
    updates the session status.

    Args:
        session_id: Call session ID

    Returns:
        Success message

    Raises:
        404: Session not found
        403: User not authorized
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    # Verify user is the call recipient (not the initiator)
    ff_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == session.family_file_id)
    )
    family_file = ff_result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    # Verify user is a parent in this family file
    if current_user.id not in [family_file.parent_a_id, family_file.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a participant in this family file"
        )

    # Update session status
    from datetime import datetime, timezone
    session.status = CallStatus.ENDED.value
    session.ended_at = datetime.now(timezone.utc)
    await db.commit()

    # Notify the caller that the call was declined via WebSocket
    caller_id = str(session.parent_a_id)  # parent_a is always the initiator
    user_name = current_user.profile.display_name if current_user.profile else current_user.email

    decline_notification = {
        "type": "call_declined",
        "session_id": session_id,
        "declined_by_id": str(current_user.id),
        "declined_by_name": user_name,
    }

    logger.info(f"Sending call_declined notification to {caller_id}: {decline_notification}")

    await manager.send_personal_message(
        message=decline_notification,
        user_id=caller_id
    )

    logger.info(f"Call session {session_id} declined by {current_user.id}")

    return {
        "message": "Call declined successfully",
        "session_id": session_id
    }


@router.patch("/{session_id}/aria-settings")
async def update_aria_settings(
    session_id: str,
    settings: ARIASettingsUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Update ARIA sensitivity settings for a call session.

    Allows parents to adjust ARIA sensitivity during or before a call.

    Args:
        session_id: Call session ID
        settings: New ARIA sensitivity settings

    Returns:
        Updated session info

    Raises:
        404: Session not found
        403: User not authorized
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    # Verify user is a participant
    if current_user.id not in [session.parent_a_id, session.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a participant in this call"
        )

    # Update sensitivity settings
    session.aria_sensitivity_level = settings.sensitivity_level

    # Update threshold based on level
    threshold_map = {
        "strict": 0.3,
        "moderate": 0.5,
        "relaxed": 0.7,
        "off": 1.0,
    }
    session.aria_sensitivity_threshold = threshold_map.get(settings.sensitivity_level, 0.5)

    await db.commit()
    await db.refresh(session)

    logger.info(f"ARIA settings updated for session {session_id}: level={settings.sensitivity_level}")

    # Notify both parents of the settings change
    for parent_id in [session.parent_a_id, session.parent_b_id]:
        if parent_id:
            await manager.send_personal_message(
                message={
                    "type": "aria_settings_updated",
                    "session_id": session_id,
                    "sensitivity_level": session.aria_sensitivity_level,
                    "updated_by": current_user.id,
                },
                user_id=parent_id
            )

    return {
        "message": "ARIA settings updated successfully",
        "session_id": session_id,
        "aria_sensitivity_level": session.aria_sensitivity_level,
        "aria_sensitivity_threshold": session.aria_sensitivity_threshold,
    }


@router.post("/{session_id}/end")
async def end_call(
    session_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    End a call session.

    Marks the call as ended and triggers post-call analysis in the background.

    Args:
        session_id: Call session ID

    Returns:
        Success message

    Raises:
        404: Session not found
        403: User not authorized
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    # Verify user is a participant
    if current_user.id not in [session.parent_a_id, session.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a participant in this call"
        )

    # Stop recording and transcription
    if session.recording_enabled:
        try:
            await daily_service.stop_recording(session.daily_room_name)
            await daily_service.stop_transcription(session.daily_room_name)
            logger.info(f"Stopped recording and transcription for session {session_id}")
        except Exception as e:
            logger.error(f"Failed to stop recording/transcription: {e}")
            capture_error(e)

    # End the call
    try:
        updated_session = await parent_call_service.end_call(
            db=db,
            session_id=session_id,
            terminated_by_aria=False,
            termination_reason=None
        )
    except Exception as e:
        logger.error(f"Failed to end call: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to end call session"
        )

    # Schedule post-call processing in background
    background_tasks.add_task(
        _process_post_call_complete,
        session_id=session_id,
        room_name=session.daily_room_name,
        family_file_id=session.family_file_id
    )

    logger.info(f"Call session {session_id} ended by {current_user.id}")

    return {
        "message": "Call ended successfully",
        "session_id": session_id,
        "duration_seconds": updated_session.duration_seconds
    }


@router.post("/{session_id}/transcript-chunk")
async def process_transcript_chunk(
    session_id: str,
    chunk_data: TranscriptChunkCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Process transcript chunk from Daily.co webhook.

    Stores chunk and runs real-time ARIA analysis for severe violations.
    Broadcasts warnings via WebSocket if intervention needed.

    Args:
        session_id: Call session ID
        chunk_data: Transcript chunk data from Daily.co

    Returns:
        Processing result

    Note:
        Requires one of the call's parents. Daily.co does not send live
        transcript lines by webhook, so there is no unauthenticated caller.
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    _require_call_parent(session, current_user)

    # Store transcript chunk
    try:
        chunk = await parent_call_service.process_transcript_chunk(
            db=db,
            session_id=session_id,
            speaker_id=chunk_data.speaker_id,
            speaker_name=chunk_data.speaker_name,
            content=chunk_data.content,
            confidence=chunk_data.confidence,
            start_time=chunk_data.start_time,
            end_time=chunk_data.end_time
        )
    except Exception as e:
        logger.error(f"Failed to store transcript chunk: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to process transcript chunk"
        )

    # Real-time ARIA analysis (if enabled and not set to 'off')
    if session.aria_active and session.aria_sensitivity_level != "off":
        try:
            flag = await aria_call_monitor.analyze_transcript_chunk_realtime(
                db=db,
                chunk=chunk,
                sensitivity_level=session.aria_sensitivity_level
            )

            # If violation detected, handle intervention
            if flag and flag.intervention_needed:
                intervention_data = await aria_call_monitor.handle_severe_violation(
                    db=db,
                    session=session,
                    flag=flag,
                    chunk=chunk
                )

                # Broadcast intervention via WebSocket to both parents
                for parent_id in [session.parent_a_id, session.parent_b_id]:
                    if parent_id:
                        await manager.send_personal_message(
                            message=intervention_data,
                            user_id=parent_id
                        )

                logger.warning(
                    f"ARIA intervention in session {session_id}: "
                    f"type={flag.intervention_type.value if flag.intervention_type else 'none'}, "
                    f"speaker={flag.speaker_id}, "
                    f"mute={flag.mute_duration_seconds}s"
                )

                return {
                    "message": "Transcript chunk processed with intervention",
                    "chunk_id": chunk.id,
                    "intervention": intervention_data
                }

        except Exception as e:
            logger.error(f"ARIA analysis failed: {e}")
            capture_error(e)
            # Continue even if ARIA fails

    return {
        "message": "Transcript chunk processed successfully",
        "chunk_id": chunk.id
    }


@router.post("/{session_id}/audio-chunk")
async def process_audio_chunk(
    session_id: str,
    audio: UploadFile = File(...),
    speaker_id: str = Form(...),
    speaker_name: str = Form(...),
    chunk_index: int = Form(0),
    start_time: float = Form(0.0),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Process audio chunk using OpenAI Whisper for transcription.

    This endpoint:
    1. Receives audio data from the frontend
    2. Transcribes it using OpenAI Whisper
    3. Runs ARIA analysis on the transcription
    4. Returns/broadcasts interventions if needed

    Args:
        session_id: Call session ID
        audio: Audio file (webm, mp3, wav, etc.)
        speaker_id: ID of the speaker
        speaker_name: Name of the speaker
        chunk_index: Index of this chunk in the stream
        start_time: Start time in seconds from call start

    Returns:
        Transcription result and any ARIA interventions
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    _require_call_parent(session, current_user)
    # The recorder only captures its own microphone, so the speaker is the caller.
    speaker_id = current_user.id

    # Read audio data
    try:
        audio_data = await audio.read()
        logger.info(f"Received audio chunk: {len(audio_data)} bytes, format: {audio.content_type}")
    except Exception as e:
        logger.error(f"Failed to read audio data: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid audio data"
        )

    # Determine audio format from content type
    content_type = audio.content_type or "audio/webm"
    format_map = {
        "audio/webm": "webm",
        "audio/mp4": "mp4",
        "audio/mpeg": "mp3",
        "audio/mp3": "mp3",
        "audio/wav": "wav",
        "audio/ogg": "ogg",
    }
    audio_format = format_map.get(content_type, "webm")

    # Transcribe with Whisper
    transcription = await whisper_service.transcribe_audio_stream(
        audio_data=audio_data,
        session_id=session_id,
        speaker_id=speaker_id,
        chunk_index=chunk_index,
        audio_format=audio_format
    )

    # If no speech detected, return early
    if not transcription.get("has_speech"):
        return {
            "message": "No speech detected",
            "transcription": None,
            "intervention": None
        }

    logger.info(f"Whisper transcribed: '{transcription.get('content', '')[:50]}...'")

    # Store transcript chunk
    chunk = None
    try:
        # Estimate end time based on typical speech rate
        content = transcription.get("content", "")
        estimated_duration = len(content.split()) * 0.4  # ~0.4s per word average
        end_time = start_time + estimated_duration

        chunk = await parent_call_service.process_transcript_chunk(
            db=db,
            session_id=session_id,
            speaker_id=speaker_id,
            speaker_name=speaker_name,
            content=content,
            confidence=transcription.get("confidence", 0.9),
            start_time=start_time,
            end_time=end_time
        )
    except Exception as e:
        logger.error(f"Failed to store transcript chunk: {e}")
        capture_error(e)
        # Continue even if storage fails - we still want to analyze

    # Real-time ARIA analysis (if enabled and chunk was stored)
    intervention_data = None
    if session.aria_active and session.aria_sensitivity_level != "off" and chunk:
        try:
            flag = await aria_call_monitor.analyze_transcript_chunk_realtime(
                db=db,
                chunk=chunk,
                sensitivity_level=session.aria_sensitivity_level
            )

            # If violation detected, handle intervention
            if flag and flag.intervention_needed:
                intervention_data = await aria_call_monitor.handle_severe_violation(
                    db=db,
                    session=session,
                    flag=flag,
                    chunk=chunk
                )

                # Broadcast intervention via WebSocket to both parents
                for parent_id in [session.parent_a_id, session.parent_b_id]:
                    if parent_id:
                        await manager.send_personal_message(
                            message=intervention_data,
                            user_id=parent_id
                        )

                logger.warning(
                    f"ARIA intervention in session {session_id}: "
                    f"type={flag.intervention_type.value if flag.intervention_type else 'none'}, "
                    f"speaker={flag.speaker_id}"
                )

        except Exception as e:
            logger.error(f"ARIA analysis failed: {e}")
            capture_error(e)
            # Continue even if ARIA fails

    return {
        "message": "Audio chunk processed successfully",
        "transcription": {
            "text": transcription.get("content", ""),
            "confidence": transcription.get("confidence", 0.0),
            "chunk_index": chunk_index,
        },
        "intervention": intervention_data
    }


@router.post("/{session_id}/upload-recording")
async def upload_recording(
    session_id: str,
    recording: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Upload a client-side recorded call.

    Stores the recording in Supabase storage and updates the session with the URL.

    Args:
        session_id: Call session ID
        recording: Audio/video recording file

    Returns:
        Recording URL
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    # Verify user is a participant
    if current_user.id not in [session.parent_a_id, session.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a participant in this call"
        )

    # Read recording data
    try:
        recording_data = await recording.read()
        logger.info(f"Received recording: {len(recording_data)} bytes")
    except Exception as e:
        logger.error(f"Failed to read recording: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid recording data"
        )

    # Determine content type
    content_type = recording.content_type or "audio/webm"

    # Build storage path
    storage_path = build_recording_path(
        family_file_id=str(session.family_file_id),
        session_id=session_id,
        filename=f"recording-{session_id}.webm"
    )

    # Upload to Supabase storage
    try:
        recording_url = await storage_service.upload_file(
            bucket=StorageBucket.CALL_RECORDINGS,
            path=storage_path,
            file_content=recording_data,
            content_type=content_type,
            upsert=True
        )

        # Update session with recording URL
        session.recording_url = recording_url
        session.recording_storage_path = storage_path
        await db.commit()

        logger.info(f"Recording uploaded for session {session_id}: {recording_url}")

        return {
            "message": "Recording uploaded successfully",
            "session_id": session_id,
            "recording_url": recording_url
        }

    except Exception as e:
        logger.error(f"Failed to upload recording: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to upload recording"
        )


@router.get("/{session_id}/transcript")
async def get_full_transcript(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get the full transcript for a call session.

    Combines all transcript chunks into a single formatted transcript.

    Args:
        session_id: Call session ID

    Returns:
        Full transcript with speaker names and timestamps
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    # Verify family file access
    ff_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == session.family_file_id)
    )
    family_file = ff_result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    # Verify user is a parent
    if current_user.id not in [family_file.parent_a_id, family_file.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have access to this transcript"
        )

    # Get all transcript chunks ordered by time
    chunks_result = await db.execute(
        select(CallTranscriptChunk)
        .where(CallTranscriptChunk.session_id == session_id)
        .order_by(CallTranscriptChunk.start_time)
    )
    chunks = list(chunks_result.scalars().all())

    # Format transcript
    transcript_lines = []
    for chunk in chunks:
        timestamp = f"{int(chunk.start_time // 60):02d}:{int(chunk.start_time % 60):02d}"
        transcript_lines.append({
            "timestamp": timestamp,
            "start_time": chunk.start_time,
            "speaker_name": chunk.speaker_name,
            "content": chunk.content,
            "confidence": chunk.confidence,
            "flagged": chunk.flagged,
        })

    # Build full text transcript
    full_text = "\n".join([
        f"[{line['timestamp']}] {line['speaker_name']}: {line['content']}"
        for line in transcript_lines
    ])

    return {
        "session_id": session_id,
        "family_file_id": str(session.family_file_id),
        "call_started": session.started_at.isoformat() if session.started_at else None,
        "call_ended": session.ended_at.isoformat() if session.ended_at else None,
        "duration_seconds": session.duration_seconds,
        "chunk_count": len(chunks),
        "transcript_lines": transcript_lines,
        "full_text": full_text,
        "recording_url": session.recording_url,
    }


@router.get("/family-file/{family_file_id}/history", response_model=List[CallSessionResponse])
async def get_call_history(
    family_file_id: str,
    limit: int = 50,
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get call history for a family file.

    Args:
        family_file_id: Family file ID
        limit: Max sessions to return
        offset: Pagination offset

    Returns:
        List of call sessions

    Raises:
        404: Family file not found
        403: User not authorized
    """
    # Verify family file access
    result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == family_file_id)
    )
    family_file = result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    # Verify user is a parent
    if current_user.id not in [family_file.parent_a_id, family_file.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be a parent in this family file to view call history"
        )

    # Get call history
    sessions = await parent_call_service.get_family_call_history(
        db=db,
        family_file_id=family_file_id,
        limit=limit,
        offset=offset
    )

    return sessions


@router.get("/{session_id}/report", response_model=CallReportResponse)
async def get_call_report(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get comprehensive court-ready report for a call.

    Includes full ARIA analysis, violation timeline, and recommendations.

    Args:
        session_id: Call session ID

    Returns:
        Call report

    Raises:
        404: Session not found
        403: User not authorized
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    # Verify family file access
    ff_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == session.family_file_id)
    )
    family_file = ff_result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    # Verify user is a parent or has approved legal professional access
    is_parent = current_user.id in [family_file.parent_a_id, family_file.parent_b_id]
    if not is_parent:
        from app.models.professional import ProfessionalAccessRequest
        from sqlalchemy import and_
        pro_result = await db.execute(
            select(ProfessionalAccessRequest).where(
                and_(
                    ProfessionalAccessRequest.family_file_id == family_file.id,
                    ProfessionalAccessRequest.professional_user_id == current_user.id,
                    ProfessionalAccessRequest.status == "approved",
                )
            )
        )
        if not pro_result.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You don't have access to this call report"
            )

    # Generate report
    try:
        report = await aria_call_monitor.analyze_full_call_transcript(
            db=db,
            session_id=session_id
        )
    except Exception as e:
        logger.error(f"Failed to generate call report: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate call report"
        )

    return report


@router.get("/{session_id}/aria-analysis", response_model=CallARIAAnalysisResponse)
async def get_aria_analysis(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get ARIA analysis summary for a call.

    Args:
        session_id: Call session ID

    Returns:
        ARIA analysis summary

    Raises:
        404: Session not found
        403: User not authorized
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    # Verify family file access
    ff_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == session.family_file_id)
    )
    family_file = ff_result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    # Verify user is a parent
    if current_user.id not in [family_file.parent_a_id, family_file.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have access to this ARIA analysis"
        )

    # Get all flags for this session
    flags_result = await db.execute(
        select(CallFlag)
        .where(CallFlag.session_id == session_id)
        .order_by(CallFlag.flagged_at)
    )
    flags = list(flags_result.scalars().all())

    # Calculate overall score
    overall_score = sum(f.toxicity_score for f in flags) / len(flags) if flags else 0.0

    # Generate recommendations based on flags
    recommendations = []
    if session.aria_terminated_call:
        recommendations.append("CRITICAL: Call was terminated by ARIA due to severe violations.")
    if session.aria_intervention_count > 5:
        recommendations.append("High intervention count indicates significant communication issues.")
    if overall_score > 0.7:
        recommendations.append("Overall toxicity level is severe. Consider mediation or communication training.")

    return {
        "session_id": session_id,
        "aria_active": session.aria_active,
        "intervention_count": session.aria_intervention_count,
        "call_terminated": session.aria_terminated_call,
        "flags": flags,
        "overall_score": overall_score,
        "recommendations": recommendations
    }


@router.post("/{session_id}/video-frame")
async def analyze_video_frame(
    session_id: str,
    body: VideoFrameIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Receive and analyze a video frame from a parent call.

    Runs Claude Vision analysis on the frame. If a violation is detected,
    creates a VideoFrameAnalysis record and updates the violation tracker.
    Broadcasts WebSocket intervention to both parents.

    Args:
        session_id: Call session ID
        frame_b64: Base64-encoded JPEG frame data
        participant_id: ID of the participant in the frame
        frame_number: Sequential frame number
        call_time_seconds: Seconds since call start

    Returns:
        Analysis result and any intervention details
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    _require_call_parent(session, current_user)

    frame_b64 = body.frame_b64
    participant_id = body.participant_id
    frame_number = body.frame_number
    call_time_seconds = body.call_time_seconds

    if not session.aria_active:
        return {"message": "ARIA monitoring disabled", "flagged": False}

    # Run vision analysis
    try:
        frame_result = await aria_vision_monitor.analyze_frame(
            frame_b64=frame_b64,
            participant_id=participant_id,
            call_type="parent",
        )
    except Exception as e:
        logger.error(f"Vision analysis failed: {e}")
        capture_error(e)
        return {"message": "Vision analysis failed", "flagged": False}

    # Create frame analysis record
    try:
        frame_analysis = await aria_vision_monitor.create_frame_analysis_record(
            db=db,
            frame_b64=frame_b64,
            result=frame_result,
            participant_id=participant_id,
            frame_number=frame_number,
            call_time_seconds=call_time_seconds,
            session_id=session_id,
        )
    except Exception as e:
        logger.error(f"Failed to create frame analysis record: {e}")
        capture_error(e)
        return {"message": "Failed to store analysis", "flagged": False}

    # If flagged, handle violation through tracker
    if frame_result.is_flagged:
        # Store flagged frame as evidence
        try:
            ff_result = await db.execute(
                select(FamilyFile).where(FamilyFile.id == session.family_file_id)
            )
            family_file = ff_result.scalar_one_or_none()
            if family_file:
                await aria_vision_monitor.store_flagged_frame(
                    db=db,
                    frame_b64=frame_b64,
                    frame_analysis=frame_analysis,
                    family_file_id=str(family_file.id),
                )
        except Exception as e:
            logger.error(f"Failed to store flagged frame: {e}")
            capture_error(e)

        # Handle through call monitor's video violation handler
        try:
            intervention_data = await aria_call_monitor.handle_video_violation(
                db=db,
                session=session,
                frame_analysis=frame_analysis,
            )

            # Broadcast to both parents
            for parent_id in [session.parent_a_id, session.parent_b_id]:
                if parent_id:
                    await manager.send_personal_message(
                        message=intervention_data,
                        user_id=str(parent_id)
                    )

            await db.commit()

            return {
                "message": "Frame analyzed - violation detected",
                "flagged": True,
                "intervention": intervention_data,
            }

        except Exception as e:
            logger.error(f"Failed to handle video violation: {e}")
            capture_error(e)
            await db.commit()
            return {"message": "Frame flagged but intervention failed", "flagged": True}

    await db.commit()
    return {"message": "Frame analyzed - no violation", "flagged": False}


@router.post("/{session_id}/acknowledge-violation/{flag_id}")
async def acknowledge_violation(
    session_id: str,
    flag_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Acknowledge a violation to clear the mute state.

    The muted participant must acknowledge the warning before being unmuted.
    Validates that the requesting user is the muted participant.

    Args:
        session_id: Call session ID
        flag_id: ID of the CallFlag to acknowledge

    Returns:
        Success message with unmute confirmation
    """
    # Get session
    result = await db.execute(
        select(ParentCallSession).where(ParentCallSession.id == session_id)
    )
    session = result.scalar_one_or_none()

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Call session not found"
        )

    # Verify user is a participant
    if current_user.id not in [session.parent_a_id, session.parent_b_id]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a participant in this call"
        )

    # Get the flag
    flag_result = await db.execute(
        select(CallFlag).where(CallFlag.id == flag_id)
    )
    flag = flag_result.scalar_one_or_none()

    if not flag:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Flag not found"
        )

    # Get violation tracker for this participant
    violation_tracker = ARIAViolationTrackerService()
    tracker = await violation_tracker.get_or_create_tracker(
        db=db,
        participant_id=str(current_user.id),
        session_id=session_id,
    )

    # Acknowledge the violation
    success = await violation_tracker.acknowledge_violation(
        db=db,
        tracker=tracker,
        flag_id=flag_id,
    )

    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not acknowledge violation - flag mismatch or call terminated"
        )

    # Update the flag
    flag.acknowledged = True
    flag.acknowledged_at = datetime.utcnow()
    await db.commit()

    # Broadcast unmute event to both parents
    unmute_event = {
        "type": "aria_unmute",
        "session_id": session_id,
        "flag_id": flag_id,
        "participant_id": str(current_user.id),
        "message": "Violation acknowledged. Microphone unmuted.",
    }

    for parent_id in [session.parent_a_id, session.parent_b_id]:
        if parent_id:
            await manager.send_personal_message(
                message=unmute_event,
                user_id=str(parent_id)
            )

    return {
        "message": "Violation acknowledged - you have been unmuted",
        "flag_id": flag_id,
        "strike_number": tracker.total_violation_count,
    }


# Background task helpers

async def _process_post_call_complete(
    session_id: str,
    room_name: str,
    family_file_id: str
):
    """
    Background task to process post-call work:
    1. Download and store recording
    2. Run full ARIA analysis
    3. Update session with recording URL

    Args:
        session_id: Call session ID
        room_name: Daily.co room name
        family_file_id: Family file ID
    """
    from app.core.database import get_db_context
    import asyncio

    async with get_db_context() as db:
        # Wait for recording to be ready (Daily.co processes recordings)
        await asyncio.sleep(30)  # Give Daily.co time to process

        # Download recording
        recording_url = None
        try:
            recordings = await daily_service.get_recordings(room_name)
            if recordings:
                # Get the most recent recording
                latest = max(recordings, key=lambda r: r.get('created_at', ''))
                recording_download_url = latest.get('download_link')

                if recording_download_url:
                    # Download recording
                    import httpx
                    async with httpx.AsyncClient() as client:
                        response = await client.get(recording_download_url, timeout=120.0)
                        if response.status_code == 200:
                            recording_content = response.content

                            # Upload to storage
                            storage_path = build_recording_path(
                                family_file_id=family_file_id,
                                session_id=session_id,
                                filename=f"recording-{session_id}.mp4"
                            )

                            recording_url = await storage_service.upload_file(
                                bucket=StorageBucket.CALL_RECORDINGS,
                                path=storage_path,
                                file_content=recording_content,
                                content_type="video/mp4",
                                upsert=True
                            )

                            logger.info(f"Uploaded recording for session {session_id}")

            # Update session with recording URL
            result = await db.execute(
                select(ParentCallSession).where(ParentCallSession.id == session_id)
            )
            session = result.scalar_one_or_none()
            if session and recording_url:
                session.recording_url = recording_url
                await db.commit()

        except Exception as e:
            logger.error(f"Failed to download/store recording for session {session_id}: {e}")
            capture_error(e)

        # Run ARIA analysis
        try:
            report = await aria_call_monitor.analyze_full_call_transcript(
                db=db,
                session_id=session_id
            )
            logger.info(f"Post-call ARIA analysis completed for session {session_id}")
        except Exception as e:
            logger.error(f"Post-call ARIA analysis failed for session {session_id}: {e}")
            capture_error(e)
