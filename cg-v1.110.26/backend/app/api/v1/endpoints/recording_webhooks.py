"""
Daily.co Webhook Handlers for Recording Events.

Handles webhook events from Daily.co for:
- Recording started/stopped/completed
- Transcription events
- Copies recordings to Supabase Storage, then deletes them at Daily
"""

import logging
from typing import Dict, Any
from datetime import datetime

import httpx
from fastapi import APIRouter, Request, HTTPException, Depends, BackgroundTasks
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.recording import RecordingStatus
from app.services.daily_video import daily_service
from app.services.recording import recording_service
from app.utils.sentry_helpers import capture_error

logger = logging.getLogger(__name__)

router = APIRouter()


def daily_event_payload(event: Dict[str, Any]) -> Dict[str, Any]:
    """The event fields of a Daily webhook.

    Daily's envelope is {"version", "type", "id", "payload", "event_ts"}:
    the fields live under "payload", not "data".
    """
    data = event.get("payload")
    return data if isinstance(data, dict) else {}


@router.post("/daily/recording")
async def handle_daily_recording_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    """
    Handle Daily.co recording webhook events.

    Events handled:
    - recording.started: Recording has begun
    - recording.stopped: Recording has stopped (processing begins)
    - recording.ready-to-download: Recording is ready, download and store in Supabase
    - recording.error: Recording failed

    See: https://docs.daily.co/reference/rest-api/webhooks
    """
    # Get raw body for signature verification
    body = await request.body()

    # Daily verifies the endpoint when a webhook is created by POSTing
    # {"test": "test"} and requiring a 200 — this arrives unsigned, so it
    # must be answered before the signature check or webhooks can never be
    # registered. Real events are still signature-verified below.
    if body.strip() in (b'{"test":"test"}', b'{"test": "test"}'):
        logger.info("Daily.co webhook verification ping acknowledged")
        return {"status": "ok"}

    # Verify webhook signature
    if not recording_service.verify_daily_webhook_request(request.headers, body):
        logger.warning("Invalid Daily.co webhook signature")
        raise HTTPException(status_code=401, detail="Invalid signature")

    # Parse payload
    try:
        payload = await request.json()
    except Exception as e:
        logger.error(f"Failed to parse webhook payload: {e}")
        capture_error(e)
        raise HTTPException(status_code=400, detail="Invalid JSON payload")

    event_type = payload.get("type")
    event_data = daily_event_payload(payload)

    logger.info(f"Received Daily.co webhook: {event_type}")
    logger.debug(f"Webhook payload: {payload}")

    try:
        if event_type == "recording.started":
            await handle_recording_started(db, event_data)

        elif event_type == "recording.stopped":
            await handle_recording_stopped(db, event_data)

        elif event_type == "recording.ready-to-download":
            # Process download in background to not block webhook response
            background_tasks.add_task(
                download_and_store_recording,
                event_data
            )

        elif event_type == "recording.error":
            await handle_recording_error(db, event_data)

        else:
            logger.debug(f"Ignoring unhandled event type: {event_type}")

        return {"status": "ok"}

    except Exception as e:
        logger.error(f"Error processing webhook {event_type}: {e}")
        capture_error(e)
        # Return 200 to prevent retries for handled errors
        return {"status": "error", "message": "An error occurred while processing the webhook."}


async def handle_recording_started(db: AsyncSession, data: Dict[str, Any]):
    """Handle recording.started event."""
    daily_recording_id = data.get("recording_id")
    room_name = data.get("room_name")

    logger.info(f"Recording started: {daily_recording_id} for room {room_name}")

    # Find recording record by Daily recording ID
    recording = await recording_service.get_recording_by_daily_id(db, daily_recording_id)

    if not recording:
        logger.warning(
            f"No recording found for daily_recording_id {daily_recording_id}"
        )
        return

    # Update recording status
    recording.status = RecordingStatus.RECORDING.value
    recording.started_at = datetime.utcnow()

    await db.commit()


async def handle_recording_stopped(db: AsyncSession, data: Dict[str, Any]):
    """Handle recording.stopped event (processing begins)."""
    daily_recording_id = data.get("recording_id")

    logger.info(f"Recording stopped, processing: {daily_recording_id}")

    recording = await recording_service.get_recording_by_daily_id(db, daily_recording_id)
    if not recording:
        logger.warning(f"Recording not found for daily_id: {daily_recording_id}")
        return

    recording.status = RecordingStatus.PROCESSING.value
    recording.ended_at = datetime.utcnow()

    # Calculate duration
    if recording.started_at and recording.ended_at:
        duration = (recording.ended_at - recording.started_at).total_seconds()
        recording.duration_seconds = int(duration)

    await db.commit()


async def download_and_store_recording(data: Dict[str, Any]):
    """
    Download recording from Daily.co and store in Supabase Storage.

    This runs as a background task to not block the webhook response.
    """
    from app.core.database import AsyncSessionLocal
    from app.models.recording import RecordingType

    daily_recording_id = data.get("recording_id")
    duration = data.get("duration")
    room_name = data.get("room_name")

    logger.info(f"Downloading recording {daily_recording_id} from Daily.co")

    # recording.ready-to-download carries no link; ask Daily for a
    # short-lived one (GET /recordings/:id/access-link).
    from app.services.daily_video import daily_service
    download_url = await daily_service.get_recording_access_link(daily_recording_id)

    if not download_url:
        logger.error(f"No download URL for recording {daily_recording_id}")
        return

    async with AsyncSessionLocal() as db:
        try:
            # Find the recording record
            recording = await recording_service.get_recording_by_daily_id(
                db, daily_recording_id
            )

            if not recording:
                # A Circle call's safety recording lives on the call itself.
                if await _store_circle_recording(db, daily_recording_id, room_name):
                    return
                logger.warning(f"Recording not found for daily_id: {daily_recording_id}")
                return

            # Download the file from Daily.co
            async with httpx.AsyncClient(timeout=300.0) as client:
                response = await client.get(download_url)
                response.raise_for_status()
                file_content = response.content
                file_size = len(file_content)

            logger.info(
                f"Downloaded recording {daily_recording_id}: {file_size} bytes"
            )

            # Determine recording type
            recording_type = RecordingType(recording.recording_type)

            # Build storage path
            storage_path = recording_service.build_recording_path(
                family_file_id=recording.family_file_id,
                session_id=recording.kidcoms_session_id or recording.parent_call_session_id,
                recording_type=recording_type,
                filename=f"recording_{daily_recording_id}.mp4"
            )

            # Upload to Supabase Storage
            stored = await recording_service.upload_recording(
                family_file_id=recording.family_file_id,
                session_id=recording.kidcoms_session_id or recording.parent_call_session_id,
                recording_type=recording_type,
                file_content=file_content,
                content_type="video/mp4",
                filename=f"recording_{daily_recording_id}.mp4"
            )

            # Update recording as completed
            await recording_service.update_recording_completed(
                db,
                recording.id,
                storage_path=storage_path,
                duration_seconds=int(duration) if duration else None,
                file_size_bytes=file_size,
                file_hash=(stored or {}).get("file_hash"),
            )

            # Our copy is stored: Daily must not keep one.
            await daily_service.delete_recording(daily_recording_id)

            logger.info(
                f"Recording {recording.id} stored in Supabase: {storage_path}"
            )

        except httpx.HTTPError as e:
            logger.error(f"Failed to download recording {daily_recording_id}: {e}")
            capture_error(e)
            if recording:
                await recording_service.update_recording_failed(
                    db, recording.id, f"Download failed: {str(e)}"
                )

        except Exception as e:
            logger.error(f"Failed to process recording {daily_recording_id}: {e}")
            capture_error(e)
            if recording:
                await recording_service.update_recording_failed(
                    db, recording.id, f"Processing failed: {str(e)}"
                )


async def _store_circle_recording(db: AsyncSession, daily_recording_id: str, room_name: str) -> bool:
    """Copy a Circle call safety recording to Supabase and delete it at Daily."""
    from sqlalchemy import select

    from app.models.circle_call import CircleCallSession
    from app.services.recording import copy_circle_recording

    if not daily_recording_id:
        return False
    call = (await db.execute(
        select(CircleCallSession).where(CircleCallSession.daily_recording_id == daily_recording_id)
    )).scalars().first()
    if call is None and room_name:
        # Started before Daily told us its id: the newest flagged call in the room.
        call = (await db.execute(
            select(CircleCallSession).where(
                CircleCallSession.daily_room_name == room_name,
                CircleCallSession.daily_recording_id == "pending",
            ).order_by(CircleCallSession.initiated_at.desc())
        )).scalars().first()
        if call is not None:
            call.daily_recording_id = daily_recording_id
    if call is None:
        return False
    if await copy_circle_recording(db, call):
        logger.info(f"Stored circle call safety recording for session {call.id}")
    await db.commit()
    return True


async def handle_recording_error(db: AsyncSession, data: Dict[str, Any]):
    """Handle recording.error event."""
    daily_recording_id = data.get("recording_id")
    error = data.get("error_msg") or data.get("error") or "Unknown error"

    logger.error(f"Recording failed: {daily_recording_id} - {error}")

    recording = await recording_service.get_recording_by_daily_id(db, daily_recording_id)
    if not recording:
        logger.warning(f"Recording not found for daily_id: {daily_recording_id}")
        return

    await recording_service.update_recording_failed(db, recording.id, str(error))


@router.post("/daily/transcription")
async def handle_daily_transcription_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """
    Handle Daily.co transcription webhook events.

    Events handled:
    - transcription.started: Transcription has begun
    - transcription.message: Real-time transcription chunk
    - transcription.stopped: Transcription ended
    - transcription.error: Transcription failed
    """
    # Get raw body for signature verification
    body = await request.body()

    # Daily verifies the endpoint when a webhook is created by POSTing
    # {"test": "test"} and requiring a 200 — this arrives unsigned, so it
    # must be answered before the signature check or webhooks can never be
    # registered. Real events are still signature-verified below.
    if body.strip() in (b'{"test":"test"}', b'{"test": "test"}'):
        logger.info("Daily.co webhook verification ping acknowledged")
        return {"status": "ok"}

    # Verify webhook signature
    if not recording_service.verify_daily_webhook_request(request.headers, body):
        logger.warning("Invalid Daily.co webhook signature")
        raise HTTPException(status_code=401, detail="Invalid signature")

    # Parse payload
    try:
        payload = await request.json()
    except Exception as e:
        logger.error(f"Failed to parse webhook payload: {e}")
        capture_error(e)
        raise HTTPException(status_code=400, detail="Invalid JSON payload")

    event_type = payload.get("type")
    event_data = daily_event_payload(payload)

    logger.info(f"Received Daily.co transcription webhook: {event_type}")

    try:
        if event_type == "transcription.message":
            await handle_transcription_message(db, event_data)

        elif event_type == "transcription.started":
            logger.info(f"Transcription started for room: {event_data.get('room_name')}")

        elif event_type == "transcription.stopped":
            await handle_transcription_stopped(db, event_data)

        elif event_type == "transcription.error":
            logger.error(f"Transcription error: {event_data}")

        return {"status": "ok"}

    except Exception as e:
        logger.error(f"Error processing transcription webhook {event_type}: {e}")
        capture_error(e)
        return {"status": "error", "message": "An error occurred while processing the webhook."}


async def handle_transcription_message(db: AsyncSession, data: Dict[str, Any]):
    """
    Handle a real-time transcription line from Daily (accounts that have it).

    Feeds the same call monitor the microphone relay feeds, so there is one
    policy and one escalation path. The line is attributed to a monitored
    adult by their Daily participant id; the child's own words are skipped.
    Live moderation does not depend on this webhook: without it, the adult's
    device relays its microphone (see services/call_monitor.py).
    """
    room_name = data.get("room_name")
    participant_id = data.get("participant_id")
    text = (data.get("text") or "").strip()

    # Only process final transcripts (not interim)
    if not data.get("is_final", False) or not text or not room_name:
        return

    try:
        from app.services import call_monitor
        from app.services.daily_video import daily_service

        monitors = await call_monitor.active_for_room(db, room_name)
        if not monitors:
            return

        # Daily names the speaker by session id; monitors know the token user id.
        user_id = data.get("user_id")
        if not user_id and participant_id:
            present = await daily_service.present_session_ids(room_name)
            user_id = next((uid for uid, sid in present.items() if sid == participant_id), None)

        target = next((m for m in monitors if m.daily_user_id == str(user_id)), None) if user_id else None
        if target is None:
            if user_id or len(monitors) != 1:
                # A known participant who isn't monitored (the child), or we
                # can't tell which adult spoke.
                return
            target = monitors[0]

        result = await call_monitor.process_text(db, target, text, source="daily")
        await db.commit()
        logger.debug(f"Call monitor checked webhook transcript line in room {room_name}: {result.get('action')}")
    except Exception as e:
        logger.error(f"Call monitor webhook transcript check failed for room {room_name}: {e}")
        capture_error(e)


async def handle_transcription_stopped(db: AsyncSession, data: Dict[str, Any]):
    """Handle transcription stopped event."""
    room_name = data.get("room_name")

    logger.info(f"Transcription stopped for room: {room_name}")

    # Mark transcription as completed
    # The full transcript will be combined from all chunks
