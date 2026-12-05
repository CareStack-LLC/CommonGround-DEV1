"""
Daily.co Video Integration Service.

Provides integration with Daily.co for video calling in KidComs.
Handles room creation, token generation, and room management.
"""

import httpx
import time
from datetime import datetime, timedelta
from typing import Optional, Dict, Any, List
import logging

from app.core.config import settings

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)

# Daily.co API base URL
DAILY_API_BASE = "https://api.daily.co/v1"


def cloud_recording_enabled() -> bool:
    """Cloud recording is a paid Daily feature; off until the plan has it."""
    return bool(getattr(settings, "DAILY_CLOUD_RECORDING_ENABLED", False))


def transcription_enabled() -> bool:
    """Daily transcription is a paid feature; off until the plan has it."""
    return bool(getattr(settings, "DAILY_TRANSCRIPTION_ENABLED", False))


class DailyVideoService:
    """Service for interacting with Daily.co API."""

    def __init__(self):
        import os
        # Try settings first, then fall back to direct env var
        self.api_key = getattr(settings, 'DAILY_API_KEY', None) or os.environ.get('DAILY_API_KEY')
        self.domain = getattr(settings, 'DAILY_DOMAIN', None) or os.environ.get('DAILY_DOMAIN', 'cg-mvp.daily.co')

        if self.api_key:
            logger.info(f"DailyVideoService initialized with API key (length: {len(self.api_key)})")
        else:
            logger.warning("DailyVideoService initialized WITHOUT API key - will use mock mode")

    @property
    def headers(self) -> Dict[str, str]:
        """Get API headers."""
        return {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json"
        }

    @staticmethod
    def room_properties(
        *,
        exp_minutes: int,
        max_participants: int = 4,
        enable_chat: bool = False,
        enable_recording: bool = False,
        start_video_off: bool = False,
        start_audio_off: bool = False,
    ) -> Dict[str, Any]:
        """The room `properties` Daily gets on create and on refresh.

        In-room chat (Daily Prebuilt's chat panel) stays off unless asked for:
        KidSpace text chat is our own, ARIA-checked channel, never Daily's.
        Cloud recording is only switched on for the room when the account's
        plan has it (DAILY_CLOUD_RECORDING_ENABLED); otherwise the room is
        created without it, so nothing can start a recording by accident.
        """
        props: Dict[str, Any] = {
            "exp": int(time.time()) + int(exp_minutes) * 60,
            "eject_at_room_exp": True,
            "max_participants": int(max_participants),
            "enable_chat": bool(enable_chat),
            "start_video_off": bool(start_video_off),
            "start_audio_off": bool(start_audio_off),
        }
        if enable_recording and cloud_recording_enabled():
            props["enable_recording"] = "cloud"
        return props

    async def create_room(
        self,
        room_name: str,
        privacy: str = "private",
        exp_minutes: int = 120,
        max_participants: int = 4,
        enable_chat: bool = False,
        enable_recording: bool = False,
        start_video_off: bool = False,
        start_audio_off: bool = False,
    ) -> Dict[str, Any]:
        """
        Create a new Daily.co room (POST /rooms).

        Args:
            room_name: Unique room name
            privacy: 'public' or 'private'
            exp_minutes: Room expiry time in minutes from now
            max_participants: Maximum participants allowed
            enable_chat: Whether to enable in-call chat
            enable_recording: Whether to enable recording
            start_video_off: Start with video disabled
            start_audio_off: Start with audio disabled

        Returns:
            Room data including name and URL
        """
        if not self.api_key:
            logger.error("DAILY_API_KEY not configured - cannot create room")
            raise ValueError("Video calling is not available. Please configure DAILY_API_KEY.")


        room_config = {
            "name": room_name,
            "privacy": privacy,
            "properties": self.room_properties(
                exp_minutes=exp_minutes,
                max_participants=max_participants,
                enable_chat=enable_chat,
                enable_recording=enable_recording,
                start_video_off=start_video_off,
                start_audio_off=start_audio_off,
            ),
        }

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{DAILY_API_BASE}/rooms",
                    json=room_config,
                    headers=self.headers,
                    timeout=30.0
                )

                if response.status_code in [200, 201]:
                    data = response.json()
                    logger.info(f"Created Daily.co room: {room_name}")
                    return {
                        "name": data.get("name"),
                        "url": data.get("url"),
                        "privacy": data.get("privacy"),
                        "created_at": data.get("created_at"),
                    }
                else:
                    logger.error(f"Failed to create room (status {response.status_code}): {response.text}")
                    raise ValueError(f"Failed to create video room: {response.text}")

        except httpx.TimeoutException:
            logger.error("Daily.co API timeout")
            raise ValueError("Video service is temporarily unavailable. Please try again.")
        except ValueError:
            raise
        except Exception as e:
            logger.error(f"Daily.co API error: {e}")
            capture_error(e)
            raise ValueError(f"Failed to create video room: {str(e)}")

    async def get_room(self, room_name: str) -> Optional[Dict[str, Any]]:
        """
        Get room details.

        Args:
            room_name: The room name to look up

        Returns:
            Room data or None if not found

        Raises:
            ValueError: If DAILY_API_KEY is not configured
        """
        if not self.api_key:
            logger.error("DAILY_API_KEY not configured - cannot get room")
            raise ValueError("Video calling is not available. Please configure DAILY_API_KEY.")

        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{DAILY_API_BASE}/rooms/{room_name}",
                    headers=self.headers,
                    timeout=30.0
                )

                if response.status_code == 200:
                    return response.json()
                elif response.status_code == 404:
                    return None
                else:
                    logger.error(f"Failed to get room: {response.text}")
                    return None

        except Exception as e:
            logger.error(f"Error getting room: {e}")
            capture_error(e)
            return None

    async def delete_room(self, room_name: str) -> bool:
        """
        Delete a Daily.co room.

        Args:
            room_name: The room name to delete

        Returns:
            True if deleted, False otherwise
        """
        if not self.api_key:
            return True

        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{DAILY_API_BASE}/rooms/{room_name}",
                    headers=self.headers,
                    timeout=30.0
                )

                if response.status_code in [200, 204, 404]:
                    logger.info(f"Deleted Daily.co room: {room_name}")
                    return True
                else:
                    logger.error(f"Failed to delete room: {response.text}")
                    return False

        except Exception as e:
            logger.error(f"Error deleting room: {e}")
            capture_error(e)
            return False

    async def create_meeting_token(
        self,
        room_name: str,
        user_name: str,
        user_id: str,
        is_owner: bool = False,
        exp_minutes: int = 60,
        start_video_off: bool = False,
        start_audio_off: bool = False,
        enable_recording: bool = False,
        enable_transcription: bool = True,
        permissions: Optional[Dict[str, Any]] = None,
    ) -> str:
        """
        Create a meeting token for a participant.

        Args:
            room_name: The room to create token for
            user_name: Display name for the participant
            user_id: Unique user ID
            is_owner: Whether user is room owner (can admit guests, etc.)
            exp_minutes: Token expiry in minutes
            start_video_off: Start with video disabled
            start_audio_off: Start with audio disabled
            enable_recording: Whether user can record
            enable_transcription: Whether user can start/access transcription (for ARIA)

        Returns:
            Meeting token string

        Raises:
            ValueError: If DAILY_API_KEY is not configured
        """
        if not self.api_key:
            logger.error("DAILY_API_KEY not configured - video calls unavailable")
            raise ValueError("Video calling is not available. Please configure DAILY_API_KEY.")

        # Note: enable_recording on tokens requires specific Daily.co plan/config
        # Only include essential properties to avoid API errors
        token_config = {
            "properties": {
                "room_name": room_name,
                "user_name": user_name,
                "user_id": user_id,
                "is_owner": is_owner,
                # Epoch seconds from the real clock (naive utcnow().timestamp()
                # would be read as local time off UTC servers).
                "exp": int(time.time()) + int(exp_minutes) * 60,
                # Enforce the limit: remove the participant when it expires.
                "eject_at_token_exp": True,
            }
        }

        # Only add optional properties if they differ from defaults
        if start_video_off:
            token_config["properties"]["start_video_off"] = True
        if start_audio_off:
            token_config["properties"]["start_audio_off"] = True
        # Explicit participant permissions (canSend / canAdmin / hasPresence).
        # Non-owners with canAdmin=[] can't change anyone's permissions, so a
        # server-side mute (set_can_send False) can't be undone from the client.
        if permissions is not None:
            token_config["properties"]["permissions"] = permissions

        # Note: Transcription permissions for ARIA are granted via is_owner=True
        # Daily.co owners can start/stop transcription automatically
        # No additional token properties needed for transcription

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{DAILY_API_BASE}/meeting-tokens",
                    json=token_config,
                    headers=self.headers,
                    timeout=30.0
                )

                if response.status_code in [200, 201]:
                    data = response.json()
                    token = data.get("token")
                    if not token:
                        logger.error(f"Daily.co returned no token: {data}")
                        raise ValueError("Failed to generate meeting token")
                    logger.info(f"Created meeting token for {user_name} in {room_name}")
                    return token
                else:
                    logger.error(f"Daily.co token creation failed (status {response.status_code}): {response.text}")
                    logger.error(f"Token request was for room: {room_name}, user: {user_name}")
                    raise ValueError(f"Failed to generate meeting token: {response.text}")

        except httpx.TimeoutException:
            logger.error("Daily.co API timeout")
            raise ValueError("Video service is temporarily unavailable. Please try again.")
        except ValueError:
            raise
        except Exception as e:
            logger.error(f"Daily.co API error: {e}")
            capture_error(e)
            raise ValueError(f"Failed to generate meeting token: {str(e)}")

    async def get_room_presence(self, room_name: str) -> Dict[str, Any]:
        """
        Get current participants in a room.

        Args:
            room_name: The room to check

        Returns:
            Presence data including participant list
        """
        if not self.api_key:
            return {"total_count": 0, "data": []}

        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{DAILY_API_BASE}/rooms/{room_name}/presence",
                    headers=self.headers,
                    timeout=30.0
                )

                if response.status_code == 200:
                    return response.json()
                else:
                    return {"total_count": 0, "data": []}

        except Exception as e:
            logger.error(f"Error getting room presence: {e}")
            capture_error(e)
            return {"total_count": 0, "data": []}

    async def create_room_if_not_exists(
        self,
        room_name: str,
        **kwargs
    ) -> Dict[str, Any]:
        """
        Create a room if it doesn't already exist.

        Args:
            room_name: The room name
            **kwargs: Additional room configuration

        Returns:
            Room data
        """
        existing = await self.get_room(room_name)
        if not existing:
            return await self.create_room(room_name, **kwargs)
        # A reused room keeps the `exp` it was created with, so a room made
        # yesterday is already closed to joins. Push exp out and re-apply the
        # config (chat off, participant cap) on every reuse.
        privacy = kwargs.pop("privacy", None)
        props = self.room_properties(**kwargs)
        return await self.update_room(room_name, props, privacy=privacy)

    async def update_room(
        self,
        room_name: str,
        properties: Dict[str, Any],
        privacy: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Set a room's config (POST /rooms/:name). Returns the room."""
        if not self.api_key:
            raise ValueError("Video calling is not available. Please configure DAILY_API_KEY.")
        body: Dict[str, Any] = {"properties": properties}
        if privacy:
            body["privacy"] = privacy
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{DAILY_API_BASE}/rooms/{room_name}",
                json=body,
                headers=self.headers,
                timeout=30.0,
            )
        if response.status_code not in (200, 201):
            logger.error("Daily update room %s failed (%s): %s",
                         room_name, response.status_code, response.text[:300])
            raise ValueError(f"Failed to update video room (status {response.status_code})")
        logger.info("Refreshed Daily.co room %s (exp %s)", room_name, properties.get("exp"))
        return response.json()

    async def start_recording(
        self,
        room_name: str,
        recording_type: str = "cloud",
    ) -> Dict[str, Any]:
        """Start a cloud recording (POST /rooms/:name/recordings/start).

        Off until the Daily plan has cloud recording
        (DAILY_CLOUD_RECORDING_ENABLED). Recording events reach us through
        the webhook registered on the account, not a per-call URL.
        """
        if not self.api_key:
            logger.error("CRITICAL: DAILY_API_KEY not set — call recording is DISABLED for room %s", room_name)
            return {"recording_disabled": True, "reason": "DAILY_API_KEY not configured"}
        if not cloud_recording_enabled():
            logger.info("Cloud recording is off on this Daily plan; not recording %s", room_name)
            return {"recording_disabled": True, "reason": "cloud recording is not on this Daily plan"}

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{DAILY_API_BASE}/rooms/{room_name}/recordings/start",
                    json={"type": recording_type},
                    headers=self.headers,
                    timeout=30.0
                )

                if response.status_code in [200, 201]:
                    logger.info(f"Started recording for room {room_name}")
                    return response.json()
                else:
                    logger.error(f"Failed to start recording: {response.text}")
                    raise Exception(f"Failed to start recording (status {response.status_code})")

        except Exception as e:
            logger.error(f"Error starting recording: {e}")
            capture_error(e)
            raise

    async def stop_recording(self, room_name: str) -> bool:
        """Stop a cloud recording (POST /rooms/:name/recordings/stop).

        Returns True only when Daily confirms a recording was stopped. A 404
        means no recording was running: that is reported as False, never as
        a successful stop.
        """
        if not self.api_key or not cloud_recording_enabled():
            return False

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{DAILY_API_BASE}/rooms/{room_name}/recordings/stop",
                    headers=self.headers,
                    timeout=30.0
                )

                if response.status_code in [200, 201, 204]:
                    logger.info(f"Stopped recording for room {room_name}")
                    return True
                if response.status_code == 404:
                    logger.info("No recording was running in room %s", room_name)
                    return False
                logger.warning(f"Failed to stop recording: {response.text}")
                return False

        except Exception as e:
            logger.error(f"Error stopping recording: {e}")
            capture_error(e)
            return False

    async def get_recordings(self, room_name: str) -> List[Dict[str, Any]]:
        """
        Get all recordings for a room.

        Args:
            room_name: The room name

        Returns:
            List of recording data
        """
        if not self.api_key:
            return []

        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{DAILY_API_BASE}/recordings",
                    params={"room_name": room_name},
                    headers=self.headers,
                    timeout=30.0
                )

                if response.status_code == 200:
                    data = response.json()
                    return data.get("data", [])
                else:
                    logger.error(f"Failed to get recordings: {response.text}")
                    return []

        except Exception as e:
            logger.error(f"Error getting recordings: {e}")
            capture_error(e)
            return []

    async def list_recordings(
        self, limit: int = 100, starting_after: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        """One page of every recording Daily still holds (newest first).

        Used by the retention job to clear leftovers at Daily.
        """
        if not self.api_key:
            return []
        params: Dict[str, Any] = {"limit": limit}
        if starting_after:
            params["starting_after"] = starting_after
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{DAILY_API_BASE}/recordings", params=params,
                headers=self.headers, timeout=30.0,
            )
        if response.status_code != 200:
            raise RuntimeError(f"Daily list recordings failed (status {response.status_code})")
        return response.json().get("data", [])

    async def get_recording_access_link(self, recording_id: str) -> Optional[str]:
        """A short-lived download link for one recording, or None."""
        if not self.api_key or not recording_id:
            return None
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{DAILY_API_BASE}/recordings/{recording_id}/access-link",
                headers=self.headers, timeout=30.0,
            )
        if response.status_code != 200:
            logger.warning("Daily access-link for %s failed (status %s)", recording_id, response.status_code)
            return None
        return response.json().get("download_link")

    async def delete_recording(self, recording_id: str) -> bool:
        """Delete a recording from Daily's storage (after we copied it).

        A recording Daily no longer has counts as deleted.
        """
        if not self.api_key or not recording_id:
            return False
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{DAILY_API_BASE}/recordings/{recording_id}",
                    headers=self.headers, timeout=30.0,
                )
        except Exception as e:
            logger.error("Error deleting Daily recording %s: %s", recording_id, e)
            capture_error(e)
            return False
        if response.status_code in (200, 204, 404):
            logger.info("Deleted Daily recording %s", recording_id)
            return True
        logger.warning("Daily delete recording %s failed (status %s)", recording_id, response.status_code)
        return False

    async def start_transcription(self, room_name: str) -> Dict[str, Any]:
        """Start Daily transcription (POST /rooms/:name/transcription/start).

        Not used for calls with a child: the adult's microphone relay
        (services/call_monitor.py) replaced whole-room transcription, so the
        child's speech is never transcribed. Off until the Daily plan has it
        (DAILY_TRANSCRIPTION_ENABLED).
        """
        if not self.api_key:
            logger.error("CRITICAL: DAILY_API_KEY not set — transcription/ARIA monitoring is DISABLED")
            return {"transcription_disabled": True, "reason": "DAILY_API_KEY not configured"}
        if not transcription_enabled():
            return {"transcription_disabled": True, "reason": "transcription is not on this Daily plan"}

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{DAILY_API_BASE}/rooms/{room_name}/transcription/start",
                    json={},
                    headers=self.headers,
                    timeout=30.0
                )

                if response.status_code in [200, 201]:
                    logger.info(f"Started transcription for room {room_name}")
                    return response.json() if response.content else {}
                else:
                    logger.error(f"Failed to start transcription: {response.text}")
                    raise Exception(f"Failed to start transcription (status {response.status_code})")

        except Exception as e:
            logger.error(f"Error starting transcription: {e}")
            capture_error(e)
            raise

    async def stop_transcription(self, room_name: str) -> bool:
        """Stop Daily transcription (POST /rooms/:name/transcription/stop).

        True only when Daily confirms the stop; 404 (nothing running) is False.
        """
        if not self.api_key or not transcription_enabled():
            return False

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{DAILY_API_BASE}/rooms/{room_name}/transcription/stop",
                    headers=self.headers,
                    timeout=30.0
                )

                if response.status_code in [200, 201, 204]:
                    logger.info(f"Stopped transcription for room {room_name}")
                    return True
                if response.status_code == 404:
                    logger.info("No transcription was running in room %s", room_name)
                    return False
                logger.warning(f"Failed to stop transcription: {response.text}")
                return False

        except Exception as e:
            logger.error(f"Error stopping transcription: {e}")
            capture_error(e)
            return False

    async def _post(self, path: str, payload: Dict[str, Any]) -> bool:
        if not self.api_key:
            return True  # mock mode (no Daily key configured)
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{DAILY_API_BASE}{path}", headers=self.headers, json=payload, timeout=15.0
                )
            if response.status_code in (200, 201):
                return True
            logger.error("Daily %s failed (%s): %s", path, response.status_code, response.text[:300])
            return False
        except Exception as e:
            logger.error("Daily %s error: %s", path, e)
            capture_error(e)
            return False

    async def eject(
        self,
        room_name: str,
        user_ids: Optional[List[str]] = None,
        session_ids: Optional[List[str]] = None,
    ) -> bool:
        """Remove participants (POST /rooms/{name}/eject with ids / user_ids)."""
        payload: Dict[str, Any] = {}
        if user_ids:
            payload["user_ids"] = list(user_ids)[:100]
        if session_ids:
            payload["ids"] = list(session_ids)[:100]
        if not payload:
            return True
        return await self._post(f"/rooms/{room_name}/eject", payload)

    async def send_app_message(
        self, room_name: str, data: Dict[str, Any], recipient: str = "*"
    ) -> bool:
        """Deliver a message to clients in the call (max 4 KB)."""
        return await self._post(
            f"/rooms/{room_name}/send-app-message", {"data": data, "recipient": recipient}
        )

    async def set_can_send(self, room_name: str, session_id: str, can_send: bool) -> bool:
        """Pause/resume a participant's audio+video (POST /rooms/{name}/update-permissions)."""
        return await self._post(
            f"/rooms/{room_name}/update-permissions",
            {"data": {session_id: {"canSend": bool(can_send)}}},
        )

    async def present_session_ids(self, room_name: str) -> Dict[str, str]:
        """Map user_id -> Daily session id for everyone currently in the room."""
        presence = await self.get_room_presence(room_name)
        out: Dict[str, str] = {}
        for p in (presence or {}).get("data", []) or []:
            sid, uid = p.get("id"), p.get("userId") or p.get("user_id")
            if sid:
                out[str(uid or sid)] = str(sid)
        return out

    async def presence_user_ids(self, room_name: str) -> Optional[set]:
        """User ids verified present in the room, or None when Daily can't say.

        Unlike `present_session_ids` this keeps "nobody is there" apart from
        "we couldn't ask" (no API key, error, non-200), so callers that fail
        closed don't treat an outage as an empty room.
        """
        if not self.api_key:
            return None
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{DAILY_API_BASE}/rooms/{room_name}/presence",
                    headers=self.headers,
                    timeout=10.0,
                )
            if response.status_code != 200:
                return None
            return {
                str(p.get("userId") or p.get("user_id"))
                for p in (response.json() or {}).get("data", []) or []
                if p.get("userId") or p.get("user_id")
            }
        except Exception as e:
            logger.error("Daily presence check failed: %s", e)
            return None

    async def participant_audio_on(self, room_name: str, user_id: str) -> Optional[bool]:
        """Whether a participant is sending microphone audio, if Daily reports it.

        Daily's REST presence endpoint lists who is in a room but not their
        track state, so this returns None (not verifiable) unless the payload
        happens to carry an audio field. Callers record a muted heartbeat as
        "self-reported" when this is None.
        """
        presence = await self.get_room_presence(room_name)
        for p in (presence or {}).get("data", []) or []:
            if str(p.get("userId") or p.get("user_id") or "") != str(user_id):
                continue
            for key in ("audio", "audioOn", "audio_on"):
                if isinstance(p.get(key), bool):
                    return p[key]
            tracks = p.get("tracks")
            if isinstance(tracks, dict) and isinstance(tracks.get("audio"), dict):
                state = tracks["audio"].get("state")
                if state:
                    return state in ("playable", "sendable", "loading")
            return None
        return None

    async def end_session(self, room_name: str) -> bool:
        """End the call for everyone in the room.

        Daily's eject endpoint needs explicit participant ids; the old call sent
        no body and therefore ejected nobody. Look up who is present first.
        """
        if not self.api_key:
            return True
        present = await self.present_session_ids(room_name)
        if not present:
            return True
        return await self.eject(room_name, session_ids=list(present.values()))


# Singleton instance
daily_service = DailyVideoService()
