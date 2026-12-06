"""
Recording Service - Manages video call recordings and transcriptions.

Handles:
- Supabase Storage for recording files
- Recording lifecycle management
- Transcription processing
- Signed URL generation for playback
"""

import base64
import binascii
import hashlib
import hmac
import logging
from datetime import datetime, timedelta
from typing import Optional, Dict, Any, List

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.recording import (
    Recording,
    Transcription,
    TranscriptionChunk,
    RecordingStatus,
    RecordingType,
    TranscriptionStatus,
)
from app.services.storage import (
    storage_service,
    StorageBucket,
    build_recording_path,
)

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)


class RecordingService:
    """Service for managing recordings with Supabase Storage."""

    def __init__(self):
        """Initialize the recording service."""
        self.bucket = StorageBucket.CALL_RECORDINGS
        self.storage = storage_service

    def build_recording_path(
        self,
        family_file_id: str,
        session_id: str,
        recording_type: RecordingType,
        filename: str = "recording.mp4"
    ) -> str:
        """
        Build storage path for a recording.

        Format: {family_file_id}/{type}/{session_id}/{filename}
        """
        type_folder = recording_type.value  # "kidcoms" or "parent_call"
        return f"{family_file_id}/{type_folder}/{session_id}/{filename}"

    async def upload_recording(
        self,
        family_file_id: str,
        session_id: str,
        recording_type: RecordingType,
        file_content: bytes,
        content_type: str = "video/mp4",
        filename: str = "recording.mp4"
    ) -> Dict[str, Any]:
        """
        Upload a recording file to Supabase Storage with integrity hash.

        Computes SHA-256 hash of file content for court-admissible
        chain of custody verification.

        Args:
            family_file_id: Family file ID
            session_id: Session ID
            recording_type: Type of recording
            file_content: Raw file bytes
            content_type: MIME type
            filename: Filename

        Returns:
            Dict with url, path, file_hash, and file_size
        """
        # Compute SHA-256 hash for integrity verification
        file_hash = hashlib.sha256(file_content).hexdigest()
        file_size = len(file_content)

        path = self.build_recording_path(
            family_file_id, session_id, recording_type, filename
        )

        url = await self.storage.upload_file(
            bucket=self.bucket,
            path=path,
            file_content=file_content,
            content_type=content_type,
        )

        logger.info(
            f"Uploaded recording to {self.bucket}/{path} "
            f"(hash: {file_hash[:16]}..., size: {file_size})"
        )

        return {
            "url": url,
            "path": path,
            "file_hash": file_hash,
            "file_size": file_size,
        }

    async def create_recording(
        self,
        db: AsyncSession,
        family_file_id: str,
        daily_room_name: str,
        recording_type: RecordingType,
        session_id: str,
        daily_recording_id: Optional[str] = None,
    ) -> Recording:
        """
        Create a new recording record in pending state.

        Args:
            db: Database session
            family_file_id: Family file ID
            daily_room_name: Daily.co room name
            recording_type: Type of recording (kidcoms or parent_call)
            session_id: Session ID (kidcoms_session_id or parent_call_session_id)
            daily_recording_id: Daily.co recording ID (if known)

        Returns:
            Created Recording object
        """
        recording = Recording(
            family_file_id=family_file_id,
            daily_room_name=daily_room_name,
            recording_type=recording_type.value,
            daily_recording_id=daily_recording_id,
            status=RecordingStatus.PENDING.value,
        )

        # Set the appropriate session relationship
        if recording_type == RecordingType.KIDCOMS:
            recording.kidcoms_session_id = session_id
        else:
            recording.parent_call_session_id = session_id

        db.add(recording)
        await db.commit()
        await db.refresh(recording)

        logger.info(
            f"Created recording {recording.id} for {recording_type.value} "
            f"session {session_id}"
        )

        return recording

    async def get_recording(
        self,
        db: AsyncSession,
        recording_id: str
    ) -> Optional[Recording]:
        """Get a recording by ID."""
        result = await db.execute(
            select(Recording).where(Recording.id == recording_id)
        )
        return result.scalar_one_or_none()

    async def get_recording_by_daily_id(
        self,
        db: AsyncSession,
        daily_recording_id: str
    ) -> Optional[Recording]:
        """Get a recording by Daily.co recording ID."""
        result = await db.execute(
            select(Recording).where(Recording.daily_recording_id == daily_recording_id)
        )
        return result.scalar_one_or_none()

    async def get_session_recording(
        self,
        db: AsyncSession,
        session_id: str,
        recording_type: RecordingType
    ) -> Optional[Recording]:
        """Get recording for a specific session."""
        if recording_type == RecordingType.KIDCOMS:
            result = await db.execute(
                select(Recording).where(Recording.kidcoms_session_id == session_id)
            )
        else:
            result = await db.execute(
                select(Recording).where(Recording.parent_call_session_id == session_id)
            )
        return result.scalar_one_or_none()

    async def update_recording_started(
        self,
        db: AsyncSession,
        recording_id: str,
        daily_recording_id: str
    ) -> Recording:
        """Mark recording as started."""
        recording = await self.get_recording(db, recording_id)
        if not recording:
            raise ValueError(f"Recording {recording_id} not found")

        recording.daily_recording_id = daily_recording_id
        recording.mark_recording()

        await db.commit()
        await db.refresh(recording)

        logger.info(f"Recording {recording_id} started (daily_id: {daily_recording_id})")
        return recording

    async def update_recording_completed(
        self,
        db: AsyncSession,
        recording_id: str,
        storage_path: str,
        duration_seconds: Optional[int] = None,
        file_size_bytes: Optional[int] = None,
        file_hash: Optional[str] = None,
    ) -> Recording:
        """
        Mark recording as completed with Supabase Storage location.

        Args:
            db: Database session
            recording_id: Recording ID
            storage_path: Path in Supabase Storage
            duration_seconds: Duration of recording
            file_size_bytes: Size of recording file
            file_hash: SHA-256 hash for integrity verification
        """
        recording = await self.get_recording(db, recording_id)
        if not recording:
            raise ValueError(f"Recording {recording_id} not found")

        # Store Supabase bucket/path instead of S3
        recording.mark_completed(
            s3_bucket=self.bucket,  # Using s3_bucket field for Supabase bucket
            s3_key=storage_path,    # Using s3_key field for storage path
            s3_region="supabase",   # Marker to indicate Supabase storage
            duration_seconds=duration_seconds,
            file_size_bytes=file_size_bytes,
            file_hash=file_hash,    # Store integrity hash
        )

        # Retention: a call with a child is kept 30 days (12 months when
        # safety-flagged); parent-to-parent call records keep 7 years.
        if recording.recording_type == RecordingType.KIDCOMS.value:
            recording.retain_until = kidcoms_retain_until(recording)
        else:
            recording.retain_until = datetime.utcnow() + timedelta(days=2555)

        await db.commit()
        await db.refresh(recording)

        logger.info(
            f"Recording {recording_id} completed: supabase://{self.bucket}/{storage_path} "
            f"(hash: {file_hash[:16] if file_hash else 'none'}...)"
        )
        return recording

    async def update_recording_failed(
        self,
        db: AsyncSession,
        recording_id: str,
        error_message: str
    ) -> Recording:
        """Mark recording as failed."""
        recording = await self.get_recording(db, recording_id)
        if not recording:
            raise ValueError(f"Recording {recording_id} not found")

        recording.mark_failed(error_message)

        await db.commit()
        await db.refresh(recording)

        logger.error(f"Recording {recording_id} failed: {error_message}")
        return recording

    async def generate_signed_url(
        self,
        db: AsyncSession,
        recording_id: str,
        expires_in: int = 3600
    ) -> Optional[str]:
        """
        Generate a signed URL for recording playback using Supabase Storage.

        Args:
            db: Database session
            recording_id: Recording ID
            expires_in: URL expiration time in seconds (default 1 hour)

        Returns:
            Signed URL or None if recording not available
        """
        recording = await self.get_recording(db, recording_id)
        if not recording or not recording.is_available:
            return None

        if not recording.s3_bucket or not recording.s3_key:
            return None

        try:
            # Use Supabase Storage signed URL
            url = await self.storage.get_signed_url(
                bucket=recording.s3_bucket,
                path=recording.s3_key,
                expires_in=expires_in
            )

            if url:
                # Cache the URL
                recording.download_url = url
                recording.download_url_expires_at = datetime.utcnow() + timedelta(seconds=expires_in)
                await db.commit()

            return url

        except Exception as e:
            logger.error(f"Failed to generate signed URL for {recording_id}: {e}")
            capture_error(e)
            return None

    async def delete_recording_file(
        self,
        db: AsyncSession,
        recording_id: str
    ) -> bool:
        """
        Delete recording file from Supabase Storage.

        Args:
            db: Database session
            recording_id: Recording ID

        Returns:
            True if deleted successfully
        """
        recording = await self.get_recording(db, recording_id)
        if not recording or not recording.s3_key:
            return False

        try:
            success = await self.storage.delete_file(
                bucket=recording.s3_bucket,
                path=recording.s3_key
            )

            if success:
                recording.status = RecordingStatus.DELETED.value
                await db.commit()
                logger.info(f"Deleted recording file for {recording_id}")

            return success

        except Exception as e:
            logger.error(f"Failed to delete recording file for {recording_id}: {e}")
            capture_error(e)
            return False

    async def get_family_recordings(
        self,
        db: AsyncSession,
        family_file_id: str,
        recording_type: Optional[RecordingType] = None,
        limit: int = 50,
        offset: int = 0
    ) -> List[Recording]:
        """Get recordings for a family file."""
        query = select(Recording).where(
            Recording.family_file_id == family_file_id,
            Recording.status == RecordingStatus.COMPLETED.value
        ).order_by(Recording.started_at.desc())

        if recording_type:
            query = query.where(Recording.recording_type == recording_type.value)

        query = query.limit(limit).offset(offset)

        result = await db.execute(query)
        return list(result.scalars().all())

    # =========================================================================
    # Transcription Management
    # =========================================================================

    async def create_transcription(
        self,
        db: AsyncSession,
        recording_id: str,
        language: str = "en"
    ) -> Transcription:
        """Create a transcription record for a recording."""
        transcription = Transcription(
            recording_id=recording_id,
            language=language,
            status=TranscriptionStatus.PENDING.value,
        )

        db.add(transcription)
        await db.commit()
        await db.refresh(transcription)

        return transcription

    async def add_transcription_chunk(
        self,
        db: AsyncSession,
        transcription_id: str,
        content: str,
        start_time: float,
        end_time: float,
        speaker_id: Optional[str] = None,
        speaker_name: Optional[str] = None,
        speaker_label: Optional[str] = None,
        confidence: Optional[float] = None,
    ) -> TranscriptionChunk:
        """Add a chunk to a transcription (from real-time transcription)."""
        chunk = TranscriptionChunk(
            transcription_id=transcription_id,
            content=content,
            start_time=start_time,
            end_time=end_time,
            speaker_id=speaker_id,
            speaker_name=speaker_name,
            speaker_label=speaker_label,
            confidence=confidence,
        )

        db.add(chunk)
        await db.commit()
        await db.refresh(chunk)

        return chunk

    async def complete_transcription(
        self,
        db: AsyncSession,
        transcription_id: str,
        full_text: Optional[str] = None,
        word_count: Optional[int] = None,
        speaker_count: Optional[int] = None,
    ) -> Transcription:
        """Mark transcription as completed."""
        result = await db.execute(
            select(Transcription).where(Transcription.id == transcription_id)
        )
        transcription = result.scalar_one_or_none()

        if not transcription:
            raise ValueError(f"Transcription {transcription_id} not found")

        transcription.status = TranscriptionStatus.COMPLETED.value
        transcription.completed_at = datetime.utcnow()
        transcription.full_text = full_text
        transcription.word_count = word_count
        transcription.speaker_count = speaker_count

        await db.commit()
        await db.refresh(transcription)

        return transcription

    async def upload_transcription_file(
        self,
        family_file_id: str,
        session_id: str,
        recording_type: RecordingType,
        content: str,
    ) -> str:
        """
        Upload transcription text file to Supabase Storage.

        Args:
            family_file_id: Family file ID
            session_id: Session ID
            recording_type: Type of recording
            content: Transcription text content

        Returns:
            Signed URL for the uploaded file
        """
        path = self.build_recording_path(
            family_file_id, session_id, recording_type, "transcription.txt"
        )

        url = await self.storage.upload_file(
            bucket=self.bucket,
            path=path,
            file_content=content.encode('utf-8'),
            content_type="text/plain",
        )

        logger.info(f"Uploaded transcription to {self.bucket}/{path}")
        return url

    # =========================================================================
    # Integrity Verification
    # =========================================================================

    async def download_and_verify(
        self,
        db: AsyncSession,
        recording_id: str
    ) -> Dict[str, Any]:
        """
        Download a recording and verify its integrity.

        Used to verify that the stored file has not been modified.

        Args:
            db: Database session
            recording_id: Recording ID

        Returns:
            Dict with verification status and details
        """
        recording = await self.get_recording(db, recording_id)
        if not recording or not recording.is_available:
            return {
                "verified": False,
                "status": "unavailable",
                "message": "Recording not available",
            }

        if not recording.file_hash:
            return {
                "verified": False,
                "status": "no_hash",
                "message": "Recording was created before integrity tracking",
            }

        try:
            # Download file content
            file_content = await self.storage.download_file(
                bucket=recording.s3_bucket,
                path=recording.s3_key
            )

            # Compute hash
            computed_hash = hashlib.sha256(file_content).hexdigest()

            # Verify
            is_valid = recording.verify_integrity(computed_hash)
            await db.commit()

            return {
                "verified": is_valid,
                "status": "verified" if is_valid else "failed",
                "stored_hash": recording.file_hash,
                "computed_hash": computed_hash,
                "file_size": len(file_content),
                "expected_size": recording.file_size_bytes,
                "message": "File integrity verified" if is_valid else "Hash mismatch - file may be corrupted",
            }

        except Exception as e:
            logger.error(f"Failed to verify recording {recording_id}: {e}")
            capture_error(e)
            return {
                "verified": False,
                "status": "error",
                "message": str(e),
            }

    def compute_file_hash(self, file_content: bytes) -> str:
        """Compute SHA-256 hash of file content."""
        return hashlib.sha256(file_content).hexdigest()

    # =========================================================================
    # Webhook Signature Verification
    # =========================================================================

    def verify_daily_webhook_signature(
        self,
        payload: bytes,
        signature: str,
        timestamp: str,
    ) -> bool:
        """Verify a Daily.co webhook.

        Daily sends `X-Webhook-Signature` and `X-Webhook-Timestamp`. The
        signature is base64(HMAC-SHA256(key, f"{timestamp}.{body}")), where
        key is the webhook's `hmac` secret base64-decoded to bytes.
        Fails closed: no secret, no headers or a bad secret means rejected.
        """
        secret = settings.DAILY_WEBHOOK_SECRET
        if not secret:
            logger.error("DAILY_WEBHOOK_SECRET not configured - rejecting webhook (fail closed)")
            return False
        if not signature or not timestamp:
            return False
        try:
            key = base64.b64decode(secret, validate=True)
        except (binascii.Error, ValueError):
            logger.error("DAILY_WEBHOOK_SECRET is not valid base64 - rejecting webhook")
            return False

        signed = timestamp.encode() + b"." + payload
        expected = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()
        return hmac.compare_digest(signature.strip(), expected)

    def verify_daily_webhook_request(self, headers: Any, body: bytes) -> bool:
        """`verify_daily_webhook_signature` from a request's headers."""
        return self.verify_daily_webhook_signature(
            body,
            headers.get("x-webhook-signature", ""),
            headers.get("x-webhook-timestamp", ""),
        )


# Global service instance
recording_service = RecordingService()


# ---------------------------------------------------------------------------
# Recordings of calls with a child: only when needed
# ---------------------------------------------------------------------------
#
# Calls with a child are NOT recorded by default. A Daily cloud recording is
# started only when
#   * the live call monitor flags something at warn level or above
#     (services/call_monitor.process_text -> start_safety_recording), or
#   * a court-ordered supervision profile requires it (court_requires_recording).
# The recording is marked safety_flagged with the reason, copied to Supabase
# when Daily has it ready, then deleted at Daily. Retention: 30 days, 12 months
# when safety-flagged, longer only under legal hold (services/retention.py).


def _daily():
    from app.services.daily_video import daily_service

    return daily_service


def _recording_id(result: Any) -> Optional[str]:
    if not isinstance(result, dict):
        return None
    for key in ("recordingId", "recording_id", "id"):
        if result.get(key):
            return str(result[key])
    return None


async def court_requires_recording(
    db: AsyncSession, family_file_id: str, party_id: Optional[str]
) -> bool:
    """True when an active court-ordered supervision profile covers this adult."""
    if not party_id:
        return False
    from app.models.supervision import SupervisionProfile

    row = (await db.execute(
        select(SupervisionProfile.id).where(
            SupervisionProfile.family_file_id == str(family_file_id),
            SupervisionProfile.supervised_parent_id == str(party_id),
            SupervisionProfile.source == "court_order",
            SupervisionProfile.status == "active",
        ).limit(1)
    )).first()
    return row is not None


async def start_safety_recording(
    db: AsyncSession,
    *,
    reason: str,
    circle_call_session_id: Optional[str] = None,
    kidcoms_session_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Start (once) a Daily cloud recording of a call with a child.

    Never raises: a recording that could not start is reported back and
    written to the call's monitor record, and the call goes on. Does not
    commit; the caller's transaction does.
    """
    reason = (reason or "safety flag")[:500]
    try:
        if circle_call_session_id:
            return await _start_circle(db, circle_call_session_id, reason)
        if kidcoms_session_id:
            return await _start_kidcoms(db, kidcoms_session_id, reason)
        return {"started": False, "error": "no call"}
    except Exception as e:  # noqa: BLE001 - never break the call
        logger.error("safety recording could not start: %s", e)
        capture_error(e)
        return {"started": False, "error": str(e)[:200]}


async def _note_on_monitors(db: AsyncSession, started: bool, error: Optional[str], **call: Any) -> None:
    from app.services import call_monitor

    for mon in await call_monitor.monitors_for_call(db, **call):
        await call_monitor.record_recording(db, mon, started, error)


async def _start_circle(db: AsyncSession, session_id: str, reason: str) -> Dict[str, Any]:
    from app.models.circle_call import CircleCallSession
    from app.services import circle_call_consent

    call = (await db.execute(
        select(CircleCallSession).where(CircleCallSession.id == session_id)
    )).scalar_one_or_none()
    if call is None:
        return {"started": False, "error": "call not found"}
    if not call.safety_flagged:
        call.safety_flagged = True
        call.safety_flag_reason = reason
        call.safety_flagged_at = datetime.utcnow()
    if call.daily_recording_id:
        return {"started": True, "already": True, "recording_id": call.daily_recording_id}
    if not await circle_call_consent.has_consent(db, call.circle_contact_id):
        # The contact never agreed to recording; the flag is still kept.
        return {"started": False, "error": "contact has not agreed to recording"}

    started, error = False, None
    try:
        result = await _daily().start_recording(room_name=call.daily_room_name)
        if isinstance(result, dict) and result.get("recording_disabled"):
            error = str(result.get("reason") or "recording is not configured")
        else:
            started = True
            call.daily_recording_id = _recording_id(result) or "pending"
    except Exception as e:  # noqa: BLE001
        error = str(e)[:200]
    if not started:
        note = "A safety recording could not start."
        call.notes = f"{call.notes}\n{note}" if call.notes else note
    await _note_on_monitors(db, started, error, circle_call_session_id=call.id)
    logger.info("circle call %s safety recording started=%s", call.id, started)
    return {"started": started, "error": error, "recording_id": call.daily_recording_id}


async def _start_kidcoms(db: AsyncSession, session_id: str, reason: str) -> Dict[str, Any]:
    from app.models.kidcoms import KidComsSession

    ks = (await db.execute(
        select(KidComsSession).where(KidComsSession.id == session_id)
    )).scalar_one_or_none()
    if ks is None or not ks.daily_room_name:
        return {"started": False, "error": "call not found"}
    existing = (await db.execute(
        select(Recording).where(
            Recording.kidcoms_session_id == ks.id,
            Recording.status.in_([RecordingStatus.PENDING.value, RecordingStatus.RECORDING.value]),
        )
    )).scalars().first()
    if existing is not None:
        return {"started": True, "already": True, "recording_id": existing.daily_recording_id}

    started, error, rec_id = False, None, None
    try:
        result = await _daily().start_recording(room_name=ks.daily_room_name)
        if isinstance(result, dict) and result.get("recording_disabled"):
            error = str(result.get("reason") or "recording is not configured")
        else:
            started, rec_id = True, _recording_id(result)
    except Exception as e:  # noqa: BLE001
        error = str(e)[:200]
    if started:
        db.add(Recording(
            family_file_id=ks.family_file_id, kidcoms_session_id=ks.id,
            recording_type=RecordingType.KIDCOMS.value, daily_recording_id=rec_id,
            daily_room_name=ks.daily_room_name, status=RecordingStatus.RECORDING.value,
            started_at=datetime.utcnow(), safety_flagged=True, safety_flag_reason=reason,
        ))
    await _note_on_monitors(db, started, error, kidcoms_session_id=ks.id)
    return {"started": started, "error": error, "recording_id": rec_id}


async def copy_circle_recording(db: AsyncSession, call: Any) -> bool:
    """Copy a Circle call's safety recording to Supabase, then delete it at Daily.

    Idempotent: a call whose copy is already stored is left alone (the Daily
    copy is still deleted). Returns True once the recording is in Supabase.
    """
    import httpx

    rec_id = call.daily_recording_id
    if not rec_id or rec_id == "pending":
        recordings = await _daily().get_recordings(call.daily_room_name)
        candidates = [r for r in recordings if r.get("id")]
        if call.started_at:
            from app.services.retention import epoch

            ts = epoch(call.started_at) - 300
            candidates = [r for r in candidates if (r.get("start_ts") or 0) >= ts]
        if not candidates:
            return False
        rec_id = str(max(candidates, key=lambda r: r.get("start_ts") or 0)["id"])
        call.daily_recording_id = rec_id

    if not call.recording_storage_path:
        link = await _daily().get_recording_access_link(rec_id)
        if not link:
            return False
        async with httpx.AsyncClient(timeout=300.0) as client:
            response = await client.get(link)
            response.raise_for_status()
            content = response.content
        path = f"circle-call-recordings/{call.family_file_id}/{call.id}/recording.mp4"
        url = await storage_service.upload_file(
            bucket=StorageBucket.CALL_RECORDINGS, path=path,
            file_content=content, content_type="video/mp4", upsert=True,
        )
        call.recording_storage_path = path
        call.recording_url = url
        await db.flush()

    # Our copy is safe: Daily must not keep one.
    await _daily().delete_recording(rec_id)
    return True


def kidcoms_retain_until(recording: Recording) -> datetime:
    """30 days, or 12 months for a safety-flagged recording (legal hold overrides)."""
    from app.services.retention import RECORDING_DAYS, RECORDING_FLAGGED_DAYS

    days = RECORDING_FLAGGED_DAYS if recording.safety_flagged else RECORDING_DAYS
    return datetime.utcnow() + timedelta(days=days)
