"""
Event endpoints for schedule events with attendance tracking.

Events can be private or shared with the co-parent.
Includes RSVP/attendance management.
"""

import logging
from typing import List, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user, get_current_child_user
from app.models.user import User
from app.models.kidcoms import ChildUser
from app.models.child import Child
from app.models.family_file import FamilyFile
from app.schemas.schedule import (
    ScheduleEventCreate,
    ScheduleEventUpdate,
    ScheduleEventResponse,
    EventAttendanceUpdate,
    EventAttendanceResponse,
    ConflictCheckResponse,
    SwapRequestCreate,
    SwapResponseAction
)
from app.services.event import EventService
from app.services.activity import log_event_activity

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)

router = APIRouter()


def _with_kidspace_flag(category_data, show):
    """Fold the "Show on KidSpace calendar" toggle into category_data."""
    if show is None:
        return category_data
    out = dict(category_data or {})
    out["show_in_kidspace"] = bool(show)
    return out


def kidspace_visible(event, child_id: str) -> bool:
    """May this child see this event on their KidSpace calendar?

    Events the child made are theirs. A parent's event that tags the child
    shows only when the parent left "Show on KidSpace calendar" on; events
    from before the toggle was stored (no key) keep showing, as they did.
    """
    data = event.category_data if isinstance(event.category_data, dict) else {}
    if data.get("created_by_child_id") == child_id:
        return True
    return child_id in (event.child_ids or []) and data.get("show_in_kidspace", True) is not False


@router.post(
    "/",
    status_code=status.HTTP_201_CREATED,
    response_model=ScheduleEventResponse,
    summary="Create event",
    description="Create a schedule event with optional attendance invitations."
)
async def create_event(
    event_data: ScheduleEventCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Create a new schedule event.

    - **collection_id**: Collection to organize this event
    - **title**: Event title
    - **visibility**: "private" (only you) or "co_parent" (both see it)
    - **location_shared**: Share location with co-parent
    - **attendance_invites**: Optional list of [{parent_id, invited_role}]

    Privacy rules:
    - Creator sees full details
    - Co-parent sees based on visibility and location_shared settings
    """
    try:
        event = await EventService.create_event(
            db=db,
            collection_id=event_data.collection_id,
            user_id=current_user.id,
            title=event_data.title,
            start_time=event_data.start_time,
            end_time=event_data.end_time,
            child_ids=event_data.child_ids,
            description=event_data.description,
            location=event_data.location,
            location_shared=event_data.location_shared,
            visibility=event_data.visibility,
            all_day=event_data.all_day,
            attendance_invites=event_data.attendance_invites,
            event_category=event_data.event_category,
            category_data=_with_kidspace_flag(event_data.category_data, event_data.sync_to_kidspace),
            family_file_id=event_data.family_file_id,
        )

        # Log activity for co-parent visible events
        if event.family_file_id and event.visibility == "co_parent":
            actor_name = f"{current_user.first_name} {current_user.last_name}".strip() or "A parent"
            try:
                await log_event_activity(
                    db=db,
                    family_file_id=event.family_file_id,
                    actor_id=str(current_user.id),
                    actor_name=actor_name,
                    event_id=str(event.id),
                    event_title=event.title,
                    action="created"
                )
            except Exception as e:
                # Don't fail event creation if activity logging fails
                logger.warning("Failed to log event activity: %s", e)

        # Filter for creator (they own it)
        filtered_data = await EventService.filter_for_coparent(
            event=event,
            viewer_id=current_user.id,
            db=db
        )

        return ScheduleEventResponse(**filtered_data)

    except PermissionError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family file not found")
    except ValueError as e:
        logger.error(f"Failed to create event: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.get(
    "/{event_id}",
    response_model=ScheduleEventResponse,
    summary="Get event",
    description="Get event by ID (privacy filtered)."
)
async def get_event(
    event_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get an event by ID.

    Privacy filtering applied:
    - Private events only shown to creator
    - Co-parent events shown to both (with filtering)
    - Location only shown if location_shared=True
    """
    event = await EventService.get_event(
        db=db,
        event_id=event_id,
        viewer_id=current_user.id
    )

    if not event:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Event not found or no access"
        )

    # Apply privacy filtering
    filtered_data = await EventService.filter_for_coparent(
        event=event,
        viewer_id=current_user.id,
        db=db
    )

    return ScheduleEventResponse(**filtered_data)


@router.get(
    "/cases/{case_id}",
    response_model=List[ScheduleEventResponse],
    summary="List events for case",
    description="Get all events for a case (privacy filtered)."
)
async def list_events(
    case_id: str,
    start_date: Optional[datetime] = Query(None),
    end_date: Optional[datetime] = Query(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    List events for a case.

    - **start_date**: Filter events starting after this date
    - **end_date**: Filter events ending before this date

    Returns events you created plus events shared with you.
    Privacy filtering applied to each event.
    """
    try:
        events = await EventService.list_events(
            db=db,
            case_id=case_id,
            viewer_id=current_user.id,
            start_date=start_date,
            end_date=end_date
        )

        # Apply privacy filtering to each event
        filtered_events = []
        for event in events:
            filtered_data = await EventService.filter_for_coparent(
                event=event,
                viewer_id=current_user.id,
                db=db
            )
            filtered_events.append(ScheduleEventResponse(**filtered_data))

        return filtered_events

    except ValueError as e:
        logger.error(f"Failed to list events: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.put(
    "/{event_id}",
    response_model=ScheduleEventResponse,
    summary="Update event",
    description="Update an event (creator only)."
)
async def update_event(
    event_id: str,
    event_data: ScheduleEventUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Update an event.

    Only the creator can update the event.
    """
    try:
        category_data = event_data.category_data
        if event_data.sync_to_kidspace is not None:
            existing = (
                await db.execute(select(ScheduleEvent.category_data).where(ScheduleEvent.id == event_id))
            ).scalar_one_or_none()
            base = category_data if category_data is not None else (existing if isinstance(existing, dict) else {})
            category_data = _with_kidspace_flag(base, event_data.sync_to_kidspace)
        event = await EventService.update_event(
            db=db,
            event_id=event_id,
            user_id=current_user.id,
            title=event_data.title,
            description=event_data.description,
            start_time=event_data.start_time,
            end_time=event_data.end_time,
            location=event_data.location,
            location_shared=event_data.location_shared,
            event_category=event_data.event_category,
            category_data=category_data
        )

        # Filter for creator
        filtered_data = await EventService.filter_for_coparent(
            event=event,
            viewer_id=current_user.id,
            db=db
        )

        return ScheduleEventResponse(**filtered_data)

    except ValueError as e:
        logger.error(f"Failed to update event: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.delete(
    "/{event_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete event",
    description="Cancel an event (creator only)."
)
async def delete_event(
    event_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Delete (cancel) an event.

    Only the creator can delete the event.
    Status changed to "cancelled".
    """
    try:
        deleted = await EventService.delete_event(
            db=db,
            event_id=event_id,
            user_id=current_user.id
        )

        if not deleted:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Event not found"
            )

        return None

    except ValueError as e:
        logger.error(f"Failed to delete event: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


# ========== ATTENDANCE / RSVP ENDPOINTS ==========

@router.put(
    "/{event_id}/rsvp",
    response_model=EventAttendanceResponse,
    summary="Update RSVP",
    description="Update your RSVP status for an event."
)
async def update_rsvp(
    event_id: str,
    rsvp_data: EventAttendanceUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Update your RSVP for an event.

    - **rsvp_status**: "going", "not_going", "maybe", "no_response"
    - **rsvp_note**: Optional note explaining your response
    """
    try:
        attendance = await EventService.update_rsvp(
            db=db,
            event_id=event_id,
            parent_id=current_user.id,
            rsvp_status=rsvp_data.rsvp_status,
            rsvp_note=rsvp_data.rsvp_note
        )

        return EventAttendanceResponse.model_validate(attendance)

    except PermissionError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    except ValueError as e:
        logger.error(f"Failed to update RSVP: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.get(
    "/{event_id}/attendance",
    response_model=List[EventAttendanceResponse],
    summary="Get event attendance",
    description="Get all attendance records for an event."
)
async def get_event_attendance(
    event_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get all attendance records for an event.

    Requires access to the event (creator or invited).
    """
    try:
        attendance_records = await EventService.get_event_attendance(
            db=db,
            event_id=event_id,
            viewer_id=current_user.id
        )

        return [
            EventAttendanceResponse.model_validate(record)
            for record in attendance_records
        ]

    except ValueError as e:
        logger.error(f"Failed to get event attendance: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.post(
    "/check-conflicts",
    response_model=ConflictCheckResponse,
    summary="Check event conflicts",
    description="Check if proposed event conflicts with time blocks."
)
async def check_event_conflicts(
    case_id: str = Query(...),
    start_time: datetime = Query(...),
    end_time: datetime = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Check if proposed event time conflicts with other parent's availability.

    ARIA integration: Returns neutral warnings without revealing details.
    """
    from app.services.event import _check_event_access

    has_access, _, _ = await _check_event_access(db, case_id, current_user.id)
    if not has_access:
        # Otherwise anyone could probe another family's busy times.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    result = await EventService.check_event_conflicts(
        db=db,
        case_id=case_id,
        start_time=start_time,
        end_time=end_time,
        exclude_user_id=current_user.id
    )

    return ConflictCheckResponse(**result)



# ========== SWAP REQUEST ENDPOINTS ==========

@router.post(
    "/swap-request",
    response_model=ScheduleEventResponse,
    summary="Request a swap",
    description="Request a schedule swap (modification)."
)
async def request_swap(
    swap_data: SwapRequestCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Request a swap.
    """
    try:
        event = await EventService.create_swap_request(
            db=db,
            user_id=current_user.id,
            family_file_id=swap_data.family_file_id,
            target_date=swap_data.target_date,
            child_ids=swap_data.child_ids,
            reason=swap_data.reason
        )
        
        # Filter for creator
        filtered_data = await EventService.filter_for_coparent(
            event=event,
            viewer_id=current_user.id,
            db=db
        )
        return ScheduleEventResponse(**filtered_data)

    except PermissionError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    except ValueError as e:
        logger.error(f"Failed to create swap request: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )

@router.post(
    "/{event_id}/swap-response",
    response_model=ScheduleEventResponse,
    summary="Respond to swap request",
    description="Approve or Deny a swap request."
)
async def respond_to_swap(
    event_id: str,
    response_data: SwapResponseAction,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Respond to a swap request.
    """
    try:
        event = await EventService.respond_to_swap_request(
            db=db,
            event_id=event_id,
            user_id=current_user.id,
            approved=response_data.approved,
            response_note=response_data.response_note
        )
        
        # Filter for creator
        filtered_data = await EventService.filter_for_coparent(
            event=event,
            viewer_id=current_user.id,
            db=db
        )
        return ScheduleEventResponse(**filtered_data)

    except PermissionError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    except ValueError as e:
        logger.error(f"Failed to respond to swap request: {e}")
        capture_error(e)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An error occurred while processing your request."
        )


@router.post(
    "/{event_id}/check-in/gps",
    status_code=status.HTTP_201_CREATED,
    summary="GPS check-in for event",
    description="WS6: Check in to medical/school/sports event with GPS verification"
)
async def check_in_with_gps(
    event_id: str,
    latitude: float = Query(..., description="GPS latitude"),
    longitude: float = Query(..., description="GPS longitude"),
    device_accuracy: float = Query(0, description="Device accuracy in meters"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    WS6: GPS check-in for events (medical appointments, school hearings, sports, etc.).

    Similar to silent handoff for exchanges, but for general calendar events.
    Records arrival time, location, and verifies if within geofence (if configured).

    If within geofence, broadcasts real-time notification to co-parent.

    Args:
        event_id: Event UUID
        latitude: GPS latitude
        longitude: GPS longitude
        device_accuracy: Device-reported GPS accuracy

    Returns:
        Check-in record with geofence verification
    """
    check_in = await EventService.check_in_with_gps(
        db=db,
        event_id=event_id,
        user_id=current_user.id,
        latitude=latitude,
        longitude=longitude,
        device_accuracy=device_accuracy
    )

    return {
        "id": str(check_in.id),
        "event_id": str(check_in.event_id),
        "user_id": str(check_in.user_id),
        "checked_in_at": check_in.checked_in_at.isoformat(),
        "check_in_method": check_in.check_in_method,
        "in_geofence": check_in.in_geofence,
        "distance_from_location": check_in.distance_from_location,
        "latitude": check_in.latitude,
        "longitude": check_in.longitude,
        "device_accuracy": check_in.device_accuracy
    }


# ========== CHILD EVENT ENDPOINTS ==========

from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select, or_, cast, String
from app.models.schedule import ScheduleEvent
from app.schemas._types import NaiveUTCDatetime


def _utc_iso(value: datetime) -> str:
    """Stored times are naive UTC; say so, or browsers read them as local time."""
    return value.isoformat() + "Z" if value.tzinfo is None else value.isoformat()


class ChildEventCreate(BaseModel):
    """Schema for child-created events."""
    title: str = Field(..., min_length=1, max_length=200)
    description: Optional[str] = Field(None, max_length=1000)
    # Browsers send ISO times with "Z"; stored as naive UTC like every event.
    start_time: NaiveUTCDatetime
    end_time: NaiveUTCDatetime
    event_type: str = Field(
        default="custom",
        pattern=r"^(movie_night|reading_time|game_session|family_call|custom)$"
    )
    invite_parents: str = Field(
        default="both",
        pattern=r"^(both|parent_a|parent_b|none)$"
    )
    invite_contact_ids: List[str] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def _ends_after_start(self) -> "ChildEventCreate":
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


@router.post(
    "/child/create",
    status_code=status.HTTP_201_CREATED,
    summary="Child creates event",
    description="Allow a child to create events and invite parents or circle contacts."
)
async def create_child_event(
    event_data: ChildEventCreate,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Create an event as a child.

    - Child can set title, time, type, and invite parents/contacts
    - Events are always visible to both parents (co_parent visibility)
    - created_by is left null (child-created), child_ids includes this child
    """
    # Get child record for name
    child_result = await db.execute(
        select(Child).where(Child.id == str(current_child.child_id))
    )
    child = child_result.scalar_one_or_none()
    if not child:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Child profile not found"
        )

    # Get family file for parent IDs
    family_result = await db.execute(
        select(FamilyFile).where(FamilyFile.id == str(current_child.family_file_id))
    )
    family_file = family_result.scalar_one_or_none()
    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found"
        )

    # Build attendee list based on invite_parents
    attendee_ids = []
    if event_data.invite_parents in ("both", "parent_a") and family_file.parent_a_id:
        attendee_ids.append(str(family_file.parent_a_id))
    if event_data.invite_parents in ("both", "parent_b") and family_file.parent_b_id:
        attendee_ids.append(str(family_file.parent_b_id))

    # Category data with child creator info
    category_data = {
        "created_by_child_id": str(current_child.child_id),
        "created_by_child_name": child.display_name,
        "event_type": event_data.event_type,
        "invited_contact_ids": event_data.invite_contact_ids,
    }

    event = ScheduleEvent(
        family_file_id=str(current_child.family_file_id),
        title=event_data.title,
        description=event_data.description,
        start_time=event_data.start_time,
        end_time=event_data.end_time,
        event_type="regular",
        event_category="general",
        category_data=category_data,
        child_ids=[str(current_child.child_id)],
        visibility="co_parent",
        location_shared=False,
        custodial_parent_id=str(family_file.parent_a_id or family_file.parent_b_id or ""),
        status="scheduled",
        attendee_ids=attendee_ids,
    )

    db.add(event)
    await db.commit()
    await db.refresh(event)

    # Notify parents about the child-created event
    try:
        from app.services.push import push_service
        parent_ids = [pid for pid in [family_file.parent_a_id, family_file.parent_b_id] if pid]
        for parent_id in parent_ids:
            await push_service.send_notification(
                db=db,
                user_id=parent_id,
                title="New Event from Your Child",
                body=f"{child.display_name} added \"{event.title}\" to the family calendar",
                data={"type": "child_event", "event_id": str(event.id)},
            )
    except Exception as e:
        logger.warning(f"Failed to send child event push notification: {e}")

    return {
        "id": str(event.id),
        "title": event.title,
        "description": event.description,
        "start_time": _utc_iso(event.start_time),
        "end_time": _utc_iso(event.end_time),
        "event_type": event_data.event_type,
        "invite_parents": event_data.invite_parents,
        "created_by_child_name": child.display_name,
        "status": event.status,
    }


@router.get(
    "/child/upcoming",
    summary="Get child's upcoming events",
    description="Get upcoming events for the authenticated child."
)
async def get_child_upcoming_events(
    limit: int = 20,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get upcoming events for a child.

    Returns events where:
    - child_ids includes this child (parent-created events that tag this child)
    - category_data->created_by_child_id matches (child-created events)
    """
    child_id_str = str(current_child.child_id)
    family_file_id = str(current_child.family_file_id)
    now = datetime.utcnow()

    # Query events for this family file that are upcoming
    result = await db.execute(
        select(ScheduleEvent)
        .where(
            ScheduleEvent.family_file_id == family_file_id,
            ScheduleEvent.end_time >= now,
            ScheduleEvent.status == "scheduled",
            # A parent's private event stays private, even if a child is tagged.
            ScheduleEvent.visibility == "co_parent",
            # Narrow in SQL so a sibling's events can't use up the limit;
            # the exact match is checked below.
            or_(
                cast(ScheduleEvent.child_ids, String).contains(child_id_str),
                cast(ScheduleEvent.category_data, String).contains(child_id_str),
            ),
        )
        .order_by(ScheduleEvent.start_time.asc())
        .limit(max(1, min(limit, 100)) * 3)
    )
    all_events = result.scalars().all()

    # Filter to events relevant to this child
    child_events = []
    for event in all_events:
        is_child_created = (
            isinstance(event.category_data, dict)
            and event.category_data.get("created_by_child_id") == child_id_str
        )
        if kidspace_visible(event, child_id_str):
            child_events.append({
                "id": str(event.id),
                "title": event.title,
                "description": event.description,
                "start_time": _utc_iso(event.start_time),
                "end_time": _utc_iso(event.end_time),
                "event_type": (
                    event.category_data.get("event_type", "custom")
                    if isinstance(event.category_data, dict)
                    else "custom"
                ),
                "created_by_child": is_child_created,
                "status": event.status,
            })

    return child_events[: max(1, min(limit, 100))]
