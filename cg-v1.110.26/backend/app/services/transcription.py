"""Speech-to-text for live call monitoring (Deepgram; replaced OpenAI Whisper).

The adult's device uploads short audio clips during a call with a child; this
turns them into text for ARIA 3 to check. Deepgram's pre-recorded API with the
Nova-3 model, language "multi" by default so calls that mix English and Spanish
are transcribed (settings DEEPGRAM_MODEL / DEEPGRAM_LANGUAGE).

Audio buffering: short chunks are accumulated per session/speaker and sent in
batches (8+ seconds) to cut requests and give the model more context.
"""
import logging
import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime
from typing import Dict, List, Optional, Tuple

from app.core.config import settings
from app.utils.sentry_helpers import capture_error

logger = logging.getLogger(__name__)

DEEPGRAM_URL = "https://api.deepgram.com/v1/listen"

# Buffer config
BUFFER_FLUSH_SECONDS = 8.0  # Accumulate audio for this long before flushing
BUFFER_MIN_SIZE = 16_000    # Minimum buffer size in bytes before considering flush
BUFFER_MAX_SIZE = 500_000   # Force flush if buffer exceeds this (avoid memory bloat)

# Request timeout for live monitoring clips (seconds).
LIVE_CLIP_TIMEOUT = 12.0

_CONTENT_TYPES = {"webm": "audio/webm", "mp4": "audio/mp4", "m4a": "audio/mp4",
                  "ogg": "audio/ogg", "wav": "audio/wav", "mp3": "audio/mpeg"}


class AudioBuffer:
    """Accumulates audio chunks for a single speaker in a session."""

    def __init__(self):
        self.chunks: List[bytes] = []
        self.total_size: int = 0
        self.first_chunk_time: float = time.time()

    def add(self, audio_data: bytes):
        self.chunks.append(audio_data)
        self.total_size += len(audio_data)

    def should_flush(self) -> bool:
        elapsed = time.time() - self.first_chunk_time
        return (
            (elapsed >= BUFFER_FLUSH_SECONDS and self.total_size >= BUFFER_MIN_SIZE)
            or self.total_size >= BUFFER_MAX_SIZE
        )

    def drain(self) -> bytes:
        """Return all buffered audio and reset."""
        combined = b"".join(self.chunks)
        self.chunks.clear()
        self.total_size = 0
        self.first_chunk_time = time.time()
        return combined


@dataclass
class TranscriptionResult:
    """Outcome of one transcription attempt.

    `ok=False` means the audio was NOT checked (no client, API error, timeout).
    `ok=True` with empty `text` means it was checked and nothing was said.
    Callers that protect a child must treat the two differently.
    """

    ok: bool
    text: str = ""
    error: Optional[str] = None


@dataclass
class TranscriptionResult:
    """Outcome of one transcription attempt.

    `ok=False` means the audio was NOT checked (no key, API error, timeout).
    `ok=True` with empty `text` means it was checked and nothing was said.
    Callers that protect a child must treat the two differently.
    """

    ok: bool
    text: str = ""
    error: Optional[str] = None
    confidence: float = 0.0


class TranscriptionService:
    """Deepgram speech-to-text with per-speaker buffering."""

    def __init__(self):
        self._buffers: Dict[str, AudioBuffer] = defaultdict(AudioBuffer)
        self._client = None

    @property
    def configured(self) -> bool:
        return bool(settings.DEEPGRAM_API_KEY)

    def _http(self):
        if self._client is None:
            import httpx

            self._client = httpx.AsyncClient(timeout=LIVE_CLIP_TIMEOUT)
        return self._client

    async def transcribe_checked(
        self,
        audio_data: bytes,
        audio_format: str = "webm",
        language: Optional[str] = None,
        timeout: float = LIVE_CLIP_TIMEOUT,
    ) -> TranscriptionResult:
        """Transcribe one clip and say whether the attempt worked.

        Silence (`ok=True, text=""`) and failure (`ok=False`) are distinct, so
        live monitoring never mistakes an outage for a quiet moment.
        """
        if not self.configured:
            logger.error("Transcription unavailable: DEEPGRAM_API_KEY is not set")
            return TranscriptionResult(ok=False, error="not_configured")
        if not audio_data or len(audio_data) < 100:
            return TranscriptionResult(ok=False, error="empty_audio")

        params = {
            "model": settings.DEEPGRAM_MODEL,
            "language": language or settings.DEEPGRAM_LANGUAGE,
            "smart_format": "true",
            "punctuate": "true",
            # Children's call audio must never be used to train Deepgram's models.
            "mip_opt_out": "true",
        }
        headers = {
            "Authorization": f"Token {settings.DEEPGRAM_API_KEY}",
            "Content-Type": _CONTENT_TYPES.get(audio_format, "audio/webm"),
        }
        try:
            resp = await self._http().post(DEEPGRAM_URL, params=params, headers=headers,
                                           content=audio_data, timeout=timeout)
            if resp.status_code != 200:
                logger.error("Deepgram transcription failed: HTTP %s %s", resp.status_code, resp.text[:200])
                return TranscriptionResult(ok=False, error=f"http_{resp.status_code}")
            data = resp.json()
            alt = (((data.get("results") or {}).get("channels") or [{}])[0].get("alternatives") or [{}])[0]
            text = (alt.get("transcript") or "").strip()
            return TranscriptionResult(ok=True, text=text, confidence=float(alt.get("confidence") or 0.0))
        except Exception as e:  # noqa: BLE001 - any failure means "not checked"
            logger.error("Deepgram transcription failed: %s", type(e).__name__)
            capture_error(e)
            return TranscriptionResult(ok=False, error=type(e).__name__)

    async def transcribe_audio(
        self,
        audio_data: bytes,
        audio_format: str = "webm",
        language: str = "en"
    ) -> Tuple[Optional[str], float]:
        """
        Transcribe audio data (Deepgram).

        Returns:
            Tuple of (transcribed text, confidence score)
            Returns (None, 0.0) if transcription fails. Live child-safety
            monitoring must use `transcribe_checked` instead, which keeps
            failure and silence apart.
        """
        result = await self.transcribe_checked(audio_data, audio_format, language, timeout=60.0)
        if not result.ok:
            return None, 0.0
        if result.text:
            logger.info("Transcribed %d characters", len(result.text))
        return result.text, (0.9 if result.text else 0.0)

    async def transcribe_audio_stream(
        self,
        audio_data: bytes,
        session_id: str,
        speaker_id: str,
        chunk_index: int,
        audio_format: str = "webm"
    ) -> dict:
        """
        Buffer audio chunks and transcribe in batches for cost efficiency.

        Short chunks are accumulated until 8+ seconds of audio is buffered,
        then sent to Deepgram in a single request.

        Returns:
            Dict with transcription data. has_speech=False if still buffering.
        """
        buffer_key = f"{session_id}:{speaker_id}"
        buf = self._buffers[buffer_key]
        buf.add(audio_data)

        # Check if we should flush the buffer
        if not buf.should_flush():
            return {
                "session_id": session_id,
                "speaker_id": speaker_id,
                "chunk_index": chunk_index,
                "content": "",
                "confidence": 0.0,
                "timestamp": datetime.utcnow().isoformat(),
                "has_speech": False,
                "buffered": True,
            }

        # Flush: combine buffered audio and transcribe
        combined_audio = buf.drain()
        text, confidence = await self.transcribe_audio(combined_audio, audio_format)

        return {
            "session_id": session_id,
            "speaker_id": speaker_id,
            "chunk_index": chunk_index,
            "content": text or "",
            "confidence": confidence,
            "timestamp": datetime.utcnow().isoformat(),
            "has_speech": bool(text and text.strip()),
        }

    async def flush_session(self, session_id: str, audio_format: str = "webm") -> List[dict]:
        """
        Flush all remaining buffers for a session (call this when a call ends).

        Returns list of transcription results for any remaining buffered audio.
        """
        results = []
        keys_to_remove = [k for k in self._buffers if k.startswith(f"{session_id}:")]

        for key in keys_to_remove:
            buf = self._buffers.pop(key)
            if buf.total_size > 0:
                combined_audio = buf.drain()
                speaker_id = key.split(":", 1)[1]
                text, confidence = await self.transcribe_audio(combined_audio, audio_format)
                if text:
                    results.append({
                        "session_id": session_id,
                        "speaker_id": speaker_id,
                        "chunk_index": -1,  # Final flush
                        "content": text,
                        "confidence": confidence,
                        "timestamp": datetime.utcnow().isoformat(),
                        "has_speech": True,
                    })

        return results



# Global singleton instance
transcription_service = TranscriptionService()
