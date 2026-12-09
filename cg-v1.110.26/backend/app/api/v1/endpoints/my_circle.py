"""
My Circle API endpoints for the child/contact communication portal.

My Circle provides:
- Room management (10 rooms per family)
- Circle user authentication (invite/accept/login)
- Child user authentication (PIN-based)
- Permission management
- Communication logging
"""

import logging
from datetime import datetime, timedelta
from typing import Optional, List
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.security import (
    create_access_token,
    get_current_child_user,
    get_current_circle_user,
    get_current_user,
    optional_security,
    participant_token,
)
from app.core.auth_cookies import (
    CHILD_COOKIE_NAME,
    CIRCLE_COOKIE_NAME,
    clear_child_cookie,
    clear_circle_cookie,
    set_child_cookie,
    set_circle_cookie,
)
from app.models.user import User
from app.models.family_file import FamilyFile
from app.models.child import Child
from app.models.circle import CircleContact
from app.models.kidcoms import (
    KidComsRoom,
    CircleUser,
    ChildUser,
    CirclePermission,
    KidComsCommunicationLog,
    RoomType,
)
from app.schemas.kidcoms import (
    # Room schemas
    KidComsRoomResponse,
    KidComsRoomListResponse,
    KidComsRoomAssignRequest,
    KidComsRoomUpdate,
    # Circle user schemas
    CircleUserInviteRequest,
    CircleUserCreateAndInviteRequest,
    CircleUserInviteResponse,
    CircleUserAcceptInviteRequest,
    CircleUserLoginRequest,
    CircleUserLoginResponse,
    CircleUserProfileResponse,
    CircleUserForgotPasswordRequest,
    CircleUserForgotPasswordResponse,
    CircleUserResetPasswordRequest,
    CircleUserResetPasswordResponse,
    # Child user schemas
    ChildUserSetupRequest,
    ChildUserUpdateRequest,
    ChildUserResponse,
    ChildUserLoginRequest,
    ChildUserLoginResponse,
    ChildUserListResponse,
    # Device setup schemas
    DeviceSetupCreateRequest,
    DeviceSetupCreateResponse,
    # Permission schemas
    CirclePermissionCreate,
    CirclePermissionUpdate,
    CirclePermissionResponse,
    CirclePermissionListResponse,
    # Communication log schemas
    KidComsCommunicationLogResponse,
    # Constants
    CHILD_AVATARS,
)
from app.services import my_circle as my_circle_service
from app.services.email import email_service
from app.services.push import push_service
from app.services.activity import ActivityService
from app.models.activity import ActivityType
from app.models.audit import EventLog
from app.models.case import Case
from app.core.config import settings

import hashlib
import json

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)

router = APIRouter()

CHILD_TOKEN_TTL = timedelta(hours=1)
# Circle contacts were told expires_in=3600 while the token used the 30-minute
# default; issue what we advertise (and what the session cookie lasts).
CIRCLE_TOKEN_TTL = timedelta(hours=1)

# Relationship types most likely to be another child in the family.
MINOR_PRONE_RELATIONSHIPS = {"sibling", "cousin"}


def circle_contact_age_refusal(relationship_type: Optional[str]) -> str:
    """Message shown when a would-be Circle contact hasn't confirmed 18+."""
    if (relationship_type or "").lower() in MINOR_PRONE_RELATIONSHIPS:
        return (
            "Circle contacts must be 18 or older. A brother, sister or cousin "
            "under 18 can't be a Circle contact. If you are 18 or older, "
            "confirm it to continue."
        )
    return (
        "Circle contacts must be 18 or older. Confirm you are 18 or older "
        "to create your account."
    )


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
        from sqlalchemy import func, desc as sql_desc

        # Find the case associated with this family file
        case_result = await db.execute(
            select(Case).where(Case.family_file_id == family_file_id).limit(1)
        )
        case = case_result.scalar_one_or_none()
        if not case:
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
            .order_by(sql_desc(EventLog.sequence_number))
            .limit(1)
        )
        previous_hash = prev_result.scalar_one_or_none()

        # Compute content hash
        from datetime import datetime as dt
        content_str = json.dumps(event_data, sort_keys=True, default=str)
        content_hash = hashlib.sha256(content_str.encode()).hexdigest()

        event_log = EventLog(
            event_type=event_type,
            case_id=str(case.id),
            actor_id=actor_id,
            event_timestamp=dt.utcnow(),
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


def _room_to_response(room: KidComsRoom, contact: Optional[CircleContact] = None) -> KidComsRoomResponse:
    """Convert KidComsRoom model to response schema."""
    is_reserved = room.room_type in [RoomType.PARENT_A.value, RoomType.PARENT_B.value]

    return KidComsRoomResponse(
        id=room.id,
        family_file_id=room.family_file_id,
        room_number=room.room_number,
        room_type=room.room_type,
        room_name=room.room_name,
        assigned_to_id=room.assigned_to_id,
        assigned_contact_name=contact.contact_name if contact else None,
        assigned_contact_relationship=contact.relationship_type if contact else None,
        daily_room_name=room.daily_room_name,
        daily_room_url=room.daily_room_url,
        is_active=room.is_active,
        is_reserved=is_reserved,
        is_assigned=room.assigned_to_id is not None,
        created_at=room.created_at,
        updated_at=room.updated_at,
    )


async def _visible_permissions(db: AsyncSession, circle_user: CircleUser) -> List[CirclePermission]:
    """What the signed-in Circle contact may see: nothing before both parents
    approve (family approval mode), only their own children, only children
    with parental consent. See my_circle_service.visible_permissions_for_contact."""
    contact = (
        await db.execute(
            select(CircleContact).where(CircleContact.id == circle_user.circle_contact_id)
        )
    ).scalar_one_or_none()
    return await my_circle_service.visible_permissions_for_contact(db, contact)


async def _visible_permission_for_child(
    db: AsyncSession, circle_user: CircleUser, child_id: str
) -> Optional[CirclePermission]:
    for permission in await _visible_permissions(db, circle_user):
        if str(permission.child_id) == str(child_id):
            return permission
    return None


def _permission_to_response(
    permission: CirclePermission,
    contact: Optional[CircleContact] = None,
    child: Optional[Child] = None,
    tz_name: Optional[str] = None,
) -> CirclePermissionResponse:
    """Convert CirclePermission model to response schema."""
    return CirclePermissionResponse(
        id=permission.id,
        circle_contact_id=permission.circle_contact_id,
        child_id=permission.child_id,
        family_file_id=permission.family_file_id,
        can_video_call=permission.can_video_call,
        can_voice_call=permission.can_voice_call,
        can_chat=permission.can_chat,
        can_theater=permission.can_theater,
        allowed_days=permission.allowed_days,
        allowed_start_time=permission.allowed_start_time,
        allowed_end_time=permission.allowed_end_time,
        is_within_allowed_time=permission.is_within_allowed_time(tz_name=tz_name),
        max_call_duration_minutes=permission.max_call_duration_minutes,
        require_parent_present=permission.require_parent_present,
        set_by_parent_id=permission.set_by_parent_id,
        created_at=permission.created_at,
        updated_at=permission.updated_at,
        contact_name=contact.contact_name if contact else None,
        child_name=child.display_name if child else None,
    )


def _child_user_to_response(child_user: ChildUser, child: Optional[Child] = None) -> ChildUserResponse:
    """Convert ChildUser model to response schema."""
    return ChildUserResponse(
        id=child_user.id,
        child_id=child_user.child_id,
        family_file_id=child_user.family_file_id,
        username=child_user.username,
        avatar_id=child_user.avatar_id,
        is_active=child_user.is_active,
        last_login=child_user.last_login,
        created_at=child_user.created_at,
        updated_at=child_user.updated_at,
        child_name=child.display_name if child else None,
        child_photo_url=child.photo_url if child else None,
    )


# ============================================================
# Room Management Endpoints
# ============================================================

@router.get(
    "/rooms/{family_file_id}",
    response_model=KidComsRoomListResponse,
    summary="Get all rooms",
    description="Get all 10 rooms for a family file."
)
async def get_family_rooms(
    family_file_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get all 10 rooms for a family file.

    - Rooms 1-2 are reserved for parents
    - Rooms 3-10 can be assigned to circle contacts
    """
    await get_family_file_with_access(db, family_file_id, current_user.id)

    rooms = await my_circle_service.get_family_rooms(db, family_file_id)

    # Get contact info for assigned rooms
    items = []
    assigned_count = 0
    available_count = 0

    for room in rooms:
        contact = None
        if room.assigned_to_id:
            contact_result = await db.execute(
                select(CircleContact).where(CircleContact.id == room.assigned_to_id)
            )
            contact = contact_result.scalar_one_or_none()
            assigned_count += 1
        elif room.room_type == RoomType.CIRCLE.value:
            available_count += 1

        items.append(_room_to_response(room, contact))

    return KidComsRoomListResponse(
        items=items,
        total=len(rooms),
        assigned_count=assigned_count,
        available_count=available_count,
    )


@router.put(
    "/rooms/{room_id}/assign",
    response_model=KidComsRoomResponse,
    summary="Assign room to contact",
    description="Assign a circle contact to a room."
)
async def assign_room_to_contact(
    room_id: str,
    assign_data: KidComsRoomAssignRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Assign a circle contact to a room.

    - Only rooms 3-10 can be assigned (not parent rooms)
    - Contact must exist and be active
    """
    # Get room first
    room = await my_circle_service.get_room_by_id(db, room_id)
    if not room:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room not found"
        )

    # Verify access
    await get_family_file_with_access(db, room.family_file_id, current_user.id)

    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, room.family_file_id, "circle")

    try:
        room = await my_circle_service.assign_room_to_contact(
            db,
            room_id=room_id,
            circle_contact_id=assign_data.circle_contact_id,
            room_name=assign_data.room_name,
        )
        await db.commit()

        # Get contact info for response
        contact_result = await db.execute(
            select(CircleContact).where(CircleContact.id == assign_data.circle_contact_id)
        )
        contact = contact_result.scalar_one_or_none()

        return _room_to_response(room, contact)
    except ValueError as e:
        logger.error(f"Failed to assign room: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.delete(
    "/rooms/{room_id}/unassign",
    response_model=KidComsRoomResponse,
    summary="Unassign room",
    description="Remove a contact from a room."
)
async def unassign_room(
    room_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Remove a contact assignment from a room."""
    room = await my_circle_service.get_room_by_id(db, room_id)
    if not room:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room not found"
        )

    await get_family_file_with_access(db, room.family_file_id, current_user.id)

    try:
        room = await my_circle_service.unassign_room(db, room_id)
        await db.commit()
        return _room_to_response(room)
    except ValueError as e:
        logger.error(f"Failed to unassign room: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.put(
    "/rooms/{room_id}",
    response_model=KidComsRoomResponse,
    summary="Update room",
    description="Update room name or status."
)
async def update_room(
    room_id: str,
    update_data: KidComsRoomUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Update a room's name or status."""
    room = await my_circle_service.get_room_by_id(db, room_id)
    if not room:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room not found"
        )

    await get_family_file_with_access(db, room.family_file_id, current_user.id)

    # Update fields
    if update_data.room_name is not None:
        room.room_name = update_data.room_name
    if update_data.is_active is not None:
        room.is_active = update_data.is_active

    await db.commit()
    await db.refresh(room)

    # Get contact if assigned
    contact = None
    if room.assigned_to_id:
        contact_result = await db.execute(
            select(CircleContact).where(CircleContact.id == room.assigned_to_id)
        )
        contact = contact_result.scalar_one_or_none()

    return _room_to_response(room, contact)


# ============================================================
# Circle User Authentication Endpoints
# ============================================================

async def _ask_other_parent_to_approve(
    db: AsyncSession,
    family_file: FamilyFile,
    inviter: User,
    contact: CircleContact,
    child_names: List[str],
) -> None:
    """Tell the other parent a new Circle contact is waiting for their approval.

    Best-effort: a notification failure never undoes the invite.
    """
    other_id = (
        family_file.parent_b_id
        if str(family_file.parent_a_id) == str(inviter.id)
        else family_file.parent_a_id
    )
    if not other_id:
        return
    inviter_name = (inviter.first_name or "").strip() or "Your co-parent"
    who = ", ".join(child_names) if child_names else "your children"
    try:
        from app.services.notification_service import notification_service

        await notification_service.create(
            db=db,
            user_id=str(other_id),
            notification_type="circle_invite",
            title=f"Approve {contact.contact_name} for the Circle?",
            body=(
                f"{inviter_name} invited {contact.contact_name} to talk with {who}. "
                "They can't message or call until you approve."
            ),
            action_url=f"/family-files/{family_file.id}/my-circle?tab=contacts",
            family_file_id=str(family_file.id),
            metadata={"circle_contact_id": str(contact.id), "cta_text": "Review"},
        )
    except Exception as e:  # pragma: no cover - best effort
        logger.error(f"Failed to ask the other parent to approve a circle contact: {e}")
        capture_error(e)


@router.post(
    "/circle-users/invite",
    response_model=CircleUserInviteResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Invite circle contact",
    description="Send invitation for a circle contact to create their account."
)
async def invite_circle_user(
    invite_data: CircleUserInviteRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Create and send an invitation for a circle contact to register.

    - Contact must have an email address
    - Invitation is valid for 7 days
    """
    # Get the contact first
    contact_result = await db.execute(
        select(CircleContact).where(CircleContact.id == invite_data.circle_contact_id)
    )
    contact = contact_result.scalar_one_or_none()

    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Circle contact not found"
        )

    # Verify parent has access to this family
    await get_family_file_with_access(db, contact.family_file_id, current_user.id)

    if not contact.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This contact was removed. Add them again to send a new invite.",
        )

    # Default permissions for the contact's children: the one child they were
    # added for, else every child in the family (if not already created).
    children_query = select(Child).where(Child.family_file_id == contact.family_file_id)
    if contact.child_id:
        children_query = children_query.where(Child.id == contact.child_id)
    children_result = await db.execute(children_query)
    children = children_result.scalars().all()

    for child in children:
        # Check if permission already exists
        existing_permission = await db.execute(
            select(CirclePermission).where(
                and_(
                    CirclePermission.circle_contact_id == contact.id,
                    CirclePermission.child_id == child.id
                )
            )
        )
        if not existing_permission.scalar_one_or_none():
            permission = CirclePermission(
                circle_contact_id=contact.id,
                child_id=child.id,
                family_file_id=contact.family_file_id,
                can_video_call=True,
                can_voice_call=True,
                can_chat=True,
                can_theater=True,
                set_by_parent_id=current_user.id,
            )
            db.add(permission)

    base_url = settings.FRONTEND_URL

    # Check if circle user already exists
    existing_user_result = await db.execute(
        select(CircleUser).where(CircleUser.circle_contact_id == contact.id)
    )
    existing_circle_user = existing_user_result.scalar_one_or_none()

    # If user already accepted invite, return login URL instead
    if existing_circle_user and existing_circle_user.invite_accepted_at:
        await db.commit()  # Commit any permission changes
        login_url = f"{base_url}/my-circle/contact"
        return CircleUserInviteResponse(
            id=existing_circle_user.id,
            circle_contact_id=existing_circle_user.circle_contact_id,
            email=existing_circle_user.email,
            invite_token="",  # No token needed for login
            invite_url=login_url,  # Return login URL instead
            invite_expires_at=None,
            contact_name=contact.contact_name,
            relationship_type=contact.relationship_type,
            room_number=contact.room_number,
        )

    try:
        try:
            circle_user = await my_circle_service.create_circle_user_invite(
                db,
                circle_contact_id=invite_data.circle_contact_id,
                base_url=base_url,
            )
        except my_circle_service.CircleEmailInUse as e:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e))
        await db.commit()

        # Build invite URL
        invite_url = f"{base_url}/my-circle/accept-invite?token={circle_user.invite_token}"

        # Get children names for email
        children_result = await db.execute(
            select(Child).where(Child.family_file_id == contact.family_file_id)
        )
        children = children_result.scalars().all()
        child_name = children[0].display_name if children else "your family's children"

        # Send invitation email
        inviter_name = f"{current_user.first_name} {current_user.last_name}".strip() or "A parent"
        await email_service.send_circle_invitation(
            to_email=circle_user.email,
            to_name=contact.contact_name,
            inviter_name=inviter_name,
            child_name=child_name,
            invitation_link=invite_url,
            relationship=contact.relationship_type or "family member",
        )
        logger.info(f"Circle invitation email sent to {circle_user.email}")

        # Court-evidence EventLog entry
        await _create_event_log(
            db=db,
            family_file_id=contact.family_file_id,
            event_type="circle_contact_invited",
            category="custody",
            actor_id=str(current_user.id),
            related_resource_type="circle_contact",
            related_resource_id=str(contact.id),
            event_data={
                "contact_name": contact.contact_name,
                "contact_email": circle_user.email,
                "relationship_type": contact.relationship_type,
                "invited_by": inviter_name,
                "room_number": contact.room_number,
            },
        )

        # Activity feed entry
        try:
            await ActivityService.create_activity(
                db=db,
                family_file_id=contact.family_file_id,
                activity_type=ActivityType.CIRCLE_CONTACT_ADDED.value,
                actor_id=str(current_user.id),
                actor_name=inviter_name,
                subject_type="circle_contact",
                subject_id=str(contact.id),
                subject_name=contact.contact_name,
                title=f"{inviter_name} invited {contact.contact_name} to the circle",
                description=f"Invitation sent to {circle_user.email}",
            )
        except Exception as e:
            logger.error(f"Failed to log circle invite activity: {e}")
            capture_error(e)

        await db.commit()

        return CircleUserInviteResponse(
            id=circle_user.id,
            circle_contact_id=circle_user.circle_contact_id,
            email=circle_user.email,
            invite_token=circle_user.invite_token,
            invite_url=invite_url,
            invite_expires_at=circle_user.invite_expires_at,
            contact_name=contact.contact_name,
            relationship_type=contact.relationship_type,
            room_number=contact.room_number,
        )
    except ValueError as e:
        logger.error(f"Failed to invite circle user: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.post(
    "/circle-users/create-and-invite",
    response_model=CircleUserInviteResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create contact and send invite",
    description="Create a new circle contact and send them an invitation to join."
)
async def create_and_invite_circle_user(
    invite_data: CircleUserCreateAndInviteRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Create a new circle contact and send an invitation in one call.

    - Creates the CircleContact record
    - Assigns them to a room (if specified)
    - Sends invitation email
    - Returns invite token for sharing
    """
    # Verify parent has access to this family
    family_file = await get_family_file_with_access(
        db, invite_data.family_file_id, current_user.id
    )

    # Gate: My Circle is a Complete-plan feature and is capped per plan.
    from app.services.feature_gate import feature_gate
    await feature_gate.enforce_circle_contact_limit(db, current_user, invite_data.family_file_id)

    # Which children: the ones asked for (all must be in this family), else all.
    children_result = await db.execute(
        select(Child).where(Child.family_file_id == invite_data.family_file_id)
    )
    family_children = list(children_result.scalars().all())
    if invite_data.child_ids:
        wanted = {str(c) for c in invite_data.child_ids}
        children = [c for c in family_children if str(c.id) in wanted]
        if len(children) != len(wanted):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Child not found in this family file",
            )
    else:
        children = family_children

    # Rooms are created the first time the family's Circle is opened; make
    # sure they exist before looking for a free one.
    await my_circle_service.get_family_rooms(db, invite_data.family_file_id)

    # Determine room number
    room_number = invite_data.room_number
    if not room_number:
        # Find first available room (3-10). A room held by a contact who was
        # removed or blocked is free again (blocking keeps the row, and rooms
        # of contacts deactivated before removals freed them stayed taken).
        rooms_result = await db.execute(
            select(KidComsRoom)
            .outerjoin(CircleContact, CircleContact.id == KidComsRoom.assigned_to_id)
            .where(KidComsRoom.family_file_id == invite_data.family_file_id)
            .where(KidComsRoom.room_number >= 3)
            .where(
                (KidComsRoom.assigned_to_id.is_(None))
                | (CircleContact.id.is_(None))
                | (CircleContact.is_active.is_(False))
            )
            .order_by(KidComsRoom.room_number)
            .limit(1)
        )
        available_room = rooms_result.scalar_one_or_none()
        if not available_room:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No available rooms. All rooms (3-10) are assigned."
            )
        room_number = available_room.room_number

    try:
        # Create the circle contact
        contact = CircleContact(
            family_file_id=invite_data.family_file_id,
            child_id=children[0].id if invite_data.child_ids and len(children) == 1 else None,
            contact_name=invite_data.contact_name,
            contact_email=my_circle_service.normalize_email(invite_data.email),
            relationship_type=invite_data.relationship_type,
            room_number=room_number,
            added_by=current_user.id,
            is_active=True,
        )
        # The inviting parent approves by inviting (as POST /circle/ does);
        # the other parent still has to approve (family approval mode).
        if str(family_file.parent_a_id) == str(current_user.id):
            contact.approved_by_parent_a_at = datetime.utcnow()
        else:
            contact.approved_by_parent_b_at = datetime.utcnow()
        db.add(contact)
        await db.flush()  # Get the ID

        # Assign to room
        room_result = await db.execute(
            select(KidComsRoom)
            .where(KidComsRoom.family_file_id == invite_data.family_file_id)
            .where(KidComsRoom.room_number == room_number)
        )
        room = room_result.scalar_one_or_none()
        holder_active = False
        if room and room.assigned_to_id and room.assigned_to_id != contact.id:
            holder_active = bool(
                (
                    await db.execute(
                        select(CircleContact.is_active).where(
                            CircleContact.id == room.assigned_to_id
                        )
                    )
                ).scalar_one_or_none()
            )
        if holder_active:
            # Never take a room from another (active) contact.
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Room {room_number} is already in use. Choose another room.",
            )
        if room:
            room.assigned_to_id = contact.id
            room.room_name = invite_data.contact_name

        # Default permissions for the chosen children only
        for child in children:
            permission = CirclePermission(
                circle_contact_id=contact.id,
                child_id=child.id,
                family_file_id=invite_data.family_file_id,
                can_video_call=True,
                can_voice_call=True,
                can_chat=True,
                can_theater=True,
                set_by_parent_id=current_user.id,
            )
            db.add(permission)

        # Create the invite
        base_url = settings.FRONTEND_URL if hasattr(settings, 'FRONTEND_URL') else "http://localhost:3000"
        try:
            circle_user = await my_circle_service.create_circle_user_invite(
                db,
                circle_contact_id=contact.id,
                base_url=base_url,
            )
        except my_circle_service.CircleEmailInUse as e:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e))

        await db.commit()

        await _ask_other_parent_to_approve(
            db, family_file, current_user, contact,
            [c.first_name for c in children if c.first_name],
        )

        # Build invite URL
        invite_url = f"{base_url}/my-circle/accept-invite?token={circle_user.invite_token}"

        # Get child name for email (use first child or generic)
        child_name = children[0].display_name if children else "your family's children"

        # Send invitation email
        inviter_name = f"{current_user.first_name} {current_user.last_name}".strip() or "A parent"
        await email_service.send_circle_invitation(
            to_email=circle_user.email,
            to_name=invite_data.contact_name,
            inviter_name=inviter_name,
            child_name=child_name,
            invitation_link=invite_url,
            relationship=invite_data.relationship_type or "family member",
        )
        logger.info(f"Circle invitation email sent to {invite_data.email}")

        # Court-evidence EventLog entry
        await _create_event_log(
            db=db,
            family_file_id=invite_data.family_file_id,
            event_type="circle_contact_invited",
            category="custody",
            actor_id=str(current_user.id),
            related_resource_type="circle_contact",
            related_resource_id=str(contact.id),
            event_data={
                "contact_name": invite_data.contact_name,
                "contact_email": invite_data.email,
                "relationship_type": invite_data.relationship_type,
                "invited_by": inviter_name,
                "room_number": contact.room_number,
            },
        )

        # Activity feed entry
        try:
            await ActivityService.create_activity(
                db=db,
                family_file_id=invite_data.family_file_id,
                activity_type=ActivityType.CIRCLE_CONTACT_ADDED.value,
                actor_id=str(current_user.id),
                actor_name=inviter_name,
                subject_type="circle_contact",
                subject_id=str(contact.id),
                subject_name=invite_data.contact_name,
                title=f"{inviter_name} invited {invite_data.contact_name} to the circle",
                description=f"Invitation sent to {invite_data.email}",
            )
        except Exception as e:
            logger.error(f"Failed to log circle invite activity: {e}")
            capture_error(e)

        await db.commit()

        return CircleUserInviteResponse(
            id=circle_user.id,
            circle_contact_id=circle_user.circle_contact_id,
            email=circle_user.email,
            invite_token=circle_user.invite_token,
            invite_url=invite_url,
            invite_expires_at=circle_user.invite_expires_at,
            contact_name=contact.contact_name,
            relationship_type=contact.relationship_type or "",
            room_number=contact.room_number,
        )
    except ValueError as e:
        logger.error(f"Failed to create and invite circle user: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.post(
    "/circle-users/{circle_contact_id}/resend-invite",
    response_model=CircleUserInviteResponse,
    summary="Resend circle invitation",
    description="Resend the invitation email to a circle contact."
)
async def resend_circle_invite(
    circle_contact_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Resend an invitation email to a circle contact.

    - Generates a new invite token if expired
    - Sends a fresh invitation email
    """
    # Get the contact
    contact_result = await db.execute(
        select(CircleContact).where(CircleContact.id == circle_contact_id)
    )
    contact = contact_result.scalar_one_or_none()

    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Circle contact not found"
        )

    # Verify parent has access
    await get_family_file_with_access(db, contact.family_file_id, current_user.id)

    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, contact.family_file_id, "circle")

    if not contact.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This contact was removed. Add them again to send a new invite.",
        )

    # Get the circle user
    circle_user_result = await db.execute(
        select(CircleUser).where(CircleUser.circle_contact_id == circle_contact_id)
    )
    circle_user = circle_user_result.scalar_one_or_none()

    if not circle_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No invitation found for this contact. Create a new invite first."
        )

    if circle_user.invite_accepted_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This contact has already accepted their invitation and can log in."
        )

    # Generate new token if expired
    if circle_user.is_invite_expired:
        import secrets
        circle_user.invite_token = secrets.token_urlsafe(32)
        circle_user.invite_expires_at = datetime.utcnow() + timedelta(days=7)
        await db.commit()

    base_url = settings.FRONTEND_URL
    invite_url = f"{base_url}/my-circle/accept-invite?token={circle_user.invite_token}"

    # Get child name for email
    children_result = await db.execute(
        select(Child).where(Child.family_file_id == contact.family_file_id)
    )
    children = children_result.scalars().all()
    child_name = children[0].display_name if children else "your family's children"

    # Send invitation email
    inviter_name = f"{current_user.first_name} {current_user.last_name}".strip() or "A parent"
    await email_service.send_circle_invitation(
        to_email=circle_user.email,
        to_name=contact.contact_name,
        inviter_name=inviter_name,
        child_name=child_name,
        invitation_link=invite_url,
        relationship=contact.relationship_type or "family member",
    )
    logger.info(f"Circle invitation email resent to {circle_user.email}")

    return CircleUserInviteResponse(
        id=circle_user.id,
        circle_contact_id=circle_user.circle_contact_id,
        email=circle_user.email,
        invite_token=circle_user.invite_token,
        invite_url=invite_url,
        invite_expires_at=circle_user.invite_expires_at,
        contact_name=contact.contact_name,
        relationship_type=contact.relationship_type,
        room_number=contact.room_number,
    )


@router.post(
    "/circle-users/accept-invite",
    response_model=CircleUserLoginResponse,
    summary="Accept circle invitation",
    description="Accept an invitation and set up the circle user account."
)
async def accept_circle_invite(
    accept_data: CircleUserAcceptInviteRequest,
    db: AsyncSession = Depends(get_db),
    response: Response = None,  # type: ignore[assignment]  # injected by FastAPI
):
    """
    Accept a circle invitation and set password.

    - Validates passwords match
    - Returns access token on success
    """
    if accept_data.password != accept_data.confirm_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Passwords do not match"
        )

    # Age gate: Circle contacts must be adults. Refuse before the invite is
    # consumed so an adult can still use the same link.
    if not accept_data.age_attested:
        pending = await my_circle_service.get_circle_user_by_invite_token(
            db, accept_data.invite_token
        )
        relationship_type = None
        if pending is not None:
            relationship_type = (
                await db.execute(
                    select(CircleContact.relationship_type).where(
                        CircleContact.id == pending.circle_contact_id
                    )
                )
            ).scalar_one_or_none()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=circle_contact_age_refusal(relationship_type),
        )

    # Plan: Circle (Complete) must be on for the inviting family. Checked
    # before the invite is consumed so the link still works after an upgrade.
    pending_invite = await my_circle_service.get_circle_user_by_invite_token(
        db, accept_data.invite_token
    )
    if pending_invite is not None:
        from app.core.security import _circle_family_id
        from app.services.feature_gate import ensure_circle_surface

        await ensure_circle_surface(db, await _circle_family_id(db, pending_invite))

    try:
        circle_user = await my_circle_service.accept_circle_invite(
            db,
            invite_token=accept_data.invite_token,
            password=accept_data.password,
        )
        circle_user.age_attested_at = datetime.utcnow()
        await db.commit()

        # Get contact info
        contact_result = await db.execute(
            select(CircleContact)
            .options(selectinload(CircleContact.permissions))
            .where(CircleContact.id == circle_user.circle_contact_id)
        )
        contact = contact_result.scalar_one_or_none()

        # Get children this contact can communicate with
        child_ids = []
        if contact and contact.permissions:
            child_ids = [p.child_id for p in contact.permissions]

        # Generate access token
        token_data = {
            "sub": circle_user.id,
            "type": "circle_user",
            "contact_id": circle_user.circle_contact_id,
            "family_file_id": contact.family_file_id if contact else None,
        }
        token = create_access_token(token_data, expires_delta=CIRCLE_TOKEN_TTL)

        # Notify the inviting parent(s) that the invite was accepted
        contact_name = contact.contact_name if contact else "A contact"
        family_file_id = contact.family_file_id if contact else None

        if family_file_id:
            try:
                ff_result = await db.execute(
                    select(FamilyFile).where(FamilyFile.id == family_file_id)
                )
                family_file = ff_result.scalar_one_or_none()
                if family_file:
                    # Notify both parents
                    for parent_id in [family_file.parent_a_id, family_file.parent_b_id]:
                        if parent_id:
                            try:
                                await push_service.send_notification(
                                    db=db,
                                    user_id=parent_id,
                                    title="Circle Invite Accepted",
                                    body=f"Your circle invitation was accepted by {contact_name}",
                                    url=f"/family-files/{family_file_id}/my-circle?tab=contacts",
                                    tag=f"circle-invite-accepted-{circle_user.circle_contact_id}",
                                    data={
                                        "type": "circle_invite_accepted",
                                        "contact_id": str(circle_user.circle_contact_id),
                                        "contact_name": contact_name,
                                    },
                                )
                            except Exception as e:
                                logger.error(f"Failed to send invite-accepted notification to parent {parent_id}: {e}")
                                capture_error(e)
            except Exception as e:
                logger.error(f"Failed to send invite-accepted notifications: {e}")
                capture_error(e)

            # Court-evidence EventLog entry
            await _create_event_log(
                db=db,
                family_file_id=family_file_id,
                event_type="circle_invite_accepted",
                category="custody",
                actor_id=str(circle_user.circle_contact_id),
                related_resource_type="circle_contact",
                related_resource_id=str(circle_user.circle_contact_id),
                event_data={
                    "contact_name": contact_name,
                    "contact_email": circle_user.email,
                    "accepted_at": datetime.utcnow().isoformat(),
                },
            )

            # Activity feed entry
            try:
                await ActivityService.create_activity(
                    db=db,
                    family_file_id=family_file_id,
                    activity_type=ActivityType.CIRCLE_INVITE_ACCEPTED.value,
                    actor_id=str(circle_user.circle_contact_id),
                    actor_name=contact_name,
                    subject_type="circle_contact",
                    subject_id=str(circle_user.circle_contact_id),
                    subject_name=contact_name,
                    title=f"{contact_name} accepted the circle invitation",
                    description=f"{contact_name} can now communicate with children in the circle",
                )
            except Exception as e:
                logger.error(f"Failed to log circle invite-accepted activity: {e}")
                capture_error(e)

            await db.commit()

        # The session token goes only into the HttpOnly cookie, never to JS.
        if response is not None:
            set_circle_cookie(response, token, int(CIRCLE_TOKEN_TTL.total_seconds()))
        return CircleUserLoginResponse(
            token_type="cookie",
            expires_in=int(CIRCLE_TOKEN_TTL.total_seconds()),
            user_id=circle_user.id,
            circle_contact_id=circle_user.circle_contact_id,
            contact_name=contact.contact_name if contact else "",
            family_file_id=contact.family_file_id if contact else "",
            child_ids=child_ids,
        )
    except ValueError as e:
        # The service's reasons are written for the person holding the link
        # (expired / already used / withdrawn); show them rather than a
        # generic error.
        logger.info(f"Circle invite not accepted: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{e}. Ask the parent who invited you to send a new invite.",
        )


@router.post(
    "/circle-users/login",
    response_model=CircleUserLoginResponse,
    summary="Circle user login",
    description="Login with email and password for circle users."
)
async def circle_user_login(
    login_data: CircleUserLoginRequest,
    db: AsyncSession = Depends(get_db),
    response: Response = None,  # type: ignore[assignment]  # injected by FastAPI
):
    """
    Authenticate a circle user and return access token.
    """
    circle_user = await my_circle_service.authenticate_circle_user(
        db,
        email=login_data.email,
        password=login_data.password,
    )

    if not circle_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password"
        )

    await db.commit()  # Save last_login update

    # Get contact info
    contact_result = await db.execute(
        select(CircleContact)
        .options(selectinload(CircleContact.permissions))
        .where(CircleContact.id == circle_user.circle_contact_id)
    )
    contact = contact_result.scalar_one_or_none()

    # Plan: Circle (Complete) must be on for the contact's family.
    if contact is not None:
        from app.services.feature_gate import ensure_circle_surface
        await ensure_circle_surface(db, contact.family_file_id)

    # Get children this contact can communicate with
    child_ids = []
    if contact and contact.permissions:
        child_ids = [p.child_id for p in contact.permissions]

    # Generate access token
    token_data = {
        "sub": circle_user.id,
        "type": "circle_user",
        "contact_id": circle_user.circle_contact_id,
        "family_file_id": contact.family_file_id if contact else None,
    }
    token = create_access_token(token_data, expires_delta=CIRCLE_TOKEN_TTL)

    # The session token goes only into the HttpOnly cookie, never to JS.
    if response is not None:
        set_circle_cookie(response, token, int(CIRCLE_TOKEN_TTL.total_seconds()))
    return CircleUserLoginResponse(
        token_type="cookie",
        expires_in=int(CIRCLE_TOKEN_TTL.total_seconds()),
        user_id=circle_user.id,
        circle_contact_id=circle_user.circle_contact_id,
        contact_name=contact.contact_name if contact else "",
        family_file_id=contact.family_file_id if contact else "",
        child_ids=child_ids,
        terms_accepted=circle_user.terms_accepted_at is not None,
        terms_accepted_at=circle_user.terms_accepted_at,
    )


@router.post(
    "/circle-users/forgot-password",
    response_model=CircleUserForgotPasswordResponse,
    summary="Request password reset",
    description="Request a password reset email for a circle user."
)
async def forgot_password(
    request_data: CircleUserForgotPasswordRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    Request a password reset for a circle user.

    - Sends a reset link to the email if it exists
    - Returns success message regardless of whether email exists (security)
    """
    circle_user = await my_circle_service.create_password_reset_token(
        db,
        email=request_data.email,
    )

    if circle_user:
        await db.commit()

        # Get contact info for email
        contact_result = await db.execute(
            select(CircleContact).where(CircleContact.id == circle_user.circle_contact_id)
        )
        contact = contact_result.scalar_one_or_none()
        contact_name = contact.contact_name if contact else "Circle Member"

        # Build reset URL
        base_url = settings.FRONTEND_URL
        reset_url = f"{base_url}/my-circle/reset-password?token={circle_user.password_reset_token}"

        # Send password reset email
        try:
            await email_service.send_password_reset(
                to_email=circle_user.email,
                to_name=contact_name,
                reset_link=reset_url,
            )
            logger.info(f"Password reset email sent to {circle_user.email}")
        except Exception as e:
            logger.error(f"Failed to send password reset email: {e}")
            capture_error(e)
            # Don't expose email sending failures to client

    # Always return success (security best practice)
    return CircleUserForgotPasswordResponse(
        message="If an account exists with this email, a password reset link has been sent.",
        email_sent=True,
    )


@router.post(
    "/circle-users/reset-password",
    response_model=CircleUserResetPasswordResponse,
    summary="Reset password",
    description="Reset password using a reset token."
)
async def reset_password(
    request_data: CircleUserResetPasswordRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    Reset a circle user's password using a reset token.

    - Token must be valid and not expired
    - Passwords must match
    """
    if request_data.password != request_data.confirm_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Passwords do not match"
        )

    try:
        await my_circle_service.reset_password(
            db,
            reset_token=request_data.reset_token,
            new_password=request_data.password,
        )
        await db.commit()

        return CircleUserResetPasswordResponse(
            message="Password has been reset successfully. You can now log in.",
            success=True,
        )
    except ValueError as e:
        logger.info(f"Circle password reset refused: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{e}. Request a new reset link.",
        )


@router.get(
    "/circle-users/{reset_token}/reset-info",
    summary="Get reset token info",
    description="Validate a password reset token and get user info."
)
async def get_reset_token_info(
    reset_token: str,
    db: AsyncSession = Depends(get_db)
):
    """Validate a password reset token before showing the reset form."""
    circle_user = await my_circle_service.get_circle_user_by_reset_token(db, reset_token)

    if not circle_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid password reset token"
        )

    if circle_user.is_password_reset_expired:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password reset token has expired"
        )

    # Get contact info
    contact = circle_user.circle_contact

    return {
        "valid": True,
        "email": circle_user.email,
        "contact_name": contact.contact_name if contact else None,
    }


@router.get(
    "/circle-users/{invite_token}/info",
    summary="Get invite info",
    description="Get information about a circle invite before accepting."
)
async def get_circle_invite_info(
    invite_token: str,
    db: AsyncSession = Depends(get_db)
):
    """Get info about a circle invitation (for the accept-invite page)."""
    circle_user = await my_circle_service.get_circle_user_by_invite_token(db, invite_token)

    if not circle_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid or expired invite token"
        )

    if circle_user.invite_accepted_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invitation has already been accepted"
        )

    if circle_user.is_invite_expired:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invitation has expired"
        )

    # Get contact info
    contact = circle_user.circle_contact
    if contact is None or not contact.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This invitation was withdrawn"
        )

    return {
        "email": circle_user.email,
        "contact_name": contact.contact_name if contact else None,
        "relationship_type": contact.relationship_type if contact else None,
        "invite_expires_at": circle_user.invite_expires_at,
    }


@router.get(
    "/circle-users/me/permissions",
    response_model=CirclePermissionListResponse,
    summary="Get my permissions",
    description="Get all permissions for the authenticated circle user."
)
async def get_my_circle_permissions(
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get permissions for the authenticated circle user.

    This endpoint allows circle contacts to see which children they can
    communicate with and what permissions they have for each child.
    """
    # Get the circle contact
    contact_result = await db.execute(
        select(CircleContact)
        .where(CircleContact.id == current_circle_user.circle_contact_id)
    )
    contact = contact_result.scalar_one_or_none()

    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Circle contact not found"
        )

    # Only what the parents have approved (see _visible_permissions).
    permissions = await _visible_permissions(db, current_circle_user)
    tz_name = await my_circle_service.family_timezone_name(db, contact.family_file_id)

    items = [_permission_to_response(p, contact, p.child, tz_name=tz_name) for p in permissions]

    return CirclePermissionListResponse(
        items=items,
        total=len(items),
    )


@router.get(
    "/circle-users/me/profile",
    response_model=CircleUserProfileResponse,
    summary="Get my profile",
    description="Get profile information for the authenticated circle user."
)
async def get_my_circle_profile(
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get profile information for the authenticated circle user.
    """
    # Get the circle contact
    contact_result = await db.execute(
        select(CircleContact)
        .where(CircleContact.id == current_circle_user.circle_contact_id)
    )
    contact = contact_result.scalar_one_or_none()

    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Circle contact not found"
        )

    # Get permissions and children (only what the parents have approved)
    permissions = await _visible_permissions(db, current_circle_user)

    children_list = []
    permissions_list = []
    for permission in permissions:
        child = permission.child
        if child:
            age = None
            if child.date_of_birth:
                today = datetime.utcnow().date()
                age = today.year - child.date_of_birth.year - (
                    (today.month, today.day) < (child.date_of_birth.month, child.date_of_birth.day)
                )
            children_list.append({
                "id": child.id,
                "name": child.display_name or child.first_name,
                "avatar_url": child.photo_url,
                "age": age,
            })
        permissions_list.append({
            "child_id": permission.child_id,
            "can_video_call": permission.can_video_call,
            "can_voice_call": permission.can_voice_call,
            "can_chat": permission.can_chat,
            "can_theater": permission.can_theater,
        })

    return CircleUserProfileResponse(
        id=current_circle_user.id,
        circle_contact_id=current_circle_user.circle_contact_id,
        email=current_circle_user.email,
        contact_name=contact.contact_name,
        relationship_type=contact.relationship_type or "",
        family_file_id=contact.family_file_id,
        room_number=contact.room_number,
        email_verified=contact.is_verified or False,
        is_active=contact.is_active,
        last_login=current_circle_user.last_login,
        children=children_list,
        permissions=permissions_list,
        created_at=current_circle_user.created_at,
    )


@router.get(
    "/circle-users/me/children",
    summary="Get my connected children",
    description="Get all children this circle user can communicate with."
)
async def get_my_connected_children(
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get all children this circle user is permitted to communicate with.
    Returns children with their online status and permissions.
    """
    # Only what the parents have approved (see _visible_permissions).
    permissions = await _visible_permissions(db, current_circle_user)

    children = []
    for permission in permissions:
        child = permission.child
        if child:
            # Calculate age from date_of_birth
            age = None
            if child.date_of_birth:
                today = datetime.utcnow().date()
                age = today.year - child.date_of_birth.year - (
                    (today.month, today.day) < (child.date_of_birth.month, child.date_of_birth.day)
                )

            children.append({
                "id": child.id,
                "name": child.display_name or child.first_name,
                "avatar_url": child.photo_url,
                "age": age,
                "is_online": False,  # v1: Online presence requires WebSocket infrastructure — disabled by design
                "family_file_id": child.family_file_id,
                "can_video_call": permission.can_video_call,
                "can_voice_call": permission.can_voice_call,
                "can_chat": permission.can_chat,
                "can_theater": permission.can_theater,
            })

    return {"items": children, "total": len(children)}


@router.get(
    "/circle-users/me/children/{child_id}",
    summary="Get child profile",
    description="Get a specific child's profile for communication."
)
async def get_child_for_circle_user(
    child_id: str,
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get a specific child's profile that this circle user can communicate with.
    """
    # Check permission (approved contact, their child, consent given)
    permission = await _visible_permission_for_child(db, current_circle_user, child_id)

    if not permission:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have permission to view this child"
        )

    # Get child
    child_result = await db.execute(
        select(Child).where(Child.id == child_id)
    )
    child = child_result.scalar_one_or_none()

    if not child:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Child not found"
        )

    # Calculate age
    age = None
    if child.date_of_birth:
        today = datetime.utcnow().date()
        age = today.year - child.date_of_birth.year - (
            (today.month, today.day) < (child.date_of_birth.month, child.date_of_birth.day)
        )

    return {
        "id": child.id,
        "first_name": child.first_name,
        "display_name": child.display_name,
        "avatar_url": child.photo_url,
        "age": age,
        "family_file_id": child.family_file_id,
    }


@router.get(
    "/circle-users/me/children/{child_id}/availability",
    summary="Check child availability",
    description="Check if a child is available for a call."
)
async def check_child_availability_for_circle(
    child_id: str,
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Check if a child is available for a call from this circle user.
    Checks permissions, time restrictions, and online status.
    """
    # Get permission (approved contact, their child, consent given)
    permission = await _visible_permission_for_child(db, current_circle_user, child_id)

    if not permission:
        return {
            "available": False,
            "reason": "You don't have permission to contact this child"
        }

    if not permission.can_video_call and not permission.can_voice_call:
        return {
            "available": False,
            "reason": "Calling is not enabled for this child"
        }

    # Check time restrictions (on the family's clock)
    if not await my_circle_service.permission_open_now(db, permission):
        return {
            "available": False,
            "reason": "Calls are only allowed during specific times"
        }

    # v1: Real-time presence requires WebSocket infrastructure — not yet available
    # Calls are allowed if within permitted hours; actual availability determined at call time
    return {
        "available": True,
        "reason": None
    }


# ============================================================
# Child User Authentication Endpoints
# ============================================================

@router.post(
    "/child-users/setup",
    response_model=ChildUserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Set up child login",
    description="Create or update a child's PIN-based login."
)
async def setup_child_user(
    setup_data: ChildUserSetupRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Set up a child's login account with username, PIN, and avatar.

    - PIN must be 4-6 digits
    - Username must be unique within the family
    """
    # Get child and verify access
    child_result = await db.execute(
        select(Child).where(Child.id == setup_data.child_id)
    )
    child = child_result.scalar_one_or_none()

    if not child:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Child not found"
        )

    await get_family_file_with_access(db, child.family_file_id, current_user.id)

    # COPPA: a child login is created only after verified parental consent.
    from app.services.parental_consent import require_child_consent

    await require_child_consent(db, child.id)

    # Plan: child logins are part of KidSpace (Plus).
    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, child.family_file_id, "kidspace")

    try:
        child_user = await my_circle_service.setup_child_user(
            db,
            child_id=setup_data.child_id,
            family_file_id=child.family_file_id,
            username=setup_data.username,
            pin=setup_data.pin,
            avatar_id=setup_data.avatar_id,
        )
        await db.commit()

        return _child_user_to_response(child_user, child)
    except ValueError as e:
        logger.error(f"Failed to setup child user: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.put(
    "/child-users/{child_user_id}",
    response_model=ChildUserResponse,
    summary="Update child login",
    description="Update a child's login settings."
)
async def update_child_user(
    child_user_id: str,
    update_data: ChildUserUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Update a child's login settings."""
    child_user = await my_circle_service.get_child_user_by_id(db, child_user_id)

    if not child_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Child user not found"
        )

    await get_family_file_with_access(db, child_user.family_file_id, current_user.id)

    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, child_user.family_file_id, "kidspace")

    # COPPA: a child login can only be switched (back) on once a parent has
    # given verified consent — withdrawal switches it off.
    if update_data.is_active:
        from app.services.parental_consent import require_child_consent

        await require_child_consent(db, child_user.child_id)

    try:
        child_user = await my_circle_service.update_child_user(
            db,
            child_user_id=child_user_id,
            username=update_data.username,
            pin=update_data.pin,
            avatar_id=update_data.avatar_id,
            is_active=update_data.is_active,
        )
        await db.commit()

        # Get child info
        child_result = await db.execute(
            select(Child).where(Child.id == child_user.child_id)
        )
        child = child_result.scalar_one_or_none()

        return _child_user_to_response(child_user, child)
    except ValueError as e:
        logger.error(f"Failed to update child user: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.get(
    "/child-users/family/{family_file_id}",
    response_model=ChildUserListResponse,
    summary="List child users",
    description="List all child users for a family."
)
async def list_child_users(
    family_file_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """List all child users for a family file."""
    await get_family_file_with_access(db, family_file_id, current_user.id)

    child_users = await my_circle_service.get_child_users_by_family(db, family_file_id)

    items = []
    for cu in child_users:
        child = cu.child
        items.append(_child_user_to_response(cu, child))

    return ChildUserListResponse(
        items=items,
        total=len(items),
    )


@router.post(
    "/child-users/login",
    response_model=ChildUserLoginResponse,
    summary="Child user login",
    description="Login with username and PIN for children."
)
async def child_user_login(
    request: Request,
    login_data: ChildUserLoginRequest,
    db: AsyncSession = Depends(get_db),
    response: Response = None,  # type: ignore[assignment]  # injected by FastAPI
):
    """
    Authenticate a child with username and PIN.

    - Returns access token and available contacts
    """
    from app.services.my_circle import ChildPinLocked

    try:
        child_user = await my_circle_service.authenticate_child_user(
            db,
            family_file_id=login_data.family_file_id,
            username=login_data.username,
            pin=login_data.pin,
        )
    except ChildPinLocked as locked:
        retry_after = max(60, int((locked.until - datetime.utcnow()).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many tries. Ask a grown-up, or try again in a few minutes.",
            headers={"Retry-After": str(retry_after)},
        )

    if not child_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or PIN"
        )

    # COPPA: no sign-in (and no token) without verified parental consent.
    # Checked before last_login is saved so nothing is recorded either.
    from app.services.parental_consent import require_child_consent

    await require_child_consent(db, child_user.child_id)

    # Plan: KidSpace (Plus); a family below it is paused, nothing deleted.
    from app.services.feature_gate import ensure_child_surface
    await ensure_child_surface(db, child_user.family_file_id)

    await db.commit()  # Save last_login update

    # Get contacts this child can communicate with
    contacts = await my_circle_service.get_child_contacts(
        db,
        child_id=child_user.child_id,
        family_file_id=child_user.family_file_id,
    )

    # Generate access token
    token_data = {
        "sub": child_user.id,
        "type": "child_user",
        "child_id": child_user.child_id,
        "family_file_id": child_user.family_file_id,
    }
    # The response promised 3600s while the token used the 30-minute default,
    # so children were signed out mid-activity. Issue what we advertise.
    token = create_access_token(token_data, expires_delta=CHILD_TOKEN_TTL)

    child = child_user.child

    # The session token goes only into the HttpOnly cookie: no script on the
    # page (including an injected one) can read it.
    if response is not None:
        set_child_cookie(response, token, int(CHILD_TOKEN_TTL.total_seconds()))
    return ChildUserLoginResponse(
        token_type="cookie",
        expires_in=int(CHILD_TOKEN_TTL.total_seconds()),
        user_id=child_user.id,
        child_id=child_user.child_id,
        child_name=child.display_name if child else child_user.username,
        avatar_id=child_user.avatar_id,
        family_file_id=child_user.family_file_id,
        contacts=contacts,
    )


@router.get(
    "/child-users/avatars",
    summary="Get avatar choices",
    description="Get list of available avatars for child users."
)
async def get_avatar_choices():
    """Get the list of available avatars for child users."""
    return CHILD_AVATARS


# ============================================================
# Device Setup Endpoints (for configuring child's device)
# ============================================================

@router.post(
    "/child-users/{child_user_id}/device-setup",
    response_model=DeviceSetupCreateResponse,
    summary="Create device setup code",
    description="Generate a setup code for configuring a child's device."
)
async def create_device_setup_code(
    child_user_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Generate a setup code for a child user that can be used to configure their device.

    - Code is 8 characters (alphanumeric)
    - Expires in 24 hours
    - Parent must have access to the family file
    """
    import secrets
    import string

    # Get the child user
    child_user = await my_circle_service.get_child_user_by_id(db, child_user_id)

    if not child_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Child user not found"
        )

    # Verify parent has access
    await get_family_file_with_access(db, child_user.family_file_id, current_user.id)

    # COPPA: no device setup without verified parental consent.
    from app.services.parental_consent import require_child_consent

    await require_child_consent(db, child_user.child_id)

    # Generate 8-character setup code (uppercase alphanumeric, excluding confusing chars)
    safe_chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # No I, O, 0, 1
    setup_code = ''.join(secrets.choice(safe_chars) for _ in range(8))

    # Set expiration to 24 hours from now
    expires_at = datetime.utcnow() + timedelta(hours=24)

    # Update the child user with the setup code
    child_user.device_setup_code = setup_code
    child_user.device_setup_expires_at = expires_at

    await db.commit()
    await db.refresh(child_user)

    # Get child name
    child = child_user.child
    child_name = child.display_name if child else child_user.username

    return DeviceSetupCreateResponse(
        setup_code=setup_code,
        expires_at=expires_at,
        child_name=child_name,
        message="Send this code to set up the child's device. It expires in 24 hours.",
    )


# --- Device-setup lookup and redemption ------------------------------------
#
# The lookup is unauthenticated (it runs on the child's not-yet-paired
# device), so it reveals as little as possible: a short-lived confirmation
# token plus the avatar and first initial the pairing screen shows ("Is this
# you?"). It never returns the family id or the child's name. Redeeming the
# confirmation token consumes the code (single use) and returns what the
# device needs to sign in with the child's PIN. Codes expire 24 h after the
# parent creates them. Lookups are limited per IP on top of the middleware's
# auth-bucket limit.

DEVICE_SETUP_CONFIRM_TTL = timedelta(minutes=15)
DEVICE_SETUP_MAX_ATTEMPTS = 10
DEVICE_SETUP_ATTEMPT_WINDOW_SECONDS = 15 * 60
_device_setup_attempts: dict = {}


class DeviceSetupLookupResponse(BaseModel):
    confirmation_token: str
    initial: str
    avatar_id: Optional[str] = None
    expires_in: int


class DeviceSetupRedeemRequest(BaseModel):
    confirmation_token: str = Field(..., min_length=1, max_length=2048)


class DeviceSetupRedeemResponse(BaseModel):
    family_file_id: str
    username: str
    child_name: str
    avatar_id: Optional[str] = None


def _code_fingerprint(code: str) -> str:
    return hashlib.sha256(code.upper().encode("utf-8")).hexdigest()


async def _device_setup_attempt_allowed(request: Request) -> bool:
    """Count a lookup attempt for this IP; False once over the limit.

    Redis when available (shared across instances), otherwise per-process.
    """
    from app.core.rate_limit import _get_client_ip
    from app.core.redis_client import get_redis
    import time as _time

    ip = _get_client_ip(request)
    key = f"device_setup_attempts:{ip}"
    try:
        redis = await get_redis()
    except Exception:
        redis = None
    if redis is not None:
        try:
            count = await redis.incr(key)
            if count == 1:
                await redis.expire(key, DEVICE_SETUP_ATTEMPT_WINDOW_SECONDS)
            return int(count) <= DEVICE_SETUP_MAX_ATTEMPTS
        except Exception as e:  # fall through to the in-process counter
            logger.warning(f"device-setup limiter: redis unavailable ({e})")

    now = _time.time()
    window_start = now - DEVICE_SETUP_ATTEMPT_WINDOW_SECONDS
    hits = [t for t in _device_setup_attempts.get(key, []) if t > window_start]
    hits.append(now)
    _device_setup_attempts[key] = hits
    return len(hits) <= DEVICE_SETUP_MAX_ATTEMPTS


def _initial_for(child_user: ChildUser) -> str:
    child = child_user.child
    name = (child.display_name if child else None) or child_user.username or "?"
    return name.strip()[:1].upper() or "?"


@router.get(
    "/device-setup/{code}",
    response_model=DeviceSetupLookupResponse,
    summary="Look up a device setup code",
    description="Check a setup code and get a short-lived confirmation token for pairing.",
)
async def validate_device_setup_code(
    code: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Called from the child's device before pairing. Does not consume the
    code; ``POST /device-setup/redeem`` does."""
    if not await _device_setup_attempt_allowed(request):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many tries. Wait a few minutes, then ask a grown-up for a new code.",
            headers={"Retry-After": str(DEVICE_SETUP_ATTEMPT_WINDOW_SECONDS)},
        )

    clean = (code or "").strip().upper()
    child_user = None
    if 4 <= len(clean) <= 16:
        result = await db.execute(
            select(ChildUser)
            .options(selectinload(ChildUser.child))
            .where(ChildUser.device_setup_code == clean)
        )
        child_user = result.scalar_one_or_none()

    # One answer for unknown, used and expired codes, so the endpoint can't be
    # used to learn which codes once existed.
    if not child_user or child_user.is_device_setup_expired or not child_user.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="That code doesn't work. Ask a grown-up for a new one.",
        )

    # COPPA: no pairing (and no child's initial shown) without verified
    # parental consent. Lost when the hardening and consent branches merged.
    from app.services.parental_consent import require_child_consent

    await require_child_consent(db, child_user.child_id)

    # Plan: KidSpace (Plus); a family below it is paused, nothing deleted.
    from app.services.feature_gate import ensure_child_surface
    await ensure_child_surface(db, child_user.family_file_id)

    token = create_access_token(
        {
            "sub": child_user.id,
            "type": "device_setup_confirm",
            "code_fp": _code_fingerprint(clean),
        },
        expires_delta=DEVICE_SETUP_CONFIRM_TTL,
    )
    return DeviceSetupLookupResponse(
        confirmation_token=token,
        initial=_initial_for(child_user),
        avatar_id=child_user.avatar_id,
        expires_in=int(DEVICE_SETUP_CONFIRM_TTL.total_seconds()),
    )


@router.post(
    "/device-setup/redeem",
    response_model=DeviceSetupRedeemResponse,
    summary="Redeem a device setup code",
    description="Pair this device. Uses up the setup code.",
)
async def redeem_device_setup_code(
    body: DeviceSetupRedeemRequest,
    db: AsyncSession = Depends(get_db),
):
    from app.core.security import decode_token

    invalid = HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="That code doesn't work any more. Ask a grown-up for a new one.",
    )
    try:
        payload = decode_token(body.confirmation_token)
    except HTTPException:
        raise invalid
    if payload.get("type") != "device_setup_confirm" or not payload.get("sub"):
        raise invalid

    result = await db.execute(
        select(ChildUser)
        .options(selectinload(ChildUser.child))
        .where(ChildUser.id == payload["sub"])
        .with_for_update()
    )
    child_user = result.scalar_one_or_none()
    if (
        not child_user
        or not child_user.is_active
        or not child_user.device_setup_code
        or child_user.is_device_setup_expired
        or _code_fingerprint(child_user.device_setup_code) != payload.get("code_fp")
    ):
        raise invalid

    # COPPA: a code issued before consent was withdrawn must not set up a device.
    from app.services.parental_consent import require_child_consent

    await require_child_consent(db, child_user.child_id)

    # Plan: KidSpace (Plus); a family below it is paused, nothing deleted.
    from app.services.feature_gate import ensure_child_surface
    await ensure_child_surface(db, child_user.family_file_id)

    # Single use: the code is gone once a device has paired with it.
    child_user.device_setup_code = None
    child_user.device_setup_expires_at = None
    await db.commit()

    child = child_user.child
    return DeviceSetupRedeemResponse(
        family_file_id=child_user.family_file_id,
        username=child_user.username,
        child_name=child.display_name if child else child_user.username,
        avatar_id=child_user.avatar_id,
    )


@router.post(
    "/child-users/refresh",
    response_model=ChildUserLoginResponse,
    summary="Refresh a child session",
    description="Exchange a still-valid child token for a fresh one (no PIN).",
)
async def refresh_child_session(
    db: AsyncSession = Depends(get_db),
    current_child=Depends(get_current_child_user),
    response: Response = None,  # type: ignore[assignment]  # injected by FastAPI
):
    """Keeps a child signed in during a long activity without re-entering
    the PIN. Only works while the current token is valid (max 1h), so a
    lost token can't be refreshed forever without the device in use."""
    child_user = await my_circle_service.get_child_user_by_id(db, current_child.id)
    if not child_user or not child_user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in again")
    token = create_access_token(
        {
            "sub": child_user.id,
            "type": "child_user",
            "child_id": child_user.child_id,
            "family_file_id": child_user.family_file_id,
        },
        expires_delta=CHILD_TOKEN_TTL,
    )
    contacts = await my_circle_service.get_child_contacts(
        db, child_id=child_user.child_id, family_file_id=child_user.family_file_id
    )
    child = child_user.child
    if response is not None:
        set_child_cookie(response, token, int(CHILD_TOKEN_TTL.total_seconds()))
    return ChildUserLoginResponse(
        token_type="cookie",
        expires_in=int(CHILD_TOKEN_TTL.total_seconds()),
        user_id=child_user.id,
        child_id=child_user.child_id,
        child_name=child.display_name if child else child_user.username,
        avatar_id=child_user.avatar_id,
        family_file_id=child_user.family_file_id,
        contacts=contacts,
    )


async def _revoke_session_token(token: Optional[str], ttl: timedelta) -> None:
    """Blacklist a child/contact session token (best effort: Redis may be down,
    and the cookie is cleared either way)."""
    if not token:
        return
    try:
        from app.core.redis_client import get_redis

        r = await get_redis()
        if r is not None:
            await r.setex(
                f"blacklist:{hashlib.sha256(token.encode()).hexdigest()}",
                int(ttl.total_seconds()),
                "1",
            )
    except Exception as e:  # noqa: BLE001 — sign-out must still clear the cookie
        logger.warning(f"could not blacklist session token on sign-out: {e}")


@router.post(
    "/child-users/logout",
    summary="Child sign-out",
    description="Ends this device's child session and clears its cookie.",
)
async def child_user_logout(
    request: Request,
    response: Response,
    credentials=Depends(optional_security),
):
    """Always succeeds: an expired or missing session still gets the cookie
    cleared, so a shared device is never left signed in."""
    await _revoke_session_token(
        participant_token(request, credentials, CHILD_COOKIE_NAME), CHILD_TOKEN_TTL
    )
    clear_child_cookie(response)
    return {"signed_out": True}


@router.post(
    "/circle-users/logout",
    summary="Circle contact sign-out",
    description="Ends this device's Circle-contact session and clears its cookie.",
)
async def circle_user_logout(
    request: Request,
    response: Response,
    credentials=Depends(optional_security),
):
    await _revoke_session_token(
        participant_token(request, credentials, CIRCLE_COOKIE_NAME), CIRCLE_TOKEN_TTL
    )
    clear_circle_cookie(response)
    return {"signed_out": True}


# ============================================================
# Permission Management Endpoints
# ============================================================

@router.post(
    "/permissions",
    response_model=CirclePermissionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create permission",
    description="Create or update permissions for a circle contact."
)
async def create_permission(
    permission_data: CirclePermissionCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Create or update permissions for a circle contact to communicate with a child.

    - Specify which features are allowed (video, voice, chat, theater)
    - Set time restrictions (days, hours)
    - Set session limits
    """
    # Get contact and verify access
    contact_result = await db.execute(
        select(CircleContact).where(CircleContact.id == permission_data.circle_contact_id)
    )
    contact = contact_result.scalar_one_or_none()

    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Circle contact not found"
        )

    await get_family_file_with_access(db, contact.family_file_id, current_user.id)

    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, contact.family_file_id, "circle")

    # Verify child exists in this family
    child_result = await db.execute(
        select(Child).where(
            and_(
                Child.id == permission_data.child_id,
                Child.family_file_id == contact.family_file_id
            )
        )
    )
    child = child_result.scalar_one_or_none()

    if not child:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Child not found in this family file"
        )

    # A contact added for one child, now given another: the parent widened
    # the contact's scope, so it is no longer pinned to the first child.
    if contact.child_id and str(contact.child_id) != str(child.id):
        contact.child_id = None

    permission = await my_circle_service.create_or_update_permission(
        db,
        circle_contact_id=permission_data.circle_contact_id,
        child_id=permission_data.child_id,
        family_file_id=contact.family_file_id,
        set_by_parent_id=current_user.id,
        can_video_call=permission_data.can_video_call,
        can_voice_call=permission_data.can_voice_call,
        can_chat=permission_data.can_chat,
        can_theater=permission_data.can_theater,
        allowed_days=permission_data.allowed_days,
        allowed_start_time=permission_data.allowed_start_time,
        allowed_end_time=permission_data.allowed_end_time,
        max_call_duration_minutes=permission_data.max_call_duration_minutes,
        require_parent_present=permission_data.require_parent_present,
    )
    await db.commit()

    return _permission_to_response(
        permission, contact, child,
        tz_name=await my_circle_service.family_timezone_name(db, contact.family_file_id),
    )


@router.put(
    "/permissions/{permission_id}",
    response_model=CirclePermissionResponse,
    summary="Update permission",
    description="Update existing permissions."
)
async def update_permission(
    permission_id: str,
    update_data: CirclePermissionUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Update existing permissions."""
    permission = await my_circle_service.get_permission_by_id(db, permission_id)

    if not permission:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Permission not found"
        )

    await get_family_file_with_access(db, permission.family_file_id, current_user.id)

    from app.services.feature_gate import feature_gate
    await feature_gate.ensure_family_feature(db, current_user, permission.family_file_id, "circle")

    # Capture old values before update for audit trail
    old_values = {
        "can_video_call": permission.can_video_call,
        "can_voice_call": permission.can_voice_call,
        "can_chat": permission.can_chat,
        "can_theater": permission.can_theater,
        "allowed_days": permission.allowed_days,
        "allowed_start_time": permission.allowed_start_time,
        "allowed_end_time": permission.allowed_end_time,
    }

    # Update fields
    update_fields = update_data.model_dump(exclude_unset=True)
    # An explicit null clears the allowed days/hours ("any time"); for the
    # on/off switches and limits a null means "leave as is".
    clearable = {"allowed_days", "allowed_start_time", "allowed_end_time"}
    for field, value in update_fields.items():
        if value is not None or field in clearable:
            setattr(permission, field, value)

    permission.set_by_parent_id = current_user.id

    # Capture new values after update
    new_values = {
        "can_video_call": permission.can_video_call,
        "can_voice_call": permission.can_voice_call,
        "can_chat": permission.can_chat,
        "can_theater": permission.can_theater,
        "allowed_days": permission.allowed_days,
        "allowed_start_time": permission.allowed_start_time,
        "allowed_end_time": permission.allowed_end_time,
    }

    actor_name = f"{current_user.first_name or ''} {current_user.last_name or ''}".strip() or "Parent"
    contact_name = permission.circle_contact.contact_name if permission.circle_contact else "Contact"
    child_name = permission.child.first_name if permission.child else "Child"

    # Court-evidence EventLog entry with old/new values
    await _create_event_log(
        db=db,
        family_file_id=permission.family_file_id,
        event_type="circle_permission_updated",
        category="custody",
        actor_id=str(current_user.id),
        related_resource_type="circle_permission",
        related_resource_id=str(permission_id),
        related_user_id=str(permission.circle_contact_id) if permission.circle_contact_id else None,
        event_data={
            "contact_name": contact_name,
            "child_name": child_name,
            "old_values": old_values,
            "new_values": new_values,
            "changed_fields": [k for k in update_fields.keys() if old_values.get(k) != new_values.get(k)],
        },
    )

    # Activity feed entry
    try:
        changed_summary = ", ".join(k.replace("_", " ") for k in update_fields.keys())
        await ActivityService.create_activity(
            db=db,
            family_file_id=permission.family_file_id,
            activity_type=ActivityType.CIRCLE_PERMISSION_CHANGED.value,
            actor_id=str(current_user.id),
            actor_name=actor_name,
            subject_type="circle_permission",
            subject_id=str(permission_id),
            subject_name=contact_name,
            title=f"{actor_name} updated permissions for {contact_name}",
            description=f"Changed: {changed_summary} (for {child_name})",
            extra_data={"old_values": old_values, "new_values": new_values},
        )
    except Exception as e:
        logger.error(f"Failed to log circle permission activity: {e}")
        capture_error(e)

    await db.commit()
    await db.refresh(permission)

    return _permission_to_response(
        permission, permission.circle_contact, permission.child,
        tz_name=await my_circle_service.family_timezone_name(db, permission.family_file_id),
    )


@router.get(
    "/permissions/{permission_id}",
    response_model=CirclePermissionResponse,
    summary="Get permission",
    description="Get permission by ID."
)
async def get_permission(
    permission_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get a specific permission by ID."""
    permission = await my_circle_service.get_permission_by_id(db, permission_id)

    if not permission:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Permission not found"
        )

    await get_family_file_with_access(db, permission.family_file_id, current_user.id)

    return _permission_to_response(
        permission, permission.circle_contact, permission.child,
        tz_name=await my_circle_service.family_timezone_name(db, permission.family_file_id),
    )


@router.get(
    "/permissions/family/{family_file_id}",
    response_model=CirclePermissionListResponse,
    summary="List permissions",
    description="List all permissions for a family."
)
async def list_permissions(
    family_file_id: str,
    child_id: Optional[str] = Query(None, description="Filter by child"),
    contact_id: Optional[str] = Query(None, description="Filter by contact"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """List all permissions for a family, optionally filtered."""
    await get_family_file_with_access(db, family_file_id, current_user.id)

    if child_id:
        permissions = await my_circle_service.get_permissions_for_child(db, child_id)
    elif contact_id:
        permissions = await my_circle_service.get_permissions_for_contact(db, contact_id)
    else:
        permissions = await my_circle_service.get_permissions_for_family(db, family_file_id)

    # A child/contact id from another family must not leak that family's rows.
    permissions = [p for p in permissions if str(p.family_file_id) == str(family_file_id)]
    tz_name = await my_circle_service.family_timezone_name(db, family_file_id)
    items = [_permission_to_response(p, p.circle_contact, p.child, tz_name=tz_name) for p in permissions]

    return CirclePermissionListResponse(
        items=items,
        total=len(items),
    )


@router.delete(
    "/permissions/{permission_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete permission",
    description="Remove permission (contact can no longer communicate with child)."
)
async def delete_permission(
    permission_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Delete a permission."""
    permission = await my_circle_service.get_permission_by_id(db, permission_id)

    if not permission:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Permission not found"
        )

    await get_family_file_with_access(db, permission.family_file_id, current_user.id)

    await my_circle_service.delete_permission(db, permission_id)
    await db.commit()


# ============================================================
# Communication Log Endpoints
# ============================================================

@router.get(
    "/logs/{family_file_id}",
    response_model=List[KidComsCommunicationLogResponse],
    summary="Get communication logs",
    description="Get communication history for a family."
)
async def get_communication_logs(
    family_file_id: str,
    child_id: Optional[str] = Query(None, description="Filter by child"),
    contact_id: Optional[str] = Query(None, description="Filter by contact"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get communication logs for audit and monitoring."""
    await get_family_file_with_access(db, family_file_id, current_user.id)

    logs = await my_circle_service.get_communication_logs(
        db,
        family_file_id=family_file_id,
        child_id=child_id,
        contact_id=contact_id,
        limit=limit,
        offset=offset,
    )

    items = []
    for log in logs:
        duration_display = None
        if log.duration_seconds:
            mins, secs = divmod(log.duration_seconds, 60)
            duration_display = f"{mins} min {secs} sec"

        items.append(KidComsCommunicationLogResponse(
            id=log.id,
            room_id=log.room_id,
            session_id=log.session_id,
            family_file_id=log.family_file_id,
            child_id=log.child_id,
            contact_type=log.contact_type,
            contact_id=log.contact_id,
            contact_name=log.contact_name,
            communication_type=log.communication_type,
            started_at=log.started_at,
            ended_at=log.ended_at,
            duration_seconds=log.duration_seconds,
            duration_display=duration_display,
            aria_flags=log.aria_flags,
            total_messages=log.total_messages,
            flagged_messages=log.flagged_messages,
            has_flags=log.flagged_messages > 0 if log.flagged_messages else False,
        ))

    return items


# ============================================================
# Terms of Service Acceptance
# ============================================================

@router.post(
    "/circle-users/accept-terms",
    summary="Accept Terms of Service",
    description="Circle user accepts the Terms of Service for My Circle communications.",
)
async def accept_terms(
    current_circle_user: CircleUser = Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Accept Terms of Service for a circle contact.

    Sets terms_accepted_at and terms_version on the CircleUser record.
    Must be accepted before the contact can use chat features.
    """
    current_circle_user.terms_accepted_at = datetime.utcnow()
    current_circle_user.terms_version = "1.0"
    await db.commit()

    return {
        "terms_accepted": True,
        "terms_accepted_at": current_circle_user.terms_accepted_at,
        "terms_version": current_circle_user.terms_version,
    }


# ============================================================
# Circle-contact schedule visibility (Wave 5 gap fix)
# ============================================================


@router.get(
    "/circle-users/schedule",
    summary="When can I call my grandkids (read-only)",
    description=(
        "Returns each child the circle contact is permitted to reach, along "
        "with the allowed days/hours set by the parents and the child's name. "
        "Read-only — contacts cannot change these rules. Designed for a simple "
        "'When can I call?' card on the contact dashboard."
    ),
)
async def circle_contact_schedule(
    current_circle_user=Depends(get_current_circle_user),
    db: AsyncSession = Depends(get_db),
):
    circle_contact_id = current_circle_user.circle_contact_id
    if not circle_contact_id:
        return {"children": [], "timezone": None}

    # Only children the parents have approved this contact for.
    perms = await _visible_permissions(db, current_circle_user)
    # Allowed hours are on the family's clock; say which one.
    tz_name = await my_circle_service.family_timezone_name(
        db, perms[0].family_file_id if perms else current_circle_user.family_file_id
    )
    if not perms:
        return {"children": [], "timezone": tz_name}

    child_ids = list({str(p.child_id) for p in perms if p.child_id})
    children_by_id: dict[str, Child] = {}
    if child_ids:
        child_result = await db.execute(select(Child).where(Child.id.in_(child_ids)))
        for c in child_result.scalars().all():
            children_by_id[str(c.id)] = c

    # Default day labels — parents set `allowed_days` as JS weekday ints (Sun=0..Sat=6)
    day_labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

    def format_time(t):
        # Stored as "HH:MM" (24h); shown as "9:00 AM".
        if not t:
            return None
        try:
            return datetime.strptime(str(t), "%H:%M").strftime("%I:%M %p").lstrip("0")
        except ValueError:
            return str(t)

    entries = []
    for p in perms:
        child = children_by_id.get(str(p.child_id))
        allowed_days = p.allowed_days or list(range(7))  # None = anytime
        days_readable = [day_labels[d] for d in allowed_days if 0 <= d < 7]
        always_available = (
            p.allowed_days is None
            and p.allowed_start_time is None
            and p.allowed_end_time is None
        )
        entries.append(
            {
                "child_id": str(p.child_id),
                "child_name": child.first_name if child else "Child",
                "can_chat": p.can_chat,
                "can_video_call": p.can_video_call,
                "can_voice_call": p.can_voice_call,
                "can_theater": p.can_theater,
                "allowed_days_raw": allowed_days,
                "allowed_days_readable": days_readable,
                "allowed_start_time": format_time(p.allowed_start_time),
                "allowed_end_time": format_time(p.allowed_end_time),
                "always_available": always_available,
            }
        )

    return {"children": entries, "timezone": tz_name}
