"""
Service layer for CustodyExchange (Pickup/Dropoff) operations.

Handles creation, recurrence generation, and check-in logic.
"""

import uuid
import secrets
import logging
from datetime import datetime, timedelta
from typing import Optional, List, Tuple, Dict, Any
from sqlalchemy import select, and_, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)

from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.case import Case, CaseParticipant
from app.models.family_file import FamilyFile
from app.models.custody_day_record import CustodyDayRecord
from app.services.geolocation import GeolocationService
from app.services.custody_time import CustodyTimeService
from app.services.realtime import realtime_service, RealtimeEventType
from app.utils.timezone import strip_tz
from app.services.access_control import check_case_or_family_file_access


class CheckInNotAllowed(Exception):
    """Raised when a check-in is outside its window (checkin_enforcement flag)."""


async def _enforce_check_in_window(db: AsyncSession, exchange, instance, now: datetime) -> bool:
    """With the checkin_enforcement flag, refuse check-ins outside the window.

    Returns True when enforcement is on for this family (callers then also
    label off-site GPS check-ins as unverified).
    """
    from app.services import feature_flags

    if not exchange.family_file_id or not await feature_flags.is_enabled(
        db, exchange.family_file_id, "checkin_enforcement"
    ):
        return False
    if not instance.window_start or not instance.window_end:
        instance.window_start, instance.window_end = CustodyExchangeService.calculate_exchange_window(
            instance.scheduled_time,
            exchange.check_in_window_before_minutes or 30,
            exchange.check_in_window_after_minutes or 30,
        )
    if now < instance.window_start:
        mins = int((instance.window_start - now).total_seconds() // 60) + 1
        raise CheckInNotAllowed(f"Check-in opens in {mins} minute{'s' if mins != 1 else ''}.")
    if now > instance.window_end or instance.status in ("completed", "missed", "cancelled"):
        raise CheckInNotAllowed("This handoff's check-in window has closed.")
    return True


async def _is_exchange_parent(db: AsyncSession, exchange, user_id: str) -> bool:
    """True if the user is a parent in the exchange's family (case or family file).

    Every write to an exchange instance (check-in, GPS check-in, cancel) must
    pass this: check-ins are court evidence, so an outside account must never
    be able to fill a parent's slot.
    """
    if exchange.case_id:
        participant = await db.execute(
            select(CaseParticipant).where(
                and_(
                    CaseParticipant.case_id == exchange.case_id,
                    CaseParticipant.user_id == user_id,
                    CaseParticipant.is_active == True,  # noqa: E712
                )
            )
        )
        if participant.scalar_one_or_none():
            return True

    if exchange.family_file_id:
        family_file_result = await db.execute(
            select(FamilyFile).where(
                FamilyFile.id == exchange.family_file_id,
                or_(
                    FamilyFile.parent_a_id == user_id,
                    FamilyFile.parent_b_id == user_id,
                ),
            )
        )
        if family_file_result.scalar_one_or_none():
            return True

    return False


async def _check_case_or_family_file_access(
    db: AsyncSession,
    case_id: str,
    user_id: str
) -> Tuple[bool, str, bool]:
    """
    Check if user has access via Case Participant or Family File.
    Returns (has_access, effective_id, is_family_file).
    
    Delegates to centralized access control service.
    """
    result = await check_case_or_family_file_access(db, case_id, user_id)
    
    # Map AccessResult to expected tuple format
    effective_id = result.effective_case_id or case_id
    # Note: access_control might return None for effective_id if no access, but usually returns case_id
    
    return result.has_access, effective_id, result.is_family_file


class CustodyExchangeService:
    """Service for managing custody exchanges."""

    # Valid evidence sources for a check-in. Kept in sync with the
    # CHECK constraint and UI chip rendering. See
    # docs/architecture/ADR-001-percentage-contract.md and the migration
    # backend/alembic/versions/court_ready_exchange_integrity_20260417.py.
    VALID_CHECK_IN_SOURCES = (
        "gps",
        "qr",
        "manual",
        "silent_geofence",
        "coparent_confirm",
    )

    @staticmethod
    def _guard_completion(
        instance: CustodyExchangeInstance,
        exchange: CustodyExchange,
    ) -> None:
        """
        Refuse to promote an instance to ``status='completed'`` without the
        evidence required for court-grade proof.

        Requirements:
        - Parent exchange has both ``from_parent_id`` and ``to_parent_id`` set.
        - Both ``from_parent_checked_in`` and ``to_parent_checked_in`` are True.
        - Both ``from_parent_check_in_source`` and ``to_parent_check_in_source``
          are set to a known source tag.

        Raises:
            ValueError: if any requirement is unmet. The caller should either
                fix the missing evidence or leave the instance in a non-completed
                state (``disputed``, ``one_party_present``, etc.).

        This guard is belt-and-suspenders: a DB-level trigger enforces the
        parent-id requirement, and a CHECK constraint enforces the both-
        checked-in requirement. The service-level guard surfaces a clear
        error message before the DB rejects.
        """
        if not exchange.from_parent_id or not exchange.to_parent_id:
            raise ValueError(
                f"Refusing to complete instance {instance.id}: parent exchange "
                f"{exchange.id} missing from_parent_id or to_parent_id. "
                f"Assign both parents to the exchange before completing."
            )
        if not (
            instance.from_parent_checked_in and instance.to_parent_checked_in
        ):
            raise ValueError(
                f"Refusing to complete instance {instance.id}: both parents "
                f"must check in. from={instance.from_parent_checked_in}, "
                f"to={instance.to_parent_checked_in}."
            )
        if not (
            instance.from_parent_check_in_source
            and instance.to_parent_check_in_source
        ):
            raise ValueError(
                f"Refusing to complete instance {instance.id}: each check-in "
                f"must record its evidence source (gps/qr/manual/silent_geofence/"
                f"coparent_confirm). from_source="
                f"{instance.from_parent_check_in_source!r}, to_source="
                f"{instance.to_parent_check_in_source!r}."
            )

    @staticmethod
    async def create_exchange(
        db: AsyncSession,
        case_id: str,
        created_by: str,
        exchange_type: str,
        scheduled_time: datetime,
        title: Optional[str] = None,
        from_parent_id: Optional[str] = None,
        to_parent_id: Optional[str] = None,
        child_ids: Optional[List[str]] = None,
        pickup_child_ids: Optional[List[str]] = None,
        dropoff_child_ids: Optional[List[str]] = None,
        location: Optional[str] = None,
        location_notes: Optional[str] = None,
        duration_minutes: int = 30,
        is_recurring: bool = False,
        recurrence_pattern: Optional[str] = None,
        recurrence_days: Optional[List[int]] = None,
        recurrence_end_date: Optional[datetime] = None,
        items_to_bring: Optional[str] = None,
        special_instructions: Optional[str] = None,
        notes_visible_to_coparent: bool = True,
        # Silent Handoff settings
        location_lat: Optional[float] = None,
        location_lng: Optional[float] = None,
        geofence_radius_meters: int = 100,
        check_in_window_before_minutes: int = 30,
        check_in_window_after_minutes: int = 30,
        silent_handoff_enabled: bool = False,
        # Deprecated 2026-04 — both-parent check-in is sufficient evidence.
        # Parameter retained for API compatibility but always coerced to False.
        qr_confirmation_required: bool = False,
        # Swap flag
        is_swap: bool = False,
        swap_reason: Optional[str] = None,
    ) -> CustodyExchange:
        """Create a new custody exchange (pickup/dropoff)."""

        # Verify user has access (via case participant or family file)
        has_access, effective_id, is_family_file = await _check_case_or_family_file_access(
            db, case_id, created_by
        )
        if not has_access:
            raise ValueError("User is not a participant in this case")

        # Determine which ID to use
        actual_case_id = None if is_family_file else effective_id
        actual_family_file_id = case_id if is_family_file else None

        # Generate title if not provided
        if not title:
            type_label = {
                "pickup": "Pickup",
                "dropoff": "Dropoff",
                "both": "Exchange"
            }.get(exchange_type, "Exchange")
            title = f"{type_label}"
            if is_recurring:
                title += " (Recurring)"

        # Convert timezone-aware datetimes to naive UTC
        scheduled_time_naive = strip_tz(scheduled_time)
        recurrence_end_naive = strip_tz(recurrence_end_date)

        # Handle child_ids based on exchange_type
        # For "pickup": all children go to pickup_child_ids
        # For "dropoff": all children go to dropoff_child_ids
        # For "both": use the explicitly provided pickup/dropoff lists
        effective_pickup_ids = pickup_child_ids or []
        effective_dropoff_ids = dropoff_child_ids or []

        if exchange_type == "pickup" and child_ids and not pickup_child_ids:
            effective_pickup_ids = child_ids
        elif exchange_type == "dropoff" and child_ids and not dropoff_child_ids:
            effective_dropoff_ids = child_ids

        # Compute combined child_ids for backward compatibility
        combined_child_ids = list(set((child_ids or []) + effective_pickup_ids + effective_dropoff_ids))

        exchange = CustodyExchange(
            id=str(uuid.uuid4()),
            case_id=actual_case_id,
            family_file_id=actual_family_file_id,
            created_by=created_by,
            exchange_type=exchange_type,
            title=title,
            from_parent_id=from_parent_id,
            to_parent_id=to_parent_id,
            child_ids=combined_child_ids,
            pickup_child_ids=effective_pickup_ids,
            dropoff_child_ids=effective_dropoff_ids,
            location=location,
            location_notes=location_notes,
            scheduled_time=scheduled_time_naive,
            duration_minutes=duration_minutes,
            is_recurring=is_recurring,
            recurrence_pattern=recurrence_pattern,
            recurrence_days=recurrence_days,
            recurrence_end_date=recurrence_end_naive,
            items_to_bring=items_to_bring,
            special_instructions=special_instructions,
            notes_visible_to_coparent=notes_visible_to_coparent,
            status="active",
            # Silent Handoff settings
            location_lat=location_lat,
            location_lng=location_lng,
            geofence_radius_meters=geofence_radius_meters,
            check_in_window_before_minutes=check_in_window_before_minutes,
            check_in_window_after_minutes=check_in_window_after_minutes,
            silent_handoff_enabled=silent_handoff_enabled,
            # QR deprecated — always stored as False regardless of caller.
            qr_confirmation_required=False,
            # Swap flag
            is_swap=is_swap,
            swap_reason=swap_reason,
        )

        db.add(exchange)
        await db.flush()

        # Generate initial instances
        await CustodyExchangeService._generate_instances(
            db=db,
            exchange=exchange,
            start_date=scheduled_time_naive,
            weeks_ahead=8  # Generate 8 weeks of instances
        )

        await db.commit()

        # Reload with instances for the response
        result = await db.execute(
            select(CustodyExchange)
            .options(selectinload(CustodyExchange.instances))
            .where(CustodyExchange.id == exchange.id)
        )
        exchange = result.scalar_one()

        # WS5: Broadcast exchange creation via WebSocket
        broadcast_id = exchange.family_file_id or exchange.case_id
        if broadcast_id:
            await realtime_service.broadcast_exchange_created(
                family_file_id=broadcast_id,
                exchange_id=str(exchange.id),
                exchange_data={
                    "id": str(exchange.id),
                    "title": exchange.title,
                    "exchange_type": exchange.exchange_type,
                    "scheduled_time": exchange.scheduled_time.isoformat() if exchange.scheduled_time else None,
                    "location": exchange.location,
                    "is_recurring": exchange.is_recurring,
                    "status": exchange.status,
                }
            )

        return exchange

    @staticmethod
    async def _generate_instances(
        db: AsyncSession,
        exchange: CustodyExchange,
        start_date: datetime,
        weeks_ahead: int = 8
    ) -> List[CustodyExchangeInstance]:
        """Generate instances for a recurring or one-time exchange."""

        instances = []
        end_date = start_date + timedelta(weeks=weeks_ahead)

        if exchange.recurrence_end_date:
            end_date = min(end_date, exchange.recurrence_end_date)

        # Court-ready custody tracking: window_start/window_end MUST be set at
        # creation. auto_close_expired_windows selects on `window_end < now`,
        # and rows with a NULL window_end are invisible to it forever — a
        # no-show handoff would sit in status='scheduled' and never be recorded
        # as 'missed' (i.e. the court-evidence trail silently loses no-shows).
        w_before, w_after = CustodyExchangeService._window_minutes(exchange)

        if not exchange.is_recurring:
            # One-time exchange - just create one instance
            instance = CustodyExchangeInstance(
                id=str(uuid.uuid4()),
                exchange_id=exchange.id,
                scheduled_time=exchange.scheduled_time,
                status="scheduled",
                window_start=exchange.scheduled_time - timedelta(minutes=w_before),
                window_end=exchange.scheduled_time + timedelta(minutes=w_after),
            )
            db.add(instance)
            instances.append(instance)
        else:
            # Recurring exchange - generate based on pattern
            current_date = start_date

            while current_date <= end_date:
                # Check if this day matches the recurrence pattern
                should_create = False

                if exchange.recurrence_pattern == "weekly":
                    # Check if day of week matches
                    if exchange.recurrence_days:
                        if current_date.weekday() in [
                            (d - 1) % 7 for d in exchange.recurrence_days
                        ]:  # Convert Sun=0 to Python's Mon=0
                            should_create = True
                    else:
                        # Same day each week
                        if current_date.weekday() == exchange.scheduled_time.weekday():
                            should_create = True

                elif exchange.recurrence_pattern == "biweekly":
                    # Every two weeks on the same day
                    days_diff = (current_date - exchange.scheduled_time).days
                    if days_diff >= 0 and days_diff % 14 == 0:
                        should_create = True

                elif exchange.recurrence_pattern == "monthly":
                    # Same day of month
                    if current_date.day == exchange.scheduled_time.day:
                        should_create = True

                elif exchange.recurrence_pattern == "custom":
                    # Use recurrence_days as specific days
                    if exchange.recurrence_days and current_date.weekday() in [
                        (d - 1) % 7 for d in exchange.recurrence_days
                    ]:
                        should_create = True

                if should_create:
                    # Create instance at the scheduled time on this day
                    instance_time = current_date.replace(
                        hour=exchange.scheduled_time.hour,
                        minute=exchange.scheduled_time.minute,
                        second=0,
                        microsecond=0
                    )

                    # Check for exceptions
                    if exchange.recurrence_exceptions:
                        date_str = current_date.strftime("%Y-%m-%d")
                        if date_str in exchange.recurrence_exceptions:
                            current_date += timedelta(days=1)
                            continue

                    instance = CustodyExchangeInstance(
                        id=str(uuid.uuid4()),
                        exchange_id=exchange.id,
                        scheduled_time=instance_time,
                        status="scheduled",
                        window_start=instance_time - timedelta(minutes=w_before),
                        window_end=instance_time + timedelta(minutes=w_after),
                    )
                    db.add(instance)
                    instances.append(instance)

                current_date += timedelta(days=1)

        await db.flush()
        return instances

    @staticmethod
    def _window_minutes(exchange: CustodyExchange) -> tuple:
        """Check-in window (before, after) minutes with model defaults."""
        before = exchange.check_in_window_before_minutes
        after = exchange.check_in_window_after_minutes
        return (30 if before is None else before, 30 if after is None else after)

    @staticmethod
    async def regenerate_future_instances(
        db: AsyncSession,
        family_file_id: str,
        weeks_ahead: int = 8
    ) -> Dict[str, Any]:
        """
        Regenerate future instances for all recurring exchanges in a family file.
        This extends instances from now + weeks_ahead for exchanges that may have
        run out of pre-generated instances.
        """
        from app.models.family_file import FamilyFile

        # Get the family file to check for legacy_case_id
        ff_result = await db.execute(
            select(FamilyFile).where(FamilyFile.id == family_file_id)
        )
        family_file = ff_result.scalar_one_or_none()

        if not family_file:
            return {"error": "Family file not found", "exchanges_processed": 0}

        # Build filter for exchanges
        if family_file.legacy_case_id:
            exchange_filter = or_(
                CustodyExchange.family_file_id == family_file_id,
                CustodyExchange.case_id == family_file.legacy_case_id
            )
        else:
            exchange_filter = CustodyExchange.family_file_id == family_file_id

        # Get all recurring exchanges
        exchanges_result = await db.execute(
            select(CustodyExchange)
            .options(selectinload(CustodyExchange.instances))
            .where(
                and_(
                    exchange_filter,
                    CustodyExchange.is_recurring == True,
                    CustodyExchange.status == "active"
                )
            )
        )
        exchanges = exchanges_result.scalars().all()

        now = datetime.utcnow()
        end_date = now + timedelta(weeks=weeks_ahead)
        results = []

        for exchange in exchanges:
            # Get existing scheduled instance times
            existing_times = set()
            for inst in exchange.instances:
                if inst.scheduled_time:
                    existing_times.add(inst.scheduled_time.date())

            # Generate new instances for dates that don't exist
            new_instances = []
            current_date = now.replace(hour=0, minute=0, second=0, microsecond=0)

            while current_date <= end_date:
                should_create = False

                if exchange.recurrence_pattern == "weekly":
                    if exchange.recurrence_days:
                        if current_date.weekday() in [
                            (d - 1) % 7 for d in exchange.recurrence_days
                        ]:
                            should_create = True
                    else:
                        if current_date.weekday() == exchange.scheduled_time.weekday():
                            should_create = True
                elif exchange.recurrence_pattern == "biweekly":
                    days_diff = (current_date - exchange.scheduled_time.replace(
                        hour=0, minute=0, second=0, microsecond=0
                    )).days
                    if days_diff >= 0 and days_diff % 14 == 0:
                        should_create = True
                elif exchange.recurrence_pattern == "monthly":
                    if current_date.day == exchange.scheduled_time.day:
                        should_create = True
                elif exchange.recurrence_pattern == "custom":
                    if exchange.recurrence_days and current_date.weekday() in [
                        (d - 1) % 7 for d in exchange.recurrence_days
                    ]:
                        should_create = True

                if should_create and current_date.date() not in existing_times:
                    # Check for exceptions
                    if exchange.recurrence_exceptions:
                        date_str = current_date.strftime("%Y-%m-%d")
                        if date_str in exchange.recurrence_exceptions:
                            current_date += timedelta(days=1)
                            continue

                    instance_time = current_date.replace(
                        hour=exchange.scheduled_time.hour,
                        minute=exchange.scheduled_time.minute,
                        second=0,
                        microsecond=0
                    )

                    w_before, w_after = CustodyExchangeService._window_minutes(exchange)
                    instance = CustodyExchangeInstance(
                        id=str(uuid.uuid4()),
                        exchange_id=exchange.id,
                        scheduled_time=instance_time,
                        status="scheduled",
                        window_start=instance_time - timedelta(minutes=w_before),
                        window_end=instance_time + timedelta(minutes=w_after),
                    )
                    db.add(instance)
                    new_instances.append(instance)

                current_date += timedelta(days=1)

            results.append({
                "exchange_id": str(exchange.id),
                "exchange_title": exchange.title,
                "new_instances_created": len(new_instances),
                "new_instance_dates": [inst.scheduled_time.isoformat() for inst in new_instances]
            })

        await db.commit()

        return {
            "family_file_id": family_file_id,
            "exchanges_processed": len(exchanges),
            "results": results
        }

    @staticmethod
    async def get_exchange(
        db: AsyncSession,
        exchange_id: str,
        viewer_id: str
    ) -> Optional[CustodyExchange]:
        """Get a custody exchange by ID."""

        result = await db.execute(
            select(CustodyExchange)
            .options(selectinload(CustodyExchange.instances))
            .where(CustodyExchange.id == exchange_id)
        )
        exchange = result.scalar_one_or_none()

        if not exchange:
            return None

        # Verify viewer has access via CaseParticipant or FamilyFile
        has_access = False

        # Check Case Participant if exchange has case_id
        if exchange.case_id:
            participant = await db.execute(
                select(CaseParticipant).where(
                    and_(
                        CaseParticipant.case_id == exchange.case_id,
                        CaseParticipant.user_id == viewer_id,
                        CaseParticipant.is_active == True
                    )
                )
            )
            if participant.scalar_one_or_none():
                has_access = True

        # Check Family File if exchange has family_file_id
        if not has_access and exchange.family_file_id:
            family_file_result = await db.execute(
                select(FamilyFile).where(
                    FamilyFile.id == exchange.family_file_id,
                    or_(
                        FamilyFile.parent_a_id == viewer_id,
                        FamilyFile.parent_b_id == viewer_id
                    )
                )
            )
            if family_file_result.scalar_one_or_none():
                has_access = True

        if not has_access:
            return None

        return exchange

    @staticmethod
    async def list_exchanges_for_case(
        db: AsyncSession,
        case_id: str,
        viewer_id: str,
        status: Optional[str] = None,
        include_instances: bool = False
    ) -> List[CustodyExchange]:
        """List all custody exchanges for a case."""

        # Verify viewer has access (via case participant or family file)
        has_access, effective_id, is_family_file = await _check_case_or_family_file_access(
            db, case_id, viewer_id
        )
        if not has_access:
            return []

        # Query by the appropriate field
        if is_family_file:
            query = select(CustodyExchange).where(
                CustodyExchange.family_file_id == case_id
            )
        else:
            query = select(CustodyExchange).where(
                CustodyExchange.case_id == effective_id
            )

        if status:
            query = query.where(CustodyExchange.status == status)

        if include_instances:
            query = query.options(selectinload(CustodyExchange.instances))

        query = query.order_by(CustodyExchange.scheduled_time)

        result = await db.execute(query)
        return list(result.scalars().all())

    @staticmethod
    async def get_instances_in_range(
        db: AsyncSession,
        case_id: str,
        viewer_id: str,
        start_date: datetime,
        end_date: datetime
    ) -> List[CustodyExchangeInstance]:
        """Get exchange instances within a date range."""

        # Verify viewer has access (via case participant or family file)
        has_access, effective_id, is_family_file = await _check_case_or_family_file_access(
            db, case_id, viewer_id
        )
        if not has_access:
            return []

        # Build base conditions
        base_conditions = [
            CustodyExchange.status == "active",
            CustodyExchangeInstance.scheduled_time >= start_date,
            CustodyExchangeInstance.scheduled_time <= end_date
        ]

        # Add the appropriate ID filter
        if is_family_file:
            base_conditions.append(CustodyExchange.family_file_id == case_id)
        else:
            base_conditions.append(CustodyExchange.case_id == effective_id)

        query = (
            select(CustodyExchangeInstance)
            .join(CustodyExchange)
            .options(selectinload(CustodyExchangeInstance.exchange))
            .where(and_(*base_conditions))
            .order_by(CustodyExchangeInstance.scheduled_time.desc())
        )

        result = await db.execute(query)
        return list(result.scalars().all())

    @staticmethod
    async def get_upcoming_instances(
        db: AsyncSession,
        case_id: str,
        viewer_id: str,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        limit: int = 20
    ) -> List[CustodyExchangeInstance]:
        """Get upcoming exchange instances for a case."""

        # Verify viewer has access (via case participant or family file)
        has_access, effective_id, is_family_file = await _check_case_or_family_file_access(
            db, case_id, viewer_id
        )
        if not has_access:
            return []

        if not start_date:
            start_date = datetime.utcnow()

        # Build base conditions
        base_conditions = [
            CustodyExchange.status == "active",
            CustodyExchangeInstance.scheduled_time >= start_date,
            CustodyExchangeInstance.status.in_(["scheduled", "rescheduled"])
        ]

        # Add the appropriate ID filter
        if is_family_file:
            base_conditions.append(CustodyExchange.family_file_id == case_id)
        else:
            base_conditions.append(CustodyExchange.case_id == effective_id)

        query = (
            select(CustodyExchangeInstance)
            .join(CustodyExchange)
            .options(selectinload(CustodyExchangeInstance.exchange))
            .where(and_(*base_conditions))
        )

        if end_date:
            query = query.where(CustodyExchangeInstance.scheduled_time <= end_date)

        query = query.order_by(CustodyExchangeInstance.scheduled_time).limit(limit)

        result = await db.execute(query)
        return list(result.scalars().all())

    @staticmethod
    async def update_exchange(
        db: AsyncSession,
        exchange_id: str,
        user_id: str,
        **updates
    ) -> Optional[CustodyExchange]:
        """Update a custody exchange."""

        exchange = await CustodyExchangeService.get_exchange(db, exchange_id, user_id)
        if not exchange:
            return None

        for key, value in updates.items():
            if value is not None and hasattr(exchange, key):
                setattr(exchange, key, value)

        exchange.updated_at = datetime.utcnow()
        await db.commit()
        await db.refresh(exchange)

        # WS5: Broadcast exchange update via WebSocket
        broadcast_id = exchange.family_file_id or exchange.case_id
        if broadcast_id:
            await realtime_service.broadcast_exchange_updated(
                family_file_id=broadcast_id,
                exchange_id=str(exchange.id),
                exchange_data={
                    "id": str(exchange.id),
                    "title": exchange.title,
                    "exchange_type": exchange.exchange_type,
                    "scheduled_time": exchange.scheduled_time.isoformat() if exchange.scheduled_time else None,
                    "location": exchange.location,
                    "status": exchange.status,
                }
            )

        return exchange

    @staticmethod
    async def check_in(
        db: AsyncSession,
        instance_id: str,
        user_id: str,
        notes: Optional[str] = None
    ) -> Optional[CustodyExchangeInstance]:
        """Record a parent check-in for an exchange instance."""

        # Row lock: both parents can check in at the same moment.
        result = await db.execute(
            select(CustodyExchangeInstance)
            .options(selectinload(CustodyExchangeInstance.exchange))
            .where(CustodyExchangeInstance.id == instance_id)
            .with_for_update()
        )
        instance = result.scalar_one_or_none()

        if not instance:
            return None

        exchange = instance.exchange
        if not await _is_exchange_parent(db, exchange, user_id):
            return None

        await _enforce_check_in_window(db, exchange, instance, datetime.utcnow())

        # Determine which parent is checking in. Every check-in records its
        # evidence source so the court export can reconstruct the chain.
        if user_id == exchange.from_parent_id:
            instance.from_parent_checked_in = True
            instance.from_parent_check_in_time = datetime.utcnow()
            instance.from_parent_check_in_source = "manual"
        elif user_id == exchange.to_parent_id:
            instance.to_parent_checked_in = True
            instance.to_parent_check_in_time = datetime.utcnow()
            instance.to_parent_check_in_source = "manual"
        else:
            # User is a participant but not specified as from/to
            # Allow them to check in as from_parent if not set
            if not instance.from_parent_checked_in:
                instance.from_parent_checked_in = True
                instance.from_parent_check_in_time = datetime.utcnow()
                instance.from_parent_check_in_source = "manual"
            elif not instance.to_parent_checked_in:
                instance.to_parent_checked_in = True
                instance.to_parent_check_in_time = datetime.utcnow()
                instance.to_parent_check_in_source = "manual"

        if notes:
            instance.notes = notes

        # Mark as completed if both parents checked in — guard rejects any
        # promotion without both parent ids, both booleans, and both sources.
        if instance.from_parent_checked_in and instance.to_parent_checked_in:
            CustodyExchangeService._guard_completion(instance, exchange)
            instance.status = "completed"
            if "gps_unverified" in (
                instance.from_parent_check_in_source, instance.to_parent_check_in_source
            ):
                instance.handoff_outcome = "completed_unverified"
            instance.completed_at = datetime.utcnow()

            # Update custody day record when exchange completes
            from app.services.custody_time import CustodyTimeService
            await CustodyTimeService.update_custody_from_exchange(db, instance)

            # Update custody override on the specific children in this exchange
            # Only update children involved in the exchange, not all family children
            from app.models.child import Child
            exchange_child_ids = exchange.child_ids if isinstance(exchange.child_ids, list) else (
                [exchange.child_ids] if exchange.child_ids else []
            )

            if exchange_child_ids:
                # Filter to only children involved in this exchange
                children_result = await db.execute(
                    select(Child).where(
                        Child.id.in_(exchange_child_ids),
                        Child.is_active == True
                    )
                )
            else:
                # Fallback for legacy exchanges without child_ids
                children_result = await db.execute(
                    select(Child).where(
                        Child.family_file_id == exchange.family_file_id,
                        Child.is_active == True
                    )
                )
            children = children_result.scalars().all()

            for child in children:
                # Set custody to the receiving parent (to_parent)
                child.current_custody_parent_id = exchange.to_parent_id
                child.custody_override_at = datetime.utcnow()
                child.custody_override_by = user_id  # Record who completed the exchange

        instance.updated_at = datetime.utcnow()
        await db.commit()
        await db.refresh(instance)
        from app.services.schedule_engine.tracker import refresh_after_exchange
        await refresh_after_exchange(db, exchange, instance)

        # WS5: Broadcast check-in via WebSocket
        broadcast_id = exchange.family_file_id or exchange.case_id
        if broadcast_id:
            # Determine checkin type based on which parent checked in
            checkin_type = None
            if user_id == exchange.from_parent_id:
                checkin_type = "from_parent"
            elif user_id == exchange.to_parent_id:
                checkin_type = "to_parent"
            else:
                # Fallback for unassigned parents
                if instance.from_parent_checked_in and not instance.to_parent_checked_in:
                    checkin_type = "from_parent"
                elif instance.to_parent_checked_in:
                    checkin_type = "to_parent"

            await realtime_service.broadcast_exchange_checkin(
                family_file_id=broadcast_id,
                exchange_id=str(exchange.id),
                parent_id=user_id,
                checkin_type=checkin_type or "unknown",
                location=None  # No GPS data in basic check-in
            )

        return instance

    @staticmethod
    async def cancel_instance(
        db: AsyncSession,
        instance_id: str,
        user_id: str,
        notes: Optional[str] = None
    ) -> Optional[CustodyExchangeInstance]:
        """Cancel a specific exchange instance."""

        result = await db.execute(
            select(CustodyExchangeInstance)
            .options(selectinload(CustodyExchangeInstance.exchange))
            .where(CustodyExchangeInstance.id == instance_id)
        )
        instance = result.scalar_one_or_none()

        if not instance:
            return None

        exchange = instance.exchange
        if not await _is_exchange_parent(db, exchange, user_id):
            return None

        instance.status = "cancelled"
        if notes:
            instance.notes = notes
        instance.updated_at = datetime.utcnow()

        await db.commit()
        await db.refresh(instance)

        return instance

    @staticmethod
    def filter_for_viewer(
        exchange: CustodyExchange,
        viewer_id: str,
        other_parent_name: Optional[str] = None,
        other_parent_id: Optional[str] = None
    ) -> dict:
        """Filter exchange data based on viewer permissions.

        Also calculates viewer-perspective fields:
        - viewer_role: 'pickup', 'dropoff', or 'both' from the viewer's perspective
        - viewer_pickup_child_ids: children the viewer is picking up
        - viewer_dropoff_child_ids: children the viewer is dropping off
        """

        is_owner = exchange.created_by == viewer_id
        is_creator = exchange.created_by == viewer_id

        # Effective case_id for API response
        effective_case_id = exchange.case_id if exchange.case_id else exchange.family_file_id

        # Get original child IDs from creator's perspective
        original_pickup_ids = exchange.pickup_child_ids or []
        original_dropoff_ids = exchange.dropoff_child_ids or []

        # Calculate viewer-perspective child IDs
        # If viewer is NOT the creator, we need to reverse the perspective:
        # - What creator calls "pickup" is "dropoff" for the other parent
        # - What creator calls "dropoff" is "pickup" for the other parent
        if is_creator:
            viewer_pickup_child_ids = original_pickup_ids
            viewer_dropoff_child_ids = original_dropoff_ids
        else:
            # Reverse: creator's pickup = viewer's dropoff, creator's dropoff = viewer's pickup
            viewer_pickup_child_ids = original_dropoff_ids
            viewer_dropoff_child_ids = original_pickup_ids

        # Calculate viewer's role based on what children they have to pickup/dropoff
        has_pickups = len(viewer_pickup_child_ids) > 0
        has_dropoffs = len(viewer_dropoff_child_ids) > 0

        if has_pickups and has_dropoffs:
            viewer_role = "both"
        elif has_pickups:
            viewer_role = "pickup"
        elif has_dropoffs:
            viewer_role = "dropoff"
        else:
            # Fallback to exchange_type if no child-specific data
            # But adjust based on whether viewer is the creator
            exchange_type = exchange.exchange_type
            if is_creator:
                viewer_role = exchange_type
            else:
                # Reverse the role for non-creator
                if exchange_type == "pickup":
                    viewer_role = "dropoff"
                elif exchange_type == "dropoff":
                    viewer_role = "pickup"
                else:
                    viewer_role = "both"

        data = {
            "id": exchange.id,
            "case_id": effective_case_id,
            "family_file_id": exchange.family_file_id,
            "created_by": exchange.created_by,
            "exchange_type": exchange.exchange_type,
            "title": exchange.title,
            "from_parent_id": exchange.from_parent_id,
            "to_parent_id": exchange.to_parent_id,
            "child_ids": exchange.child_ids,
            "pickup_child_ids": exchange.pickup_child_ids or [],
            "dropoff_child_ids": exchange.dropoff_child_ids or [],
            "location": exchange.location,
            "scheduled_time": exchange.scheduled_time,
            "duration_minutes": exchange.duration_minutes,
            "is_recurring": exchange.is_recurring,
            "recurrence_pattern": exchange.recurrence_pattern,
            "recurrence_days": exchange.recurrence_days,
            "recurrence_end_date": exchange.recurrence_end_date,
            "items_to_bring": exchange.items_to_bring,
            "status": exchange.status,
            "notes_visible_to_coparent": exchange.notes_visible_to_coparent,
            "is_owner": is_owner,
            "created_at": exchange.created_at,
            "updated_at": exchange.updated_at,
            # Viewer-perspective fields
            "viewer_role": viewer_role,
            "viewer_pickup_child_ids": viewer_pickup_child_ids,
            "viewer_dropoff_child_ids": viewer_dropoff_child_ids,
            "other_parent_name": other_parent_name,
            "other_parent_id": other_parent_id,
        }

        # Only show location_notes and special_instructions if visible
        if is_owner or exchange.notes_visible_to_coparent:
            data["location_notes"] = exchange.location_notes
            data["special_instructions"] = exchange.special_instructions
        else:
            data["location_notes"] = None
            data["special_instructions"] = None

        # Calculate next occurrence - only if instances are already loaded
        # Check if instances relationship is loaded to avoid async issues
        from sqlalchemy.orm import object_session
        from sqlalchemy.orm.attributes import instance_state

        state = instance_state(exchange)
        instances_loaded = 'instances' in state.dict

        if instances_loaded and exchange.instances:
            upcoming = [
                i for i in exchange.instances
                if i.status == "scheduled" and i.scheduled_time >= datetime.utcnow()
            ]
            if upcoming:
                data["next_occurrence"] = min(i.scheduled_time for i in upcoming)
            else:
                data["next_occurrence"] = None
        else:
            data["next_occurrence"] = None

        # Include Silent Handoff settings
        data["location_lat"] = exchange.location_lat
        data["location_lng"] = exchange.location_lng
        data["geofence_radius_meters"] = exchange.geofence_radius_meters
        data["check_in_window_before_minutes"] = exchange.check_in_window_before_minutes
        data["check_in_window_after_minutes"] = exchange.check_in_window_after_minutes
        data["silent_handoff_enabled"] = exchange.silent_handoff_enabled
        data["qr_confirmation_required"] = exchange.qr_confirmation_required

        # Swap fields
        data["is_swap"] = exchange.is_swap
        data["swap_reason"] = exchange.swap_reason

        return data

    @staticmethod
    async def get_other_parent_info(
        db: AsyncSession,
        exchange: CustodyExchange,
        viewer_id: str
    ) -> Tuple[Optional[str], Optional[str]]:
        """
        Get the other parent's name and ID for an exchange.

        Returns a tuple of (other_parent_name, other_parent_id).
        """
        from app.models.user import User

        other_parent_id = None
        other_parent_name = None

        # Determine other parent from the exchange's from_parent_id/to_parent_id
        if exchange.from_parent_id and exchange.to_parent_id:
            if str(viewer_id) == str(exchange.from_parent_id):
                other_parent_id = exchange.to_parent_id
            elif str(viewer_id) == str(exchange.to_parent_id):
                other_parent_id = exchange.from_parent_id

        # If not found via from/to, try via FamilyFile
        if not other_parent_id and exchange.family_file_id:
            family_file_result = await db.execute(
                select(FamilyFile).where(FamilyFile.id == exchange.family_file_id)
            )
            family_file = family_file_result.scalar_one_or_none()
            if family_file:
                if str(viewer_id) == str(family_file.parent_a_id):
                    other_parent_id = family_file.parent_b_id
                elif str(viewer_id) == str(family_file.parent_b_id):
                    other_parent_id = family_file.parent_a_id

        # If still not found, try via CaseParticipant
        if not other_parent_id and exchange.case_id:
            participants_result = await db.execute(
                select(CaseParticipant).where(
                    and_(
                        CaseParticipant.case_id == exchange.case_id,
                        CaseParticipant.is_active == True,
                        CaseParticipant.user_id != viewer_id
                    )
                )
            )
            other_participant = participants_result.scalar_one_or_none()
            if other_participant:
                other_parent_id = other_participant.user_id

        # Look up the other parent's name
        if other_parent_id:
            user_result = await db.execute(
                select(User).where(User.id == other_parent_id)
            )
            user = user_result.scalar_one_or_none()
            if user:
                other_parent_name = f"{user.first_name} {user.last_name or ''}".strip()

        return other_parent_name, other_parent_id

    @staticmethod
    async def get_other_parent_info_batch(
        db: AsyncSession,
        exchanges: list,
        viewer_id: str,
    ) -> dict:
        """Batched equivalent of get_other_parent_info for list endpoints.

        Returns {exchange_id: (other_parent_name, other_parent_id)}. Mirrors the
        per-row tier logic (direct from/to parent → FamilyFile → CaseParticipant,
        then User name lookup) but runs at most 3 queries TOTAL regardless of how
        many exchanges are passed — versus up to 3 per exchange in a loop. This
        removes the N+1 (identical User/FamilyFile lookups repeated per instance)
        that held the DB connection open for dozens of round-trips per request.
        """
        from app.models.user import User

        by_id = {}
        for ex in exchanges:
            if ex is not None and ex.id not in by_id:
                by_id[ex.id] = ex

        oid: dict = {}                 # exchange_id -> other_parent_id
        need_family: dict = {}         # family_file_id -> [exchange_id]
        need_case: dict = {}           # case_id -> [exchange_id]

        # Tier 1: direct from/to parent (no query)
        for exid, ex in by_id.items():
            if ex.from_parent_id and ex.to_parent_id:
                if str(viewer_id) == str(ex.from_parent_id):
                    oid[exid] = ex.to_parent_id
                elif str(viewer_id) == str(ex.to_parent_id):
                    oid[exid] = ex.from_parent_id
            if exid not in oid and ex.family_file_id:
                need_family.setdefault(ex.family_file_id, []).append(exid)

        # Tier 2: batch FamilyFile lookup
        if need_family:
            ff_rows = (await db.execute(
                select(FamilyFile).where(FamilyFile.id.in_(list(need_family.keys())))
            )).scalars().all()
            ff_map = {str(ff.id): ff for ff in ff_rows}
            for ffid, exids in need_family.items():
                ff = ff_map.get(str(ffid))
                for exid in exids:
                    if ff:
                        if str(viewer_id) == str(ff.parent_a_id):
                            oid[exid] = ff.parent_b_id
                        elif str(viewer_id) == str(ff.parent_b_id):
                            oid[exid] = ff.parent_a_id

        # Tier 3 candidates: any still-unresolved exchange with a case_id
        for exid, ex in by_id.items():
            if exid not in oid and ex.case_id:
                need_case.setdefault(ex.case_id, []).append(exid)
        if need_case:
            cp_rows = (await db.execute(
                select(CaseParticipant).where(and_(
                    CaseParticipant.case_id.in_(list(need_case.keys())),
                    CaseParticipant.is_active == True,
                    CaseParticipant.user_id != viewer_id,
                ))
            )).scalars().all()
            cp_by_case: dict = {}
            for cp in cp_rows:
                cp_by_case.setdefault(str(cp.case_id), cp)  # first active non-viewer
            for cid, exids in need_case.items():
                cp = cp_by_case.get(str(cid))
                if cp:
                    for exid in exids:
                        oid.setdefault(exid, cp.user_id)

        # Batch User name lookup (the main N+1 offender — same parents repeat)
        uids = list({str(v) for v in oid.values() if v})
        name_by_uid: dict = {}
        if uids:
            users = (await db.execute(select(User).where(User.id.in_(uids)))).scalars().all()
            name_by_uid = {
                str(u.id): f"{u.first_name} {u.last_name or ''}".strip() for u in users
            }

        return {
            exid: (name_by_uid.get(str(oid.get(exid))), oid.get(exid))
            for exid in by_id
        }

    # ============================================================
    # Silent Handoff Methods
    # ============================================================

    @staticmethod
    def calculate_exchange_window(
        scheduled_time: datetime,
        before_minutes: int,
        after_minutes: int
    ) -> Tuple[datetime, datetime]:
        """
        Calculate the check-in window boundaries for an exchange.

        Args:
            scheduled_time: The scheduled exchange time
            before_minutes: How many minutes before exchange to allow check-in
            after_minutes: How many minutes after exchange to allow check-in

        Returns:
            Tuple of (window_start, window_end)
        """
        window_start = scheduled_time - timedelta(minutes=before_minutes)
        window_end = scheduled_time + timedelta(minutes=after_minutes)
        return window_start, window_end

    @staticmethod
    def is_within_exchange_window(
        current_time: datetime,
        scheduled_time: datetime,
        before_minutes: int,
        after_minutes: int
    ) -> bool:
        """Check if current time is within the exchange window."""
        window_start, window_end = CustodyExchangeService.calculate_exchange_window(
            scheduled_time, before_minutes, after_minutes
        )
        return window_start <= current_time <= window_end

    @staticmethod
    async def check_in_with_gps(
        db: AsyncSession,
        instance_id: str,
        user_id: str,
        latitude: float,
        longitude: float,
        device_accuracy: float,
        notes: Optional[str] = None
    ) -> Optional[CustodyExchangeInstance]:
        """
        GPS-verified check-in for Silent Handoff.

        Records GPS coordinates, calculates distance from exchange location,
        and determines if user is within geofence.

        Privacy: This captures a single GPS fix at check-in time only,
        not continuous tracking.

        Args:
            db: Database session
            instance_id: Exchange instance ID
            user_id: User checking in
            latitude: User's GPS latitude
            longitude: User's GPS longitude
            device_accuracy: Device-reported GPS accuracy in meters
            notes: Optional check-in notes

        Returns:
            Updated CustodyExchangeInstance or None if not found
        """
        result = await db.execute(
            select(CustodyExchangeInstance)
            .options(selectinload(CustodyExchangeInstance.exchange))
            .where(CustodyExchangeInstance.id == instance_id)
            .with_for_update()
        )
        instance = result.scalar_one_or_none()

        if not instance:
            return None

        exchange = instance.exchange
        if not await _is_exchange_parent(db, exchange, user_id):
            return None
        now = datetime.utcnow()
        enforcing = await _enforce_check_in_window(db, exchange, instance, now)

        # Calculate exchange window if not set
        if not instance.window_start or not instance.window_end:
            window_start, window_end = CustodyExchangeService.calculate_exchange_window(
                instance.scheduled_time,
                exchange.check_in_window_before_minutes,
                exchange.check_in_window_after_minutes
            )
            instance.window_start = window_start
            instance.window_end = window_end

        # Calculate distance and geofence status
        in_geofence = None
        distance_meters = None

        if exchange.location_lat is not None and exchange.location_lng is not None:
            in_geofence, distance_meters = GeolocationService.is_within_geofence(
                user_lat=latitude,
                user_lng=longitude,
                geofence_lat=exchange.location_lat,
                geofence_lng=exchange.location_lng,
                radius_meters=exchange.geofence_radius_meters,
                device_accuracy_meters=device_accuracy
            )

        # Determine which parent is checking in and record GPS data.
        # Source is 'silent_geofence' when the fix is inside the geofence
        # (a passive, zero-tap handoff); otherwise plain 'gps' (manual tap
        # with location enabled but fence missed or unset).
        gps_source = "silent_geofence" if in_geofence is True else "gps"
        if enforcing and in_geofence is False:
            # Recorded as evidence, but not a verified on-site handoff.
            gps_source = "gps_unverified"
        if user_id == exchange.from_parent_id:
            instance.from_parent_checked_in = True
            instance.from_parent_check_in_time = now
            instance.from_parent_check_in_lat = latitude
            instance.from_parent_check_in_lng = longitude
            instance.from_parent_device_accuracy = device_accuracy
            instance.from_parent_distance_meters = distance_meters
            instance.from_parent_in_geofence = in_geofence
            instance.from_parent_check_in_source = gps_source
        elif user_id == exchange.to_parent_id:
            instance.to_parent_checked_in = True
            instance.to_parent_check_in_time = now
            instance.to_parent_check_in_lat = latitude
            instance.to_parent_check_in_lng = longitude
            instance.to_parent_device_accuracy = device_accuracy
            instance.to_parent_distance_meters = distance_meters
            instance.to_parent_in_geofence = in_geofence
            instance.to_parent_check_in_source = gps_source
        else:
            # Fallback for unassigned parents - fill in order
            if not instance.from_parent_checked_in:
                instance.from_parent_checked_in = True
                instance.from_parent_check_in_time = now
                instance.from_parent_check_in_lat = latitude
                instance.from_parent_check_in_lng = longitude
                instance.from_parent_device_accuracy = device_accuracy
                instance.from_parent_distance_meters = distance_meters
                instance.from_parent_in_geofence = in_geofence
                instance.from_parent_check_in_source = gps_source
            elif not instance.to_parent_checked_in:
                instance.to_parent_checked_in = True
                instance.to_parent_check_in_time = now
                instance.to_parent_check_in_lat = latitude
                instance.to_parent_check_in_lng = longitude
                instance.to_parent_device_accuracy = device_accuracy
                instance.to_parent_distance_meters = distance_meters
                instance.to_parent_in_geofence = in_geofence
                instance.to_parent_check_in_source = gps_source

        if notes:
            if instance.notes:
                instance.notes = f"{instance.notes}\n{notes}"
            else:
                instance.notes = notes

        # QR confirmation was deprecated in 2026-04 — both-parent check-in
        # (via GPS or manual tap) is sufficient evidence of a completed
        # handoff. The ``qr_confirmation_*`` columns remain on the model
        # for backward compatibility with historical rows, but no new
        # tokens are generated and ``qr_confirmation_required`` is
        # effectively ignored by the completion path. See ADR-001.

        # Update handoff outcome
        instance.handoff_outcome = CustodyExchangeService._determine_handoff_outcome(
            instance, exchange
        )

        # Auto-complete when both parents have checked in. Guard rejects any
        # promotion without both parent ids, both booleans, and both sources.
        if (instance.from_parent_checked_in and
            instance.to_parent_checked_in):
            CustodyExchangeService._guard_completion(instance, exchange)
            instance.status = "completed"
            if "gps_unverified" in (
                instance.from_parent_check_in_source, instance.to_parent_check_in_source
            ):
                instance.handoff_outcome = "completed_unverified"
            instance.completed_at = now

            # Update custody day record when exchange completes
            from app.services.custody_time import CustodyTimeService
            await CustodyTimeService.update_custody_from_exchange(db, instance)

        instance.updated_at = now
        await db.commit()
        await db.refresh(instance)
        from app.services.schedule_engine.tracker import refresh_after_exchange
        await refresh_after_exchange(db, exchange, instance)

        # WS5: Broadcast GPS check-in via WebSocket
        broadcast_id = exchange.family_file_id or exchange.case_id
        if broadcast_id:
            # Determine checkin type based on which parent checked in
            checkin_type = None
            if user_id == exchange.from_parent_id:
                checkin_type = "from_parent"
            elif user_id == exchange.to_parent_id:
                checkin_type = "to_parent"
            else:
                # Fallback for unassigned parents
                if instance.from_parent_checked_in and not instance.to_parent_checked_in:
                    checkin_type = "from_parent"
                elif instance.to_parent_checked_in:
                    checkin_type = "to_parent"

            await realtime_service.broadcast_exchange_checkin(
                family_file_id=broadcast_id,
                exchange_id=str(exchange.id),
                parent_id=user_id,
                checkin_type=checkin_type or "unknown",
                location={
                    "latitude": latitude,
                    "longitude": longitude,
                    "accuracy": device_accuracy,
                    "in_geofence": in_geofence,
                    "distance_meters": distance_meters
                }
            )

            # WS6: Broadcast geofence entry notification if within geofence
            if in_geofence:
                # Get user name for notification
                from app.models.user import User
                result = await db.execute(
                    select(User).where(User.id == user_id)
                )
                user = result.scalar_one_or_none()

                if user:
                    parent_name = f"{user.first_name} {user.last_name}".strip() or "Parent"

                    await realtime_service.broadcast_geofence_entry(
                        family_file_id=broadcast_id,
                        exchange_id=str(exchange.id),
                        parent_id=user_id,
                        parent_name=parent_name,
                        location={
                            "latitude": latitude,
                            "longitude": longitude,
                            "accuracy": device_accuracy,
                            "distance_meters": distance_meters
                        }
                    )

        return instance

    @staticmethod
    def _determine_handoff_outcome(
        instance: CustodyExchangeInstance,
        exchange: CustodyExchange
    ) -> str:
        """Determine the handoff outcome based on check-in status.

        QR confirmation was deprecated in 2026-04: once both parents have
        checked in (via GPS, silent-geofence, or manual tap), the handoff
        is considered completed. The ``exchange`` parameter is retained
        for signature compatibility and future outcome rules.
        """
        both_checked_in = instance.from_parent_checked_in and instance.to_parent_checked_in

        if both_checked_in:
            return "completed"
        elif instance.from_parent_checked_in or instance.to_parent_checked_in:
            return "one_party_present"
        else:
            return "pending"

    @staticmethod
    async def confirm_qr(
        db: AsyncSession,
        instance_id: str,
        user_id: str,
        confirmation_token: str
    ) -> Optional[CustodyExchangeInstance]:
        """
        Confirm exchange via QR code scan.

        The confirming parent scans the QR code displayed by the other parent
        to mutually verify presence at the exchange location.

        Args:
            db: Database session
            instance_id: Exchange instance ID
            user_id: User scanning the QR code
            confirmation_token: Token from the QR code

        Returns:
            Updated CustodyExchangeInstance or None

        Raises:
            ValueError: If token is invalid
        """
        result = await db.execute(
            select(CustodyExchangeInstance)
            .options(selectinload(CustodyExchangeInstance.exchange))
            .where(CustodyExchangeInstance.id == instance_id)
        )
        instance = result.scalar_one_or_none()

        if not instance:
            return None

        # Verify token matches
        if instance.qr_confirmation_token != confirmation_token:
            raise ValueError("Invalid confirmation token")

        # Record confirmation. QR is the *mutual* verification step, so the
        # scanning parent's check-in (if not already recorded via GPS/manual)
        # is captured here with source='qr'. The OTHER parent must have
        # previously checked in via some other source — we never allow a
        # single QR scan to complete an exchange by itself.
        exchange = instance.exchange
        now = datetime.utcnow()
        instance.qr_confirmed_at = now
        instance.qr_confirmed_by = user_id

        # Figure out which parent is scanning and promote their check-in if
        # still missing.
        if user_id == exchange.from_parent_id:
            if not instance.from_parent_checked_in:
                instance.from_parent_checked_in = True
                instance.from_parent_check_in_time = now
                instance.from_parent_check_in_source = "qr"
        elif user_id == exchange.to_parent_id:
            if not instance.to_parent_checked_in:
                instance.to_parent_checked_in = True
                instance.to_parent_check_in_time = now
                instance.to_parent_check_in_source = "qr"
        else:
            # Fallback: fill the first missing slot. This preserves the
            # legacy behavior where a participant who is neither from nor to
            # can still confirm (e.g. family-file exchange with unassigned
            # parents). _guard_completion will reject if both parents aren't
            # ultimately identified on the exchange.
            if not instance.from_parent_checked_in:
                instance.from_parent_checked_in = True
                instance.from_parent_check_in_time = now
                instance.from_parent_check_in_source = "qr"
            elif not instance.to_parent_checked_in:
                instance.to_parent_checked_in = True
                instance.to_parent_check_in_time = now
                instance.to_parent_check_in_source = "qr"

        # Guard before promoting. If this raises, we leave the QR
        # confirmation recorded but status stays as-is so the admin/court
        # trail shows the attempt.
        CustodyExchangeService._guard_completion(instance, exchange)
        instance.status = "completed"
        instance.completed_at = now
        instance.handoff_outcome = "completed"
        instance.updated_at = now

        # Update custody day record when exchange completes via QR
        from app.services.custody_time import CustodyTimeService
        await CustodyTimeService.update_custody_from_exchange(db, instance)

        await db.commit()
        await db.refresh(instance)

        return instance

    @staticmethod
    async def get_instance_with_exchange(
        db: AsyncSession,
        instance_id: str
    ) -> Optional[CustodyExchangeInstance]:
        """Get an instance with its parent exchange loaded."""
        result = await db.execute(
            select(CustodyExchangeInstance)
            .options(selectinload(CustodyExchangeInstance.exchange))
            .where(CustodyExchangeInstance.id == instance_id)
        )
        return result.scalar_one_or_none()

    @staticmethod
    async def auto_close_expired_windows(db: AsyncSession) -> int:
        """
        Auto-close exchange instances where the window has expired.

        This should be run as a background task (e.g., every 5 minutes).

        Returns:
            Count of instances closed
        """
        now = datetime.utcnow()

        # Snapshot candidate ids without locks, then lock + process one at a
        # time. FOR UPDATE SKIP LOCKED lets concurrent schedulers (one per web
        # instance) partition the work instead of double-closing, and
        # per-instance commits keep notification I/O from holding row locks.
        #
        # NULL-robustness (court-critical): instance generation historically
        # did NOT populate window_end, and `window_end < now` is NULL-false in
        # SQL — so every such instance was invisible to this sweep forever and
        # a no-show handoff was never recorded as 'missed'. Include NULL-window
        # rows whose scheduled_time has passed (the real window is derived from
        # the parent exchange inside the loop), and treat auto_closed via
        # isnot(True) so NULLs there can't hide rows either.
        id_result = await db.execute(
            select(CustodyExchangeInstance.id)
            .where(
                and_(
                    CustodyExchangeInstance.status == "scheduled",
                    CustodyExchangeInstance.auto_closed.isnot(True),
                    or_(
                        CustodyExchangeInstance.window_end < now,
                        and_(
                            CustodyExchangeInstance.window_end.is_(None),
                            CustodyExchangeInstance.scheduled_time < now,
                        ),
                    ),
                )
            )
        )
        candidate_ids = [row[0] for row in id_result.all()]

        closed_count = 0
        for instance_id in candidate_ids:
            locked = await db.execute(
                select(CustodyExchangeInstance)
                .where(
                    and_(
                        CustodyExchangeInstance.id == instance_id,
                        CustodyExchangeInstance.status == "scheduled",
                        CustodyExchangeInstance.auto_closed.isnot(True),
                    )
                )
                .with_for_update(skip_locked=True)
            )
            instance = locked.scalar_one_or_none()
            if instance is None:
                # Another scheduler holds/closed it.
                continue

            exchange = (
                await db.execute(
                    select(CustodyExchange).where(
                        CustodyExchange.id == instance.exchange_id
                    )
                )
            ).scalar_one()

            # Legacy rows: derive + backfill the missing window from the parent
            # exchange so the row carries its own court-evidence window, and
            # skip if that real window hasn't actually expired yet.
            if instance.window_end is None:
                w_before, w_after = CustodyExchangeService._window_minutes(exchange)
                instance.window_start = instance.scheduled_time - timedelta(minutes=w_before)
                instance.window_end = instance.scheduled_time + timedelta(minutes=w_after)
                if instance.window_end >= now:
                    await db.commit()  # persist backfill; close on a later tick
                    continue

            # Determine final outcome. Promotion to 'completed' is guarded —
            # if the evidence chain is incomplete, fall through to 'disputed'
            # so the row is surfaced as a gap rather than silently dropped.
            # QR check deprecated 2026-04 — both-parent check-in is
            # sufficient evidence on its own.
            if instance.from_parent_checked_in and instance.to_parent_checked_in:
                try:
                    CustodyExchangeService._guard_completion(instance, exchange)
                    instance.handoff_outcome = "completed"
                    instance.status = "completed"
                except ValueError as guard_err:
                    logger.warning(
                        "auto_close_expired_windows: instance %s rejected "
                        "by _guard_completion, marking disputed: %s",
                        instance.id, guard_err,
                    )
                    instance.handoff_outcome = "disputed"
                    instance.status = "disputed"
            elif instance.from_parent_checked_in or instance.to_parent_checked_in:
                instance.handoff_outcome = "one_party_present"
                instance.status = "missed"
            else:
                instance.handoff_outcome = "missed"
                instance.status = "missed"

            instance.auto_closed = True
            instance.auto_closed_at = now
            instance.updated_at = now
            closed_count += 1

            # Release the row lock before any notification I/O.
            await db.commit()

            from app.services.schedule_engine.tracker import refresh_after_exchange
            await refresh_after_exchange(db, exchange, instance)

            # Notify attorneys on missed exchanges
            if instance.handoff_outcome in ("missed", "one_party_present"):
                try:
                    from app.services.aria_attorney_notify import notify_attorneys_on_missed_exchange
                    # Determine which parent didn't show
                    no_show_id = None
                    if not instance.from_parent_checked_in and exchange.from_parent_id:
                        no_show_id = exchange.from_parent_id
                    elif not instance.to_parent_checked_in and exchange.to_parent_id:
                        no_show_id = exchange.to_parent_id
                    if no_show_id and exchange.family_file_id:
                        await notify_attorneys_on_missed_exchange(
                            db=db,
                            family_file_id=exchange.family_file_id,
                            exchange_instance_id=instance.id,
                            no_show_parent_id=no_show_id,
                            scheduled_time=instance.scheduled_time,
                        )
                except Exception:
                    pass  # Best-effort notification

        return closed_count

    @staticmethod
    async def get_custody_status(
        db: AsyncSession,
        family_file_id: str,
        user_id: str
    ) -> Optional[dict]:
        """
        Get current custody status for the dashboard.

        Determines where children are based on the NEXT upcoming exchange:
        - Child in dropoff_child_ids → child is WITH current user (they will drop off)
        - Child in pickup_child_ids → child is WITH other parent (user will pick up)

        Returns a dict ready to be converted to CustodyStatusResponse.
        """
        from app.models.child import Child
        from app.models.user import User

        # Get the family file
        family_file_result = await db.execute(
            select(FamilyFile).where(FamilyFile.id == family_file_id)
        )
        family_file = family_file_result.scalar_one_or_none()

        if not family_file:
            return None

        # Verify user access
        if user_id not in [family_file.parent_a_id, family_file.parent_b_id]:
            return None

        # Determine coparent
        coparent_id = (
            family_file.parent_b_id if user_id == family_file.parent_a_id
            else family_file.parent_a_id
        )

        # Get coparent name
        coparent_name = None
        if coparent_id:
            coparent_result = await db.execute(
                select(User).where(User.id == coparent_id)
            )
            coparent = coparent_result.scalar_one_or_none()
            if coparent:
                coparent_name = f"{coparent.first_name} {coparent.last_name or ''}".strip()

        # Get children (include pending_approval, exclude only archived)
        children_result = await db.execute(
            select(Child).where(
                and_(
                    Child.family_file_id == family_file_id,
                    Child.status != "archived"
                )
            )
        )
        children = children_result.scalars().all()

        now = datetime.utcnow()
        today = now.date()
        child_statuses = []

        # ============================================================
        # Query CUMULATIVE custody days per parent per child
        # This gives us total historical days from custody_day_records
        # ============================================================
        from sqlalchemy import func

        # Get all custody day records for this family file grouped by child and parent
        cumulative_days_result = await db.execute(
            select(
                CustodyDayRecord.child_id,
                CustodyDayRecord.custodial_parent_id,
                func.count(CustodyDayRecord.id).label('day_count')
            )
            .where(CustodyDayRecord.family_file_id == family_file_id)
            .group_by(CustodyDayRecord.child_id, CustodyDayRecord.custodial_parent_id)
        )
        cumulative_rows = cumulative_days_result.all()

        # Build a map: child_id -> {parent_id -> day_count}
        child_cumulative_days: Dict[str, Dict[str, int]] = {}
        for row in cumulative_rows:
            child_id = str(row.child_id)
            parent_id = str(row.custodial_parent_id) if row.custodial_parent_id else None
            day_count = row.day_count

            if child_id not in child_cumulative_days:
                child_cumulative_days[child_id] = {}
            if parent_id:
                child_cumulative_days[child_id][parent_id] = day_count

        # ============================================================
        # Query COMPLETED exchanges to find when custody last transferred
        # This gives us actual custody start times from real check-ins
        # ============================================================
        if family_file.legacy_case_id:
            completed_exchange_filter = or_(
                CustodyExchange.family_file_id == family_file_id,
                CustodyExchange.case_id == family_file.legacy_case_id
            )
        else:
            completed_exchange_filter = CustodyExchange.family_file_id == family_file_id

        completed_exchanges_result = await db.execute(
            select(CustodyExchangeInstance)
            .options(selectinload(CustodyExchangeInstance.exchange))
            .join(CustodyExchange, CustodyExchangeInstance.exchange_id == CustodyExchange.id)
            .where(
                and_(
                    completed_exchange_filter,
                    CustodyExchangeInstance.status == "completed"
                )
            )
            .order_by(CustodyExchangeInstance.completed_at.desc())
            .limit(20)
        )
        completed_exchanges = completed_exchanges_result.scalars().all()

        # Build a map of child_id -> last custody transfer info
        # This tracks when each child's custody actually changed hands
        child_custody_starts: Dict[str, datetime] = {}
        child_custody_parent: Dict[str, str] = {}  # child_id -> parent_id who received custody

        for completed_inst in completed_exchanges:
            exchange = completed_inst.exchange
            if not exchange:
                continue

            # Get child IDs from this exchange
            exchange_child_ids = exchange.child_ids or []
            pickup_ids = exchange.pickup_child_ids or []
            dropoff_ids = exchange.dropoff_child_ids or []
            all_child_ids = set(exchange_child_ids + pickup_ids + dropoff_ids)

            # The receiving parent (to_parent) got custody at completion time
            custody_start_time = completed_inst.completed_at or completed_inst.to_parent_check_in_time
            receiving_parent = exchange.to_parent_id

            for child_id in all_child_ids:
                # Only set if we haven't already found a more recent exchange for this child
                if child_id not in child_custody_starts and custody_start_time:
                    child_custody_starts[child_id] = custody_start_time
                    if receiving_parent:
                        child_custody_parent[child_id] = receiving_parent

        # First, get ALL upcoming exchanges for this family file (simpler query without child filter)
        # This avoids JSONB contains issues with JSON columns
        if family_file.legacy_case_id:
            exchange_filter = or_(
                CustodyExchange.family_file_id == family_file_id,
                CustodyExchange.case_id == family_file.legacy_case_id
            )
        else:
            exchange_filter = CustodyExchange.family_file_id == family_file_id

        all_upcoming_result = await db.execute(
            select(CustodyExchangeInstance)
            .options(selectinload(CustodyExchangeInstance.exchange))
            .join(CustodyExchange, CustodyExchangeInstance.exchange_id == CustodyExchange.id)
            .where(
                and_(
                    exchange_filter,
                    CustodyExchangeInstance.scheduled_time > now,
                    CustodyExchangeInstance.status == "scheduled"
                )
            )
            .order_by(CustodyExchangeInstance.scheduled_time.asc())
            .limit(20)
        )
        all_upcoming_instances = all_upcoming_result.scalars().all()

        for child in children:
            child_id_str = str(child.id)

            # ============================================================
            # PRIORITY 1: Check for manual custody override
            # ============================================================
            if child.current_custody_parent_id:
                # Manual override is set - use it directly
                override_parent_id = str(child.current_custody_parent_id)
                with_current_user = override_parent_id == str(user_id)
                current_parent_id = override_parent_id
                if with_current_user:
                    current_parent_name = "You"
                    next_action = "dropoff"  # Next action would be to drop off
                else:
                    current_parent_name = coparent_name
                    next_action = "pickup"  # Next action would be to pick up

                # Still find next exchange for time calculations
                next_exchange_instance = None
                for inst in all_upcoming_instances:
                    exchange = inst.exchange
                    exchange_child_ids = exchange.child_ids or []
                    pickup_ids = exchange.pickup_child_ids or []
                    dropoff_ids = exchange.dropoff_child_ids or []
                    if (child_id_str in exchange_child_ids or
                        child_id_str in pickup_ids or
                        child_id_str in dropoff_ids):
                        next_exchange_instance = inst
                        break
                if not next_exchange_instance and all_upcoming_instances:
                    next_exchange_instance = all_upcoming_instances[0]

                # Calculate time with current parent based on when custody started
                hours_remaining = None
                time_with_current_hours = None
                progress_percentage = 0.0
                default_custody_period = 168.0  # 7 days in hours

                # Use custody_override_at to calculate actual time elapsed since custody started
                if child.custody_override_at:
                    # Make sure we compare naive datetimes
                    override_time = child.custody_override_at
                    if override_time.tzinfo is not None:
                        override_time = override_time.replace(tzinfo=None)
                    time_with_current_hours = (now - override_time).total_seconds() / 3600
                    time_with_current_hours = max(0, time_with_current_hours)  # Ensure non-negative

                if next_exchange_instance:
                    hours_remaining = (next_exchange_instance.scheduled_time - now).total_seconds() / 3600

                # Calculate progress based on time elapsed vs total custody period
                if time_with_current_hours is not None and next_exchange_instance:
                    # Total period from custody start to next exchange
                    total_period = time_with_current_hours + max(0, hours_remaining or 0)
                    if total_period > 0:
                        progress_percentage = min(100.0, (time_with_current_hours / total_period) * 100)
                elif time_with_current_hours is not None:
                    # No next exchange - use default 7-day period
                    progress_percentage = min(100.0, (time_with_current_hours / default_custody_period) * 100)

                # Calculate days for display
                # Use date-based calculation: check-in day counts as Day 1
                days_with_current = None
                if child.custody_override_at:
                    override_date = child.custody_override_at.date()
                    # Both check-in day and today count as full days
                    days_with_current = (today - override_date).days + 1
                    days_with_current = max(1, days_with_current)  # At least 1 day

                # Get cumulative days for this child
                child_days = child_cumulative_days.get(child_id_str, {})
                my_total_days = child_days.get(str(user_id), 0)
                coparent_total_days = child_days.get(str(coparent_id), 0) if coparent_id else 0

                child_statuses.append({
                    "child_id": child.id,
                    "child_first_name": child.first_name,
                    "child_last_name": child.last_name,
                    "with_current_user": with_current_user,
                    "current_parent_id": current_parent_id,
                    "current_parent_name": current_parent_name,
                    "next_action": next_action,
                    "next_exchange_id": next_exchange_instance.id if next_exchange_instance else None,
                    "next_exchange_time": next_exchange_instance.scheduled_time if next_exchange_instance else None,
                    "next_exchange_location": (
                        next_exchange_instance.exchange.location
                        if next_exchange_instance else None
                    ),
                    "hours_remaining": round(hours_remaining, 1) if hours_remaining else None,
                    "time_with_current_parent_hours": round(time_with_current_hours, 1) if time_with_current_hours else None,
                    "days_with_current_parent": days_with_current,
                    "custody_started_at": child.custody_override_at.isoformat() if child.custody_override_at else None,
                    "progress_percentage": round(progress_percentage, 1),
                    "needs_initial_checkin": False,  # Has manual override - no check-in needed
                    "my_total_days": my_total_days,
                    "coparent_total_days": coparent_total_days,
                })
                continue  # Skip to next child - override handled

            # ============================================================
            # PRIORITY 2: Determine custody from upcoming exchanges
            # ============================================================
            # Find the next exchange that includes this child (filter in Python)
            next_exchange_instance = None
            child_explicitly_assigned = False
            for inst in all_upcoming_instances:
                exchange = inst.exchange
                exchange_child_ids = exchange.child_ids or []
                pickup_ids = exchange.pickup_child_ids or []
                dropoff_ids = exchange.dropoff_child_ids or []

                # Check if child is in any of the ID lists
                if (child_id_str in exchange_child_ids or
                    child_id_str in pickup_ids or
                    child_id_str in dropoff_ids):
                    next_exchange_instance = inst
                    child_explicitly_assigned = True
                    break

            # FALLBACK: If no exchange found for this specific child but exchanges exist,
            # use the first upcoming exchange and apply its exchange_type to all children
            if not next_exchange_instance and all_upcoming_instances:
                next_exchange_instance = all_upcoming_instances[0]
                child_explicitly_assigned = False

            # ============================================================
            # PRIORITY: Use completed exchange data to determine WHO HAS CUSTODY
            # This is more accurate than inferring from upcoming exchanges
            # ============================================================
            with_current_user = True  # Default: assume with current user if no exchange data
            current_parent_id = user_id
            current_parent_name = "You"
            next_action = None  # 'pickup' or 'dropoff'

            # Check if we know who has custody from completed exchanges
            if child_id_str in child_custody_parent:
                custody_holder_id = child_custody_parent[child_id_str]
                if str(custody_holder_id) == str(user_id):
                    # Current user has custody
                    with_current_user = True
                    current_parent_id = user_id
                    current_parent_name = "You"
                    next_action = "dropoff"  # They will drop off at next exchange
                else:
                    # Co-parent has custody
                    with_current_user = False
                    current_parent_id = coparent_id
                    current_parent_name = coparent_name
                    next_action = "pickup"  # User will pick up at next exchange

            # If no completed exchange data, fall back to inferring from upcoming exchange
            elif next_exchange_instance:
                exchange = next_exchange_instance.exchange
                exchange_creator = str(exchange.created_by)
                user_id_str = str(user_id)

                # Check if this child is in pickup or dropoff lists
                pickup_ids = exchange.pickup_child_ids or []
                dropoff_ids = exchange.dropoff_child_ids or []

                is_in_pickup = child_id_str in pickup_ids
                is_in_dropoff = child_id_str in dropoff_ids

                # Determine custody based on the exchange creator's perspective
                if child_explicitly_assigned:
                    # Child is explicitly assigned - use pickup/dropoff lists
                    if exchange_creator == user_id_str:
                        # User created this exchange
                        if is_in_dropoff:
                            # User is dropping off → child is WITH user now
                            with_current_user = True
                            current_parent_id = user_id
                            current_parent_name = "You"
                            next_action = "dropoff"
                        elif is_in_pickup:
                            # User is picking up → child is WITH other parent now
                            with_current_user = False
                            current_parent_id = coparent_id
                            current_parent_name = coparent_name
                            next_action = "pickup"
                    else:
                        # Coparent created this exchange - reverse logic
                        if is_in_dropoff:
                            # Coparent is dropping off → child is WITH coparent now
                            with_current_user = False
                            current_parent_id = coparent_id
                            current_parent_name = coparent_name
                            next_action = "pickup"  # From user's perspective, they're picking up
                        elif is_in_pickup:
                            # Coparent is picking up → child is WITH user now
                            with_current_user = True
                            current_parent_id = user_id
                            current_parent_name = "You"
                            next_action = "dropoff"  # From user's perspective, they're dropping off
                else:
                    # FALLBACK: Child not explicitly assigned - use exchange_type
                    exchange_type = exchange.exchange_type or "pickup"

                    if exchange_creator == user_id_str:
                        # User created this exchange - exchange_type is from their perspective
                        if exchange_type == "pickup":
                            # User is picking up → child is WITH other parent now
                            with_current_user = False
                            current_parent_id = coparent_id
                            current_parent_name = coparent_name
                            next_action = "pickup"
                        elif exchange_type == "dropoff":
                            # User is dropping off → child is WITH user now
                            with_current_user = True
                            current_parent_id = user_id
                            current_parent_name = "You"
                            next_action = "dropoff"
                        else:
                            # "both" - assume child is with other parent (more common scenario)
                            with_current_user = False
                            current_parent_id = coparent_id
                            current_parent_name = coparent_name
                            next_action = "pickup"
                    else:
                        # Coparent created this exchange - reverse the logic
                        if exchange_type == "pickup":
                            # Coparent is picking up → child is WITH user now
                            with_current_user = True
                            current_parent_id = user_id
                            current_parent_name = "You"
                            next_action = "dropoff"
                        elif exchange_type == "dropoff":
                            # Coparent is dropping off → child is WITH coparent now
                            with_current_user = False
                            current_parent_id = coparent_id
                            current_parent_name = coparent_name
                            next_action = "pickup"
                        else:
                            # "both" - assume child is with user
                            with_current_user = True
                            current_parent_id = user_id
                            current_parent_name = "You"
                            next_action = "dropoff"

            # Calculate time remaining until next exchange
            hours_remaining = None
            if next_exchange_instance:
                hours_remaining = (next_exchange_instance.scheduled_time - now).total_seconds() / 3600

            # ============================================================
            # Calculate ACTUAL days with current parent from last check-in
            # Rule: The day of pickup/dropoff counts as a full day
            # Example: Pickup Monday 10am, today is Tuesday = 2 days (Mon + Tue)
            # ============================================================
            time_with_current_hours = None
            days_with_current_parent = None
            custody_started_at = None
            progress_percentage = 0.0

            # Check if we have actual custody transfer data for this child
            if child_id_str in child_custody_starts:
                custody_started_at = child_custody_starts[child_id_str]
                custody_start_date = custody_started_at.date()

                # Calculate days: both start and end dates count as full days
                # If pickup was Monday and today is Tuesday, that's 2 days (Mon, Tue)
                days_with_current_parent = (today - custody_start_date).days + 1
                days_with_current_parent = max(1, days_with_current_parent)  # At least 1 day

                # Convert to hours for backward compatibility
                time_with_current_hours = (now - custody_started_at).total_seconds() / 3600
                time_with_current_hours = max(0, time_with_current_hours)

                # Calculate progress based on actual custody period
                # (time elapsed / total custody period from start to next exchange)
                if hours_remaining is not None and hours_remaining > 0:
                    total_custody_hours = time_with_current_hours + hours_remaining
                    if total_custody_hours > 0:
                        progress_percentage = min(100.0, (time_with_current_hours / total_custody_hours) * 100)
                else:
                    # No next exchange scheduled - use a reasonable default (7 days)
                    default_period = 168.0  # 7 days in hours
                    progress_percentage = min(100.0, (time_with_current_hours / default_period) * 100)
            else:
                # FALLBACK: No completed exchanges - use estimated calculation
                default_custody_period = 168.0  # 7 days in hours
                if hours_remaining is not None and hours_remaining < default_custody_period:
                    time_with_current_hours = default_custody_period - hours_remaining
                    # Estimate days (round up to nearest day)
                    days_with_current_parent = max(1, int(time_with_current_hours / 24) + 1)
                    progress_percentage = min(100.0, (time_with_current_hours / default_custody_period) * 100)
                else:
                    time_with_current_hours = 0
                    days_with_current_parent = 0
                    progress_percentage = 0.0

            # ============================================================
            # Determine if initial check-in is needed
            # True when: no manual override AND no completed exchanges
            # This means we have NO actual custody data for this child
            # ============================================================
            needs_initial_checkin = (
                child.current_custody_parent_id is None and
                child_id_str not in child_custody_starts
            )

            # Get cumulative days for this child
            child_days = child_cumulative_days.get(child_id_str, {})
            my_total_days = child_days.get(str(user_id), 0)
            coparent_total_days = child_days.get(str(coparent_id), 0) if coparent_id else 0

            child_statuses.append({
                "child_id": child.id,
                "child_first_name": child.first_name,
                "child_last_name": child.last_name,
                "with_current_user": with_current_user,
                "current_parent_id": current_parent_id,
                "current_parent_name": current_parent_name,
                "next_action": next_action,  # 'pickup' or 'dropoff' from user's perspective
                "next_exchange_id": next_exchange_instance.id if next_exchange_instance else None,
                "next_exchange_time": next_exchange_instance.scheduled_time if next_exchange_instance else None,
                "next_exchange_location": (
                    next_exchange_instance.exchange.location
                    if next_exchange_instance else None
                ),
                "hours_remaining": round(hours_remaining, 1) if hours_remaining else None,
                "time_with_current_parent_hours": round(time_with_current_hours, 1) if time_with_current_hours else None,
                "days_with_current_parent": days_with_current_parent,
                "custody_started_at": custody_started_at.isoformat() if custody_started_at else None,
                "progress_percentage": round(progress_percentage, 1),
                "needs_initial_checkin": needs_initial_checkin,
                "my_total_days": my_total_days,
                "coparent_total_days": coparent_total_days,
            })

        # Overall status
        all_with_user = all(c["with_current_user"] for c in child_statuses) if child_statuses else False
        any_with_user = any(c["with_current_user"] for c in child_statuses) if child_statuses else False

        # FALLBACK: If no children but exchanges exist, determine custody from exchange
        if not child_statuses and all_upcoming_instances:
            first_inst = all_upcoming_instances[0]
            exchange = first_inst.exchange
            exchange_creator = str(exchange.created_by)
            user_id_str = str(user_id)
            exchange_type = exchange.exchange_type or "pickup"

            if exchange_creator == user_id_str:
                # User created this exchange
                if exchange_type == "pickup":
                    # User is picking up → kids are with coparent
                    all_with_user = False
                    any_with_user = False
                elif exchange_type == "dropoff":
                    # User is dropping off → kids are with user
                    all_with_user = True
                    any_with_user = True
                else:
                    all_with_user = False
                    any_with_user = False
            else:
                # Coparent created this exchange - reverse logic
                if exchange_type == "pickup":
                    # Coparent is picking up → kids are with user
                    all_with_user = True
                    any_with_user = True
                elif exchange_type == "dropoff":
                    # Coparent is dropping off → kids are with coparent
                    all_with_user = False
                    any_with_user = False
                else:
                    all_with_user = True
                    any_with_user = True

        # Find soonest next exchange across all children
        next_times = [c["next_exchange_time"] for c in child_statuses if c["next_exchange_time"]]
        next_exchange_time = min(next_times) if next_times else None

        # FALLBACK: If no next_exchange_time from children but exchanges exist, use first exchange directly
        if not next_exchange_time and all_upcoming_instances:
            next_exchange_time = all_upcoming_instances[0].scheduled_time

        hours_until_next = None
        next_day = None
        next_formatted = None
        if next_exchange_time:
            hours_until_next = (next_exchange_time - now).total_seconds() / 3600
            next_day = next_exchange_time.strftime("%A")  # "Wednesday"
            next_formatted = next_exchange_time.strftime("%A %-I:%M %p")  # "Wednesday 6:00 PM"

        # Calculate overall progress
        overall_progress = 0.0
        elapsed_hours = 0.0
        custody_period_hours = 168.0  # Default 7 days

        if child_statuses:
            # Use average progress across children
            progresses = [c["progress_percentage"] for c in child_statuses]
            overall_progress = sum(progresses) / len(progresses) if progresses else 0.0

            # Use the first child's time values for overall
            first_child = child_statuses[0]
            if first_child["time_with_current_parent_hours"] is not None:
                elapsed_hours = first_child["time_with_current_parent_hours"]
            if first_child["hours_remaining"] is not None:
                # If we have elapsed hours, use actual period; otherwise use default
                if elapsed_hours > 0:
                    custody_period_hours = elapsed_hours + first_child["hours_remaining"]
                else:
                    custody_period_hours = 168.0  # Default 7 days
        elif hours_until_next is not None:
            # FALLBACK: No children but we have exchange time - calculate progress from that
            if hours_until_next < custody_period_hours:
                elapsed_hours = custody_period_hours - hours_until_next
                overall_progress = min(100.0, (elapsed_hours / custody_period_hours) * 100)

        return {
            "family_file_id": family_file_id,
            "case_id": family_file.legacy_case_id,
            "current_user_id": user_id,
            "coparent_id": coparent_id,
            "coparent_name": coparent_name,
            "all_with_current_user": all_with_user,
            "any_with_current_user": any_with_user,
            "children": child_statuses,
            "next_exchange_time": next_exchange_time,
            "next_exchange_day": next_day,
            "next_exchange_formatted": next_formatted,
            "hours_until_next_exchange": round(hours_until_next, 1) if hours_until_next else None,
            "custody_period_hours": round(custody_period_hours, 1),
            "elapsed_hours": round(elapsed_hours, 1),
            "progress_percentage": round(overall_progress, 1),
            "last_manual_override": None,
            "manual_override_by": None,
            "pending_override_request": False
        }

    @staticmethod
    async def override_custody(
        db: AsyncSession,
        family_file_id: str,
        user_id: str,
        child_ids: list[str],
        notes: Optional[str] = None
    ) -> bool:
        """
        Manually override custody status for children.

        When a parent clicks "With Me", this immediately sets the custody
        status to show the children are with them.

        Args:
            db: Database session
            family_file_id: The family file containing the children
            user_id: The user claiming custody
            child_ids: List of child IDs being claimed
            notes: Optional notes about the override

        Returns:
            True if successful

        Raises:
            ValueError: If children not found or invalid
            PermissionError: If user doesn't have access
        """
        from app.models.child import Child
        from app.models.family_file import FamilyFile

        # Verify family file access
        family_file_result = await db.execute(
            select(FamilyFile).where(FamilyFile.id == family_file_id)
        )
        family_file = family_file_result.scalar_one_or_none()

        if not family_file:
            raise ValueError("Family file not found")

        if user_id not in [family_file.parent_a_id, family_file.parent_b_id]:
            raise PermissionError("You don't have access to this family file")

        # Get and update children
        now = datetime.utcnow()
        updated_count = 0

        for child_id in child_ids:
            child_result = await db.execute(
                select(Child).where(
                    and_(
                        Child.id == child_id,
                        Child.family_file_id == family_file_id
                    )
                )
            )
            child = child_result.scalar_one_or_none()

            if not child:
                raise ValueError(f"Child {child_id} not found in this family file")

            # Update custody override fields on Child model
            child.current_custody_parent_id = user_id
            child.custody_override_at = now
            child.custody_override_by = user_id
            updated_count += 1

            # Also create a CustodyDayRecord for tracking stats
            await CustodyTimeService.set_manual_override(
                db=db,
                family_file_id=family_file_id,
                child_id=child_id,
                parent_id=user_id,
                override_by=user_id,
                record_date=now.date(),
                reason=notes
            )

        await db.commit()

        # Broadcast custody override event to the OTHER parent
        try:
            from app.services.realtime import realtime_service, RealtimeEventType

            other_parent_id = (
                family_file.parent_b_id if user_id == family_file.parent_a_id
                else family_file.parent_a_id
            )

            if other_parent_id:
                # Get the claiming parent's display name
                from app.models.user import User
                user_result = await db.execute(
                    select(User).where(User.id == user_id)
                )
                claiming_user = user_result.scalar_one_or_none()
                claiming_name = (
                    f"{claiming_user.first_name} {claiming_user.last_name}"
                    if claiming_user and claiming_user.first_name
                    else "Co-parent"
                )

                # Get child names for the notification message
                child_names = []
                for child_id in child_ids:
                    child_result = await db.execute(
                        select(Child).where(Child.id == child_id)
                    )
                    child = child_result.scalar_one_or_none()
                    if child:
                        child_names.append(child.first_name or "Child")

                child_names_str = ", ".join(child_names) if child_names else "the children"

                await realtime_service.send_to_user(
                    user_id=other_parent_id,
                    event_type=RealtimeEventType.CUSTODY_OVERRIDE,
                    data={
                        "family_file_id": family_file_id,
                        "claiming_parent_id": user_id,
                        "claiming_parent_name": claiming_name,
                        "child_ids": child_ids,
                        "child_names": child_names,
                        "notes": notes,
                        "message": f"{claiming_name} says {child_names_str} is with them currently",
                    }
                )
        except Exception as e:
            # Don't fail the override if notification fails
            logger.warning(f"Failed to broadcast custody override notification: {e}")

        return True
