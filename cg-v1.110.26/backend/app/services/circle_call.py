"""
Circle Call Service - Manages Daily.co video/audio calls between circle contacts and children.

Handles permanent room creation per (contact, child) pair, call session management,
permission validation, recording, and ARIA child safety monitoring.
"""

import logging
from datetime import datetime, time
from typing import Optional, Dict, Any, Tuple
from uuid import UUID

from sqlalchemy import select, and_, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.circle_call import (
    CircleCallRoom,
    CircleCallSession,
    CircleCallTranscriptChunk,
    CircleCallStatus,
    InitiatorType,
)
from app.models.circle import CircleContact
from app.models.child import Child
from app.models.kidcoms import CirclePermission, KidComsSettings
from app.services.daily_video import daily_service
from app.services.feature_gate import (
    KIDSPACE_MAX_CALL_MINUTES,
    KIDSPACE_DAILY_CALL_LIMIT,
)
from app.utils.sentry_helpers import capture_error

logger = logging.getLogger(__name__)

# What a Circle call participant may do in the Daily room: send their own
# camera/microphone and be seen. No admin rights, so nobody on the call can
# undo a server-side mute, eject the other person, or stop the recording.
PARTICIPANT_PERMISSIONS = {"hasPresence": True, "canSend": True, "canAdmin": []}


class CircleCallService:
    """Service for managing circle contact-child video/audio calls."""

    def __init__(self):
        # Use global daily_service singleton (same as parent calls)
        self.daily_service = daily_service

    async def check_contact_approval(
        self,
        db: AsyncSession,
        circle_contact_id: str,
        child_id: str,
    ) -> Tuple[bool, str]:
        """Check the contact is active, belongs to the child's family, and has
        the parent approvals the family's ``circle_approval_mode`` requires.

        This is the rule Circle chat (``circle_messages``) and KidComs invites
        apply via ``CircleContact.can_communicate``; calls use it too.
        """
        contact = (
            await db.execute(select(CircleContact).where(CircleContact.id == circle_contact_id))
        ).scalar_one_or_none()
        if not contact or not contact.is_active:
            return False, "This contact is blocked or has been removed"

        child = (
            await db.execute(select(Child).where(Child.id == child_id))
        ).scalar_one_or_none()
        if not child or child.family_file_id != contact.family_file_id:
            return False, "This contact is not in this child's circle"
        if contact.child_id and contact.child_id != child_id:
            return False, "This contact is not in this child's circle"

        settings = (
            await db.execute(
                select(KidComsSettings).where(
                    KidComsSettings.family_file_id == contact.family_file_id
                )
            )
        ).scalar_one_or_none()
        approval_mode = (
            settings.circle_approval_mode
            if settings and settings.circle_approval_mode
            else "both_parents"
        )
        if not contact.can_communicate(approval_mode):
            if approval_mode == "both_parents":
                return False, "Both parents need to approve this contact before calls can start"
            return False, "A parent needs to approve this contact before calls can start"
        return True, "Approved"

    async def validate_call_permission(
        self,
        db: AsyncSession,
        circle_contact_id: str,
        child_id: str,
        call_type: str
    ) -> Tuple[bool, str, Optional[CirclePermission]]:
        """
        Check if call is allowed right now based on CirclePermission.

        Args:
            db: Database session
            circle_contact_id: Circle contact ID
            child_id: Child ID
            call_type: "video" or "audio"

        Returns:
            Tuple of (allowed: bool, reason: str, permission: CirclePermission|None)
        """
        # Get CirclePermission for this contact-child pair
        result = await db.execute(
            select(CirclePermission).where(
                and_(
                    CirclePermission.circle_contact_id == circle_contact_id,
                    CirclePermission.child_id == child_id
                )
            )
        )
        permission = result.scalar_one_or_none()

        if not permission:
            return False, "No permission found for this contact and child", None

        # Same parent-approval rule as Circle chat and KidComs invites: the
        # family's approval mode (default both_parents) must be met before a
        # call can start, in either direction. Fail closed.
        approved, approval_reason = await self.check_contact_approval(
            db, circle_contact_id, child_id
        )
        if not approved:
            return False, approval_reason, permission

        # Check feature toggle
        if call_type == "video" and not permission.can_video_call:
            return False, "Video calling not allowed for this contact", permission

        if call_type == "audio" and not permission.can_voice_call:
            return False, "Voice calling not allowed for this contact", permission

        # Check time window using family's local time (not UTC)
        if permission.allowed_start_time and permission.allowed_end_time:
            from app.utils.timezone import DEFAULT_TIMEZONE
            try:
                from zoneinfo import ZoneInfo
            except ImportError:
                from backports.zoneinfo import ZoneInfo
            local_now = datetime.now(ZoneInfo(DEFAULT_TIMEZONE))
            current_time = local_now.time()
            allowed_start = permission.allowed_start_time
            allowed_end = permission.allowed_end_time

            if not (allowed_start <= current_time <= allowed_end):
                return False, f"Calls only allowed between {allowed_start.strftime('%I:%M %p')} and {allowed_end.strftime('%I:%M %p')}", permission

        # Check allowed days using family's local time
        if permission.allowed_days:
            from app.utils.timezone import DEFAULT_TIMEZONE
            try:
                from zoneinfo import ZoneInfo
            except ImportError:
                from backports.zoneinfo import ZoneInfo
            local_now = datetime.now(ZoneInfo(DEFAULT_TIMEZONE))
            current_day = local_now.weekday()  # 0=Monday, 6=Sunday
            if current_day not in permission.allowed_days:
                day_names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
                allowed_day_names = [day_names[d] for d in permission.allowed_days]
                return False, f"Calls only allowed on: {', '.join(allowed_day_names)}", permission

        # Check daily session limit (from KidComsSettings)
        # Get child's family_file_id
        child_result = await db.execute(
            select(Child).where(Child.id == child_id)
        )
        child = child_result.scalar_one_or_none()
        if not child:
            return False, "Child not found", permission

        # Get family settings
        settings_result = await db.execute(
            select(KidComsSettings).where(KidComsSettings.family_file_id == child.family_file_id)
        )
        settings = settings_result.scalar_one_or_none()

        # Enforce a daily call cap. Use the family's configured limit when set,
        # otherwise fall back to the plan default so a cap always applies.
        daily_limit = (
            settings.max_daily_sessions
            if settings and settings.max_daily_sessions
            else KIDSPACE_DAILY_CALL_LIMIT
        )
        if daily_limit:
            # Count sessions today
            today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
            count_result = await db.execute(
                select(func.count(CircleCallSession.id)).where(
                    and_(
                        CircleCallSession.circle_contact_id == circle_contact_id,
                        CircleCallSession.child_id == child_id,
                        CircleCallSession.initiated_at >= today_start,
                        CircleCallSession.status.in_(["completed", "active"])
                    )
                )
            )
            session_count = count_result.scalar()

            if session_count >= daily_limit:
                return False, f"Daily call limit reached ({daily_limit} calls per day)", permission

        # All checks passed
        return True, "Call allowed", permission

    async def get_or_create_room(
        self,
        db: AsyncSession,
        circle_contact_id: str,
        child_id: str,
        family_file_id: str
    ) -> CircleCallRoom:
        """
        Get or create permanent Daily.co room for this contact-child pair.

        Args:
            db: Database session
            circle_contact_id: Circle contact ID
            child_id: Child ID
            family_file_id: Family file ID

        Returns:
            CircleCallRoom instance
        """
        # Check if room already exists
        result = await db.execute(
            select(CircleCallRoom).where(
                and_(
                    CircleCallRoom.circle_contact_id == circle_contact_id,
                    CircleCallRoom.child_id == child_id
                )
            )
        )
        room = result.scalar_one_or_none()

        if room:
            logger.info(f"Found existing circle call room for contact {circle_contact_id[:8]} → child {child_id[:8]}")
            # Verify room exists in Daily.co
            try:
                daily_room = await self.daily_service.create_room_if_not_exists(
                    room_name=room.daily_room_name,
                    privacy="private",
                    exp_minutes=1440,  # 24 hours — rooms are recreated on demand
                    max_participants=4,  # Contact + child + 2 parents (if required)
                    enable_recording=True,
                )
                if daily_room and daily_room.get("url"):
                    room.daily_room_url = daily_room["url"]
                    await db.commit()
                    await db.refresh(room)
                return room
            except Exception as e:
                logger.error(f"Could not verify Daily.co room: {e}")
                capture_error(e)
                raise ValueError(f"Failed to verify video room: {str(e)}")

        # Create new permanent room
        room_name = f"cg-circle-{circle_contact_id[:8]}-{child_id[:8]}"

        try:
            # Create Daily.co room
            daily_room = await self.daily_service.create_room(
                room_name=room_name,
                privacy="private",
                exp_minutes=1440,  # 24 hours — rooms are recreated on demand
                max_participants=4,  # Contact + child + 2 parents (if supervision required)
                enable_recording=True,
            )

            # Create database record
            room = CircleCallRoom(
                family_file_id=family_file_id,
                child_id=child_id,
                circle_contact_id=circle_contact_id,
                daily_room_name=room_name,
                daily_room_url=daily_room["url"],
                recording_enabled=True,  # Always record for child safety
                aria_monitoring_enabled=True,  # Always monitor for child safety
                max_duration_minutes=60,
                is_active=True,
            )

            db.add(room)
            await db.commit()
            await db.refresh(room)

            logger.info(f"Created permanent circle call room {room_name}")
            return room

        except Exception as e:
            logger.error(f"Failed to create circle call room: {e}")
            capture_error(e)
            await db.rollback()
            raise

    async def create_call_session(
        self,
        db: AsyncSession,
        family_file_id: str,
        circle_contact_id: str,
        child_id: str,
        call_type: str,
        initiated_by_type: str,  # "circle_contact" or "child"
        initiated_by_id: str
    ) -> CircleCallSession:
        """
        Create new call session (bidirectional).

        Args:
            db: Database session
            family_file_id: Family file ID
            circle_contact_id: Circle contact ID
            child_id: Child ID
            call_type: "video" or "audio"
            initiated_by_type: "circle_contact" or "child"
            initiated_by_id: ID of initiator

        Returns:
            CircleCallSession instance

        Raises:
            ValueError: If permission validation fails
        """
        # Validate permission
        allowed, reason, permission = await self.validate_call_permission(
            db, circle_contact_id, child_id, call_type
        )

        if not allowed:
            raise ValueError(reason)

        # Get or create permanent room
        room = await self.get_or_create_room(db, circle_contact_id, child_id, family_file_id)

        # Create permission snapshot for audit trail
        permission_snapshot = {
            "can_video_call": permission.can_video_call,
            "can_voice_call": permission.can_voice_call,
            "allowed_start_time": permission.allowed_start_time.isoformat() if permission.allowed_start_time else None,
            "allowed_end_time": permission.allowed_end_time.isoformat() if permission.allowed_end_time else None,
            "allowed_days": permission.allowed_days,
            "max_call_duration_minutes": permission.max_call_duration_minutes,
            "require_parent_present": permission.require_parent_present,
        }

        # Create session
        session = CircleCallSession(
            family_file_id=family_file_id,
            room_id=room.id,
            child_id=child_id,
            circle_contact_id=circle_contact_id,
            call_type=call_type,
            status=CircleCallStatus.RINGING.value,
            initiated_by_id=initiated_by_id,
            initiated_by_type=initiated_by_type,
            daily_room_name=room.daily_room_name,
            daily_room_url=room.daily_room_url,
            initiated_at=datetime.utcnow(),
            aria_active=True,  # Always active for child safety
            aria_threshold=0.3,  # Stricter than parent calls (0.5)
            permission_snapshot=permission_snapshot,
        )

        db.add(session)
        await db.commit()
        await db.refresh(session)

        # Update room stats
        room.update_last_used()
        await db.commit()

        logger.info(f"Created circle call session {session.id} ({initiated_by_type} initiated)")
        return session

    async def join_call(
        self,
        db: AsyncSession,
        session_id: str,
        user_id: str,  # circle_contact_id or child_id
        user_name: str,
        user_type: str  # "circle_contact" or "child"
    ) -> Dict[str, Any]:
        """
        Join call session and get meeting token.

        Args:
            db: Database session
            session_id: Call session ID
            user_id: ID of user joining (contact or child)
            user_name: Display name
            user_type: "circle_contact" or "child"

        Returns:
            Dict with room_url and token
        """
        # Get session
        result = await db.execute(
            select(CircleCallSession).where(CircleCallSession.id == session_id)
        )
        session = result.scalar_one_or_none()
        if not session:
            raise ValueError(f"Call session {session_id} not found")

        # Generate meeting token
        is_audio_only = session.call_type == "audio"
        # Per-call duration is capped at the 2-hour KidSpace ceiling, even if a
        # parent's permission was set (or drifted) higher.
        requested_duration = session.permission_snapshot.get("max_call_duration_minutes") or 60
        max_duration = min(requested_duration, KIDSPACE_MAX_CALL_MINUTES)

        # Fail closed: the contact gets no token unless their speech monitor
        # exists. It starts its 45s clock now; the watchdog mutes and then ends
        # the call if the contact's device never starts sending audio.
        monitoring = None
        if user_type == "circle_contact":
            from app.services import call_monitor

            monitor = await call_monitor.start(
                db,
                policy="circle",
                family_file_id=session.family_file_id,
                room_name=session.daily_room_name,
                child_id=session.child_id,
                party_type="circle_contact",
                party_id=session.circle_contact_id,
                daily_user_id=str(user_id),
                circle_call_session_id=session.id,
            )
            monitoring = call_monitor.relay_info(monitor)

        # Neither the contact nor the child owns the room. Recording and
        # moderation are driven by the server through Daily's REST API.
        token = await self.daily_service.create_meeting_token(
            room_name=session.daily_room_name,
            user_name=user_name,
            user_id=str(user_id),
            is_owner=False,
            exp_minutes=max_duration,
            start_video_off=is_audio_only,
            permissions=dict(PARTICIPANT_PERMISSIONS),
        )

        # Update session status
        if session.status == CircleCallStatus.RINGING.value:
            # Recipient joined - mark as active
            session.joined_at = datetime.utcnow()
            session.start()  # Sets status to ACTIVE and started_at

        # Store token
        if user_type == "circle_contact":
            session.circle_contact_token = token
        else:
            session.child_token = token

        await db.commit()
        await db.refresh(session)

        logger.info(f"{user_type} {user_id} joined circle call session {session_id}")

        return {
            "session_id": session.id,
            "room_url": session.daily_room_url,
            "token": token,
            "call_type": session.call_type,
            "status": session.status,
            "monitoring": monitoring,
        }

    async def start_media(self, db: AsyncSession, session: CircleCallSession) -> Dict[str, Any]:
        """Start recording and (if the Daily plan has it) transcription.

        The two are independent: one failing never hides or blocks the other.
        A recording that did not start is written to the call's monitor record
        and the parents are told, so nothing claims the call was recorded.
        """
        from app.services import call_monitor

        recording_started, recording_error = False, None
        try:
            result = await self.daily_service.start_recording(
                room_name=session.daily_room_name, webhook_url=None
            )
            if isinstance(result, dict) and result.get("recording_disabled"):
                recording_error = str(result.get("reason") or "recording is not configured")
            else:
                recording_started = True
        except Exception as e:
            recording_error = str(e)
            capture_error(e)
        if recording_started:
            logger.info(f"Started recording for circle call session {session.id}")
        else:
            logger.error(f"Recording did NOT start for circle call {session.id}: {recording_error}")
            note = "Recording could not start. This call was not recorded."
            session.notes = f"{session.notes}\n{note}" if session.notes else note

        for monitor in await call_monitor.monitors_for_call(db, circle_call_session_id=session.id):
            await call_monitor.record_recording(db, monitor, recording_started, recording_error)

        # Daily-side transcription is optional (paid plans). Live moderation
        # does not depend on it: the contact's device relays its microphone.
        transcription_started = False
        try:
            result = await self.daily_service.start_transcription(room_name=session.daily_room_name)
            transcription_started = not (isinstance(result, dict) and result.get("transcription_disabled"))
        except Exception as e:
            logger.info(f"Daily transcription not started for circle call {session.id}: {e}")

        await db.commit()
        return {
            "recording_started": recording_started,
            "recording_error": recording_error,
            "transcription_started": transcription_started,
        }

    async def end_call(
        self,
        db: AsyncSession,
        session_id: str,
        terminated_by_aria: bool = False,
        termination_reason: Optional[str] = None
    ) -> CircleCallSession:
        """
        End call session.

        Args:
            db: Database session
            session_id: Call session ID
            terminated_by_aria: Whether ARIA terminated for safety
            termination_reason: Reason if ARIA terminated

        Returns:
            Updated CircleCallSession
        """
        # Get session
        result = await db.execute(
            select(CircleCallSession).where(CircleCallSession.id == session_id)
        )
        session = result.scalar_one_or_none()
        if not session:
            raise ValueError(f"Call session {session_id} not found")

        # End the session
        session.end(terminated_by_aria=terminated_by_aria, reason=termination_reason)

        # Close the speech monitor and send the parents their summary if
        # anything was flagged, missed, or not recorded.
        from app.services import call_monitor

        await call_monitor.finish_for_call(db, circle_call_session_id=session.id)

        await db.commit()
        await db.refresh(session)

        logger.info(
            f"Circle call session {session_id} ended "
            f"({'ARIA terminated' if terminated_by_aria else 'normal'})"
        )

        return session

    async def get_call_history(
        self,
        db: AsyncSession,
        family_file_id: str,
        limit: int = 20,
        offset: int = 0
    ) -> list[CircleCallSession]:
        """
        Get call history for family file (parents only).

        Args:
            db: Database session
            family_file_id: Family file ID
            limit: Max results
            offset: Pagination offset

        Returns:
            List of CircleCallSession
        """
        result = await db.execute(
            select(CircleCallSession)
            .where(CircleCallSession.family_file_id == family_file_id)
            .order_by(CircleCallSession.initiated_at.desc())
            .limit(limit)
            .offset(offset)
        )
        sessions = result.scalars().all()

        return list(sessions)


# Global singleton instance
circle_call_service = CircleCallService()
