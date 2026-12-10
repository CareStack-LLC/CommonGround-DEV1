"""
Agreement Activation Service

Handles automatic extraction and creation when a SharedCare Agreement is activated:
1. Parse structured_data from agreement sections
2. Create recurring CustodyExchange records from parenting time
3. Store expense split ratio on FamilyFile
4. Set default exchange location
5. Create ScheduleEvents for calendar visibility (exchanges, holidays, activities)
6. Store communication preferences on FamilyFile

This service is called when both parents approve and the agreement status
changes to "active".
"""

import uuid
import logging
import re
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional, List, Dict, Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from dateutil.rrule import rrule, WEEKLY, MONTHLY, YEARLY
from dateutil.relativedelta import relativedelta

from app.models.agreement import Agreement, AgreementSection
from app.models.family_file import FamilyFile
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.schedule import ScheduleEvent
from app.models.child import Child
from app.models.clearfund import Obligation, ObligationFunding
from app.schemas.parenting_schedule import (
    ParentingTimeData,
    LogisticsData,
    ExpenseData,
    ChildSupportData,
    HolidayScheduleData,
    RecurringActivityData,
    CommunicationPreferencesData,
    ActivationResult,
    SCHEDULE_PATTERN_MAPPING,
    parse_split_ratio,
    get_day_number,
    get_recurrence_days_for_pattern,
    parse_transition_time,
)

from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)



_PARENTING_KEYS = ("schedule_pattern", "schedule_type", "primary_residence", "primary_parent", "transition_day")


def _has_any(data, keys) -> bool:
    """True when structured_data is a dict holding at least one of ``keys``."""
    return isinstance(data, dict) and any(data.get(k) not in (None, "") for k in keys)

def _local_to_utc(local: datetime, tz: str) -> datetime:
    from datetime import timezone as _tz
    from zoneinfo import ZoneInfo

    return local.replace(tzinfo=ZoneInfo(tz)).astimezone(_tz.utc).replace(tzinfo=None)


class _SkipStep(Exception):
    """Internal: skip an activation step without recording an error."""


class AgreementActivationService:
    """
    Service for handling agreement activation side effects.

    When an agreement is activated, this service:
    1. Extracts structured data from agreement sections
    2. Creates recurring custody exchanges based on parenting schedule
    3. Sets expense split ratio on the family file
    4. Sets default exchange location on the family file
    """

    def __init__(self, db: AsyncSession):
        self.db = db

    async def activate_agreement(
        self,
        agreement: Agreement,
        activated_by: str
    ) -> ActivationResult:
        """
        Process agreement activation and create derived records.

        Args:
            agreement: The agreement being activated
            activated_by: User ID who triggered activation

        Returns:
            ActivationResult with created resources summary
        """
        result = ActivationResult()

        if agreement.agreement_version == "good_faith" or getattr(agreement, "is_default", False):
            # Good faith agreements don't trigger events
            return result

        # Get the family file
        family_file = await self._get_family_file(agreement)
        if not family_file:
            result.errors.append("No family file associated with agreement")
            return result

        # Get children for the family
        children = await self._get_children(family_file.id)
        child_ids = [str(c.id) for c in children]

        if not child_ids:
            result.errors.append("No children found in family file")
            # Continue anyway - some agreements may not have children yet

        # Extract structured data from sections
        parenting_data = await self._extract_parenting_time(agreement)
        logistics_data = await self._extract_logistics(agreement)
        expense_data = await self._extract_expenses(agreement)
        child_support_data = await self._extract_child_support(agreement)

        # Log what we extracted
        logger.info(
            f"Agreement {agreement.id} activation - Extracted: "
            f"parenting_time={parenting_data is not None}, "
            f"logistics={logistics_data is not None}, "
            f"expenses={expense_data is not None}, "
            f"child_support={child_support_data is not None}"
        )

        # Warn loudly when sections are missing the structured_data the
        # automation depends on. Without it the relevant records are silently
        # skipped, so surface that to the caller instead of failing quietly.
        if not parenting_data:
            result.warnings.append(
                "No parenting-time schedule was found in the agreement, so no custody "
                "exchanges or calendar events were created. Complete the parenting-time "
                "section (with structured data) and re-activate."
            )
        elif not child_ids:
            result.warnings.append(
                "A parenting schedule exists but the family file has no active children, "
                "so no custody exchanges or events were created."
            )
        if not expense_data:
            result.warnings.append(
                "No expense/financial details were found, so the expense split ratio was "
                "not set for ClearFund."
            )
        if not child_support_data or not getattr(child_support_data, "has_support", False):
            result.warnings.append(
                "No child-support amount was found, so no recurring ClearFund payments "
                "were scheduled."
            )
        if result.warnings:
            logger.warning(
                f"Agreement {agreement.id} activation produced "
                f"{len(result.warnings)} warning(s): {result.warnings}"
            )

        # Schedule engine v2 (per-family flag): one canonical ScheduleRules,
        # timezone-correct dated exchanges with alternating direction, and
        # custody intervals. Replaces the legacy exchange/event/holiday steps.
        from app.services import feature_flags

        use_schedule_v2 = await feature_flags.is_enabled(self.db, family_file.id, "schedule_v2")

        # Plan: building the schedule from the agreement is automatic
        # scheduling (Plus). On Web Starter the agreement still activates;
        # parents add custody days to the shared calendar by hand.
        from app.services.feature_gate import feature_gate

        auto_schedule = await feature_gate.family_has_feature(self.db, family_file.id, "auto_scheduling")
        if not auto_schedule and parenting_data:
            result.warnings.append(
                "Building the schedule from your agreement is part of Plus. Your agreement is "
                "active; add custody days to the shared calendar, or upgrade to have them made for you."
            )
            parenting_data = None
            use_schedule_v2 = False
        from app.services.schedule_engine import sync as _schedule_sync

        has_stored_rules = _schedule_sync.load_rules(agreement) is not None
        if use_schedule_v2 and (parenting_data or has_stored_rules) and child_ids:
            try:
                created = await self._activate_schedule_v2(
                    family_file=family_file,
                    agreement=agreement,
                    parenting_data=parenting_data,
                    logistics_data=logistics_data,
                    child_ids=child_ids,
                    created_by=activated_by,
                    result=result,
                )
                result.exchanges_created = created
            except Exception as e:
                logger.error(f"Schedule v2 failed for agreement {agreement.id}: {e}")
                capture_error(e)
                result.errors.append(f"Failed to generate schedule: {str(e)}")

        # Create custody exchanges from parenting schedule (legacy)
        if parenting_data and child_ids and not use_schedule_v2:
            try:
                exchanges = await self._create_custody_exchanges(
                    family_file=family_file,
                    agreement=agreement,
                    parenting_data=parenting_data,
                    logistics_data=logistics_data,
                    child_ids=child_ids,
                    created_by=activated_by
                )
                result.exchanges_created = len(exchanges)
                logger.info(f"Created {len(exchanges)} custody exchanges for agreement {agreement.id}")
            except Exception as e:
                logger.error(f"Failed to create exchanges for agreement {agreement.id}: {e}")
                capture_error(e)
                result.errors.append(f"Failed to create exchanges: {str(e)}")

        # Set expense split ratio on family file
        if expense_data:
            try:
                await self._set_expense_split(
                    family_file=family_file,
                    agreement=agreement,
                    expense_data=expense_data
                )
                result.split_ratio_set = True
                logger.info(f"Set expense split ratio {expense_data.split_ratio} for family file {family_file.id}")
            except Exception as e:
                logger.error(f"Failed to set split ratio for agreement {agreement.id}: {e}")
                capture_error(e)
                result.errors.append(f"Failed to set split ratio: {str(e)}")

        # Set default exchange location on family file
        if logistics_data:
            try:
                await self._set_exchange_location(
                    family_file=family_file,
                    logistics_data=logistics_data
                )
                result.exchange_location_set = True
                logger.info(f"Set exchange location for family file {family_file.id}")
            except Exception as e:
                logger.error(f"Failed to set exchange location for agreement {agreement.id}: {e}")
                capture_error(e)
                result.errors.append(f"Failed to set exchange location: {str(e)}")

        # Create recurring child support obligations
        if child_support_data and child_support_data.has_support:
            try:
                template, instances_count = await self._create_recurring_child_support(
                    family_file=family_file,
                    agreement=agreement,
                    child_support_data=child_support_data,
                    child_ids=child_ids,
                    created_by=activated_by
                )
                if template:
                    result.recurring_obligations_created += 1
                    result.obligation_instances_created += instances_count
                    logger.info(
                        f"Created child support template with {instances_count} instances "
                        f"for agreement {agreement.id}"
                    )
            except Exception as e:
                logger.error(f"Failed to create child support obligations for agreement {agreement.id}: {e}")
                capture_error(e)
                result.errors.append(f"Failed to create child support obligations: {str(e)}")

        # Create recurring expense templates (volleyball, medicine, etc.)
        if expense_data:
            try:
                templates_created, instances_created = await self._create_recurring_expense_templates(
                    family_file=family_file,
                    agreement=agreement,
                    expense_data=expense_data,
                    child_ids=child_ids,
                    created_by=activated_by
                )
                if templates_created > 0:
                    result.recurring_obligations_created += templates_created
                    result.obligation_instances_created += instances_created
                    logger.info(
                        f"Created {templates_created} recurring expense templates with {instances_created} instances "
                        f"for agreement {agreement.id}"
                    )
            except Exception as e:
                logger.error(f"Failed to create recurring expense templates for agreement {agreement.id}: {e}")
                capture_error(e)
                result.errors.append(f"Failed to create recurring expense templates: {str(e)}")

        # Step 5: Create ScheduleEvents for calendar visibility of exchanges
        # (legacy only — v2 exchanges are instances the calendar already shows)
        if parenting_data and child_ids and not use_schedule_v2:
            try:
                events_count = await self._create_exchange_schedule_events(
                    family_file=family_file,
                    agreement=agreement,
                    parenting_data=parenting_data,
                    logistics_data=logistics_data,
                    child_ids=child_ids,
                    created_by=activated_by
                )
                result.schedule_events_created = events_count
                logger.info(f"Created {events_count} exchange schedule events for agreement {agreement.id}")
            except Exception as e:
                logger.error(f"Failed to create exchange schedule events for agreement {agreement.id}: {e}")
                capture_error(e)
                result.errors.append(f"Failed to create exchange schedule events: {str(e)}")

        # Step 6: Create holiday ScheduleEvents (legacy: guessed fixed dates;
        # v2 computes holidays inside the schedule rules instead)
        try:
            if use_schedule_v2:
                raise _SkipStep()
            holiday_count = await self._create_holiday_events(
                agreement=agreement,
                family_file=family_file,
                child_ids=child_ids,
                created_by=activated_by
            )
            result.holiday_events_created = holiday_count
            if holiday_count > 0:
                logger.info(f"Created {holiday_count} holiday events for agreement {agreement.id}")
        except _SkipStep:
            pass
        except Exception as e:
            logger.error(f"Failed to create holiday events for agreement {agreement.id}: {e}")
            capture_error(e)
            result.errors.append(f"Failed to create holiday events: {str(e)}")

        # Step 7: Create recurring activity ScheduleEvents + optional Obligations
        try:
            activity_count = await self._create_activity_events(
                agreement=agreement,
                family_file=family_file,
                expense_data=expense_data,
                child_ids=child_ids,
                created_by=activated_by
            )
            result.activity_events_created = activity_count
            if activity_count > 0:
                logger.info(f"Created {activity_count} activity events for agreement {agreement.id}")
        except Exception as e:
            logger.error(f"Failed to create activity events for agreement {agreement.id}: {e}")
            capture_error(e)
            result.errors.append(f"Failed to create activity events: {str(e)}")

        # Step 8: Store communication preferences on FamilyFile
        try:
            prefs_set = await self._store_communication_preferences(
                agreement=agreement,
                family_file=family_file
            )
            result.communication_prefs_set = prefs_set
            if prefs_set:
                logger.info(f"Stored communication preferences for agreement {agreement.id}")
        except Exception as e:
            logger.error(f"Failed to store communication preferences for agreement {agreement.id}: {e}")
            capture_error(e)
            result.errors.append(f"Failed to store communication preferences: {str(e)}")

        await self.db.commit()
        return result

    async def _activate_schedule_v2(
        self,
        family_file: FamilyFile,
        agreement: Agreement,
        parenting_data: ParentingTimeData,
        logistics_data: Optional[LogisticsData],
        child_ids: List[str],
        created_by: str,
        result: ActivationResult,
    ) -> int:
        """Generate the schedule from ScheduleRules and write 12 weeks of it."""
        from datetime import date as _date, timedelta as _td

        from app.services.schedule_engine import sync as schedule_sync

        tz = await schedule_sync.resolve_family_timezone(self.db, family_file)
        if not family_file.timezone:
            family_file.timezone = tz
        today = schedule_sync.local_today(tz)
        stored = schedule_sync.load_rules(agreement)  # e.g. adopted from a court order
        if stored is not None:
            mapping = schedule_sync.MappingResult(stored, [])
        else:
            mapping = schedule_sync.rules_from_parenting(parenting_data, tz, today)
            if mapping.rules is not None and not mapping.rules.holidays:
                hol_rules, hol_warnings = schedule_sync.builder_holiday_rules(
                    await self._extract_holiday_schedule(agreement)
                )
                if hol_rules:
                    mapping.rules = mapping.rules.model_copy(update={"holidays": hol_rules})
                mapping.warnings.extend(hol_warnings)
        result.warnings.extend(mapping.warnings)
        if mapping.rules is None:
            return 0

        schedule_sync.store_rules(agreement, mapping.rules)
        await schedule_sync.cancel_other_agreements(
            self.db, family_file.id, keep_agreement_id=agreement.id, after=datetime.utcnow()
        )
        await schedule_sync.cancel_family_level_schedule(self.db, family_file, after=datetime.utcnow())
        location = None
        if logistics_data:
            location = logistics_data.exchange_location_address or logistics_data.exchange_location
        if not location:  # adopted court orders keep it with the confirmed terms
            terms = (agreement.rules or {}).get("court_order_terms") or {}
            location = terms.get("exchange_location") or None
        summary = await schedule_sync.materialize(
            self.db, family_file, agreement, mapping.rules, child_ids, created_by,
            start=today, end=today + _td(days=schedule_sync.HORIZON_DAYS), location=location,
        )
        if not family_file.parent_b_id:
            result.warnings.append(
                "The schedule was saved, but handoffs will be created once the other parent joins."
            )
        return summary.exchanges_created

    async def preview_activation(
        self,
        agreement: Agreement
    ) -> Dict[str, Any]:
        """
        Preview what will be created when agreement is activated.

        Args:
            agreement: The agreement to preview

        Returns:
            Dictionary with preview information
        """
        parenting_data = await self._extract_parenting_time(agreement)
        logistics_data = await self._extract_logistics(agreement)
        expense_data = await self._extract_expenses(agreement)
        child_support_data = await self._extract_child_support(agreement)

        family_file = await self._get_family_file(agreement)
        children = await self._get_children(family_file.id) if family_file else []

        # Extract holiday and activity data
        holidays = await self._extract_holiday_schedule(agreement)
        activities = await self._extract_recurring_activities(agreement)
        comm_prefs = await self._extract_communication_preferences(agreement)

        preview = {
            "parenting_schedule": parenting_data.model_dump() if parenting_data else None,
            "logistics": logistics_data.model_dump() if logistics_data else None,
            "expense_split": expense_data.model_dump() if expense_data else None,
            "child_support": child_support_data.model_dump() if child_support_data else None,
            "will_create_exchanges": parenting_data is not None and len(children) > 0,
            "will_lock_split_ratio": expense_data is not None,
            "will_create_recurring_support": (
                child_support_data is not None and child_support_data.has_support
            ),
            "children_count": len(children),
            "exchange_pattern_info": None,
            # New preview fields
            "holiday_schedule": [h.model_dump() for h in holidays],
            "holiday_events_count": len(holidays),
            "recurring_activities": [a.model_dump() for a in activities],
            "activity_events_count": len(activities),
            "will_store_communication_prefs": comm_prefs is not None,
            "communication_preferences": comm_prefs.model_dump() if comm_prefs else None,
        }

        # Add exchange pattern details
        if parenting_data:
            pattern = parenting_data.schedule_pattern
            pattern_info = SCHEDULE_PATTERN_MAPPING.get(pattern, {})
            preview["exchange_pattern_info"] = {
                "pattern": pattern,
                "description": pattern_info.get("description", "Custom schedule"),
                "exchanges_per_period": pattern_info.get("exchanges_per_period"),
                "typical_days": pattern_info.get("typical_exchange_days", []),
            }

        return preview

    async def deactivate_agreement(
        self,
        agreement: Agreement,
        superseded_by: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Handle agreement deactivation.

        Does NOT delete exchanges - marks them as superseded to preserve audit trail.
        New agreement activation will create new exchanges.

        Args:
            agreement: The agreement being deactivated
            superseded_by: ID of new agreement (if any)

        Returns:
            Summary of changes
        """
        result = {
            "exchanges_marked": 0,
            "split_cleared": False
        }

        # Mark existing exchanges as superseded (don't delete for audit)
        exchanges_query = await self.db.execute(
            select(CustodyExchange).where(
                CustodyExchange.agreement_id == agreement.id,
                CustodyExchange.status == "active"
            )
        )
        exchanges = exchanges_query.scalars().all()

        for exchange in exchanges:
            exchange.status = "superseded"
            result["exchanges_marked"] += 1

        # Clear split ratio lock if this agreement set it
        if agreement.family_file_id:
            family_file = await self._get_family_file(agreement)
            if family_file and family_file.agreement_split_source_id == agreement.id:
                family_file.agreement_split_locked = False
                result["split_cleared"] = True

        await self.db.commit()
        logger.info(
            f"Deactivated agreement {agreement.id}: "
            f"marked {result['exchanges_marked']} exchanges, "
            f"cleared split: {result['split_cleared']}"
        )
        return result

    # =========================================================================
    # Private Methods - Data Extraction
    # =========================================================================

    async def _get_family_file(self, agreement: Agreement) -> Optional[FamilyFile]:
        """Get the family file for an agreement."""
        if agreement.family_file_id:
            result = await self.db.execute(
                select(FamilyFile).where(FamilyFile.id == agreement.family_file_id)
            )
            return result.scalar_one_or_none()
        return None

    async def _get_children(self, family_file_id: str) -> List[Child]:
        """Get active children for a family file."""
        result = await self.db.execute(
            select(Child).where(
                Child.family_file_id == family_file_id,
                Child.status == "active"
            )
        )
        return list(result.scalars().all())

    async def _extract_parenting_time(self, agreement: Agreement) -> Optional[ParentingTimeData]:
        """
        Extract parenting_time structured data from agreement sections.

        Looks for sections with type 'schedule' and title containing 'parenting time'.
        """
        result = await self.db.execute(
            select(AgreementSection).where(
                AgreementSection.agreement_id == agreement.id
            )
        )
        sections = result.scalars().all()

        # Try to find parenting_time section (v2) or schedule section (v1)
        for section in sections:
            section_title_lower = (section.section_title or "").lower()
            section_type = section.section_type or ""

            # Check for v2 parenting_time section
            if "parenting" in section_title_lower or section_type == "parenting_time":
                # Only a real structured schedule counts. The comprehensive
                # builder stores free text nested under wizard keys; reading
                # that as "no fields" fabricated a default week-on/week-off
                # Sunday 6 PM schedule the parents never chose.
                if _has_any(section.structured_data, _PARENTING_KEYS):
                    data = section.structured_data
                    try:
                        return ParentingTimeData(
                            primary_residence=data.get("primary_residence", "equal"),
                            schedule_pattern=data.get("schedule_pattern", "week_on_week_off"),
                            custom_pattern_description=data.get("custom_pattern_description"),
                            transition_day=data.get("transition_day", "Sunday"),
                            transition_time=data.get("transition_time", "6:00 PM"),
                            schedule_notes=data.get("schedule_notes")
                        )
                    except Exception as e:
                        logger.warning(f"Failed to parse parenting_time data: {e}")

            # Check for v1 schedule section
            elif section_type == "schedule" and "time schedule" in section_title_lower:
                if _has_any(section.structured_data, _PARENTING_KEYS):
                    data = section.structured_data
                    try:
                        return ParentingTimeData(
                            primary_residence=data.get("primary_parent", "equal"),
                            schedule_pattern=data.get("schedule_type", "week_on_week_off"),
                            transition_day=data.get("transition_day", "Sunday"),
                            transition_time=data.get("transition_time", "6:00 PM"),
                            schedule_notes=data.get("notes")
                        )
                    except Exception as e:
                        logger.warning(f"Failed to parse v1 schedule data: {e}")

        return None

    async def _extract_logistics(self, agreement: Agreement) -> Optional[LogisticsData]:
        """Extract logistics_transitions structured data from agreement sections."""
        result = await self.db.execute(
            select(AgreementSection).where(
                AgreementSection.agreement_id == agreement.id
            )
        )
        sections = result.scalars().all()

        for section in sections:
            section_title_lower = (section.section_title or "").lower()
            section_type = section.section_type or ""

            # Check for logistics section
            if "logistics" in section_title_lower or section_type == "logistics":
                if section.structured_data:
                    data = section.structured_data
                    try:
                        return LogisticsData(
                            exchange_location=data.get("exchange_location", "school"),
                            exchange_location_address=data.get("exchange_location_address"),
                            transportation_responsibility=data.get(
                                "transportation_responsibility", "shared"
                            ),
                            transition_communication=data.get(
                                "transition_communication", "commonground"
                            ),
                            backup_plan=data.get("backup_plan")
                        )
                    except Exception as e:
                        logger.warning(f"Failed to parse logistics data: {e}")

            # Check for v1 transportation section
            elif section_type == "logistics" or "transportation" in section_title_lower:
                if section.structured_data:
                    data = section.structured_data
                    try:
                        return LogisticsData(
                            exchange_location=data.get("exchange_location", "school"),
                            exchange_location_address=data.get("location_address"),
                            transportation_responsibility=data.get(
                                "responsibility", "shared"
                            ),
                            transition_communication="commonground"
                        )
                    except Exception as e:
                        logger.warning(f"Failed to parse v1 transportation data: {e}")

        return None

    async def _extract_expenses(self, agreement: Agreement) -> Optional[ExpenseData]:
        """Extract expenses_financial structured data from agreement sections."""
        result = await self.db.execute(
            select(AgreementSection).where(
                AgreementSection.agreement_id == agreement.id
            )
        )
        sections = result.scalars().all()

        for section in sections:
            section_title_lower = (section.section_title or "").lower()
            section_type = section.section_type or ""

            # Check for expenses section
            if "expense" in section_title_lower or section_type == "financial":
                # Needs an actual split ratio: a Child Support section (also
                # "financial") or free-text answers must not lock a default
                # 50/50 split.
                if _has_any(section.structured_data, ("split_ratio",)):
                    data = section.structured_data
                    try:
                        return ExpenseData(
                            expense_categories=data.get(
                                "expense_categories", ["medical", "education"]
                            ),
                            split_ratio=data.get("split_ratio", "50/50"),
                            custom_split_details=data.get("custom_split_details"),
                            reimbursement_window=data.get("reimbursement_window", "30_days"),
                            documentation_required=data.get("documentation_required", True),
                            payment_method=data.get("payment_method", "commonground_clearfund")
                        )
                    except Exception as e:
                        logger.warning(f"Failed to parse expenses data: {e}")

        return None

    # =========================================================================
    # Private Methods - Creation
    # =========================================================================

    async def _next_local_utc(
        self, family_file: FamilyFile, py_weekday: int, hour: int, minute: int
    ) -> datetime:
        """Next `py_weekday` (0=Mon) at hour:minute in the FAMILY's local time,
        as naive UTC (strictly after today). Agreement times like "6:00 PM" are
        local wall-clock times; storing them as UTC put handoffs at 10 AM PT."""
        from datetime import timezone as _tz
        from zoneinfo import ZoneInfo

        from app.services.schedule_engine import sync as schedule_sync

        tz = ZoneInfo(await schedule_sync.resolve_family_timezone(self.db, family_file))
        today = datetime.now(_tz.utc).astimezone(tz).date()
        days_until = (py_weekday - today.weekday()) % 7 or 7
        local = datetime.combine(today + timedelta(days=days_until), datetime.min.time()).replace(
            hour=hour, minute=minute
        )
        return local.replace(tzinfo=tz).astimezone(_tz.utc).replace(tzinfo=None)

    async def _create_custody_exchanges(
        self,
        family_file: FamilyFile,
        agreement: Agreement,
        parenting_data: ParentingTimeData,
        logistics_data: Optional[LogisticsData],
        child_ids: List[str],
        created_by: str
    ) -> List[CustodyExchange]:
        """
        Create recurring custody exchanges based on schedule pattern.

        Args:
            family_file: The family file
            agreement: The agreement being activated
            parenting_data: Extracted parenting time data
            logistics_data: Extracted logistics data (optional)
            child_ids: List of child IDs to include
            created_by: User ID creating the exchanges

        Returns:
            List of created CustodyExchange records
        """
        exchanges = []
        pattern = parenting_data.schedule_pattern
        pattern_info = SCHEDULE_PATTERN_MAPPING.get(pattern, {})

        # Calculate first exchange date (next occurrence of transition_day)
        transition_day_num = get_day_number(parenting_data.transition_day)

        # Parse transition time (family-local wall clock)
        hour, minute = parse_transition_time(parenting_data.transition_time)
        scheduled_time = await self._next_local_utc(family_file, transition_day_num, hour, minute)

        # Get location from logistics
        location = None
        if logistics_data:
            if logistics_data.exchange_location_address:
                location = logistics_data.exchange_location_address
            else:
                location = logistics_data.exchange_location

        # Get recurrence pattern
        recurrence_pattern = pattern_info.get("recurrence_pattern", "weekly")
        recurrence_days = get_recurrence_days_for_pattern(pattern, parenting_data.transition_day)

        # Create exchanges based on pattern
        if pattern == "week_on_week_off":
            # One biweekly exchange
            exchange = await self._create_single_exchange(
                family_file=family_file,
                agreement=agreement,
                exchange_type="both",
                scheduled_time=scheduled_time,
                is_recurring=True,
                recurrence_pattern="biweekly",
                recurrence_days=recurrence_days,
                location=location,
                child_ids=child_ids,
                created_by=created_by,
                title="Weekly Custody Exchange"
            )
            exchanges.append(exchange)

        elif pattern == "2-2-3":
            # Multiple exchanges per week (Mon, Wed, Fri)
            exchange_days = ["Monday", "Wednesday", "Friday"]
            for i, day_name in enumerate(exchange_days):
                day_num = get_day_number(day_name)
                day_time = await self._next_local_utc(family_file, day_num, hour, minute)

                exchange = await self._create_single_exchange(
                    family_file=family_file,
                    agreement=agreement,
                    exchange_type="both",
                    scheduled_time=day_time,
                    is_recurring=True,
                    recurrence_pattern="weekly",
                    recurrence_days=[(day_num + 1) % 7],  # Convert to recurrence_days format
                    location=location,
                    child_ids=child_ids,
                    created_by=created_by,
                    title=f"{day_name} Exchange"
                )
                exchanges.append(exchange)

        elif pattern == "every_other_weekend":
            # Friday pickup, Sunday dropoff (biweekly)
            friday_num = 4  # Friday
            sunday_num = 6  # Sunday

            # Friday pickup
            friday_time = await self._next_local_utc(family_file, friday_num, hour, minute)

            exchange = await self._create_single_exchange(
                family_file=family_file,
                agreement=agreement,
                exchange_type="pickup",
                scheduled_time=friday_time,
                is_recurring=True,
                recurrence_pattern="biweekly",
                recurrence_days=[5],  # Friday (0=Sun..6=Sat); 6 was Saturday
                location=location,
                child_ids=child_ids,
                created_by=created_by,
                title="Weekend Pickup (Friday)"
            )
            exchanges.append(exchange)

            # Sunday dropoff
            sunday_time = await self._next_local_utc(family_file, sunday_num, hour, minute)
            if sunday_time < friday_time:
                sunday_time += timedelta(days=7)

            exchange = await self._create_single_exchange(
                family_file=family_file,
                agreement=agreement,
                exchange_type="dropoff",
                scheduled_time=sunday_time,
                is_recurring=True,
                recurrence_pattern="biweekly",
                recurrence_days=[0],  # Sunday in recurrence_days format
                location=location,
                child_ids=child_ids,
                created_by=created_by,
                title="Weekend Dropoff (Sunday)"
            )
            exchanges.append(exchange)

        else:
            # Default: single weekly exchange on transition day
            exchange = await self._create_single_exchange(
                family_file=family_file,
                agreement=agreement,
                exchange_type="both",
                scheduled_time=scheduled_time,
                is_recurring=True,
                recurrence_pattern=recurrence_pattern if recurrence_pattern != "custom" else "weekly",
                recurrence_days=recurrence_days if recurrence_days else [transition_day_num],
                location=location,
                child_ids=child_ids,
                created_by=created_by,
                title=f"{parenting_data.transition_day} Custody Exchange"
            )
            exchanges.append(exchange)

        return exchanges

    async def _create_single_exchange(
        self,
        family_file: FamilyFile,
        agreement: Agreement,
        exchange_type: str,
        scheduled_time: datetime,
        is_recurring: bool,
        recurrence_pattern: str,
        recurrence_days: List[int],
        location: Optional[str],
        child_ids: List[str],
        created_by: str,
        title: str
    ) -> CustodyExchange:
        """Create a single custody exchange record with instances."""
        exchange = CustodyExchange(
            id=str(uuid.uuid4()),
            case_id=None,
            family_file_id=family_file.id,
            agreement_id=agreement.id,
            created_by=created_by,
            exchange_type=exchange_type,
            title=title,
            from_parent_id=family_file.parent_a_id,
            to_parent_id=family_file.parent_b_id,
            child_ids=child_ids,
            pickup_child_ids=child_ids if exchange_type in ["pickup", "both"] else [],
            dropoff_child_ids=child_ids if exchange_type in ["dropoff", "both"] else [],
            location=location,
            scheduled_time=scheduled_time,
            duration_minutes=30,
            is_recurring=is_recurring,
            recurrence_pattern=recurrence_pattern,
            recurrence_days=recurrence_days,
            status="active",
            special_instructions=f"Created by ARIA based on agreement: {agreement.title}"
        )

        self.db.add(exchange)
        await self.db.flush()

        # Generate initial instances (8 weeks ahead)
        await self._generate_instances(exchange, scheduled_time, weeks_ahead=8)

        return exchange

    async def _generate_instances(
        self,
        exchange: CustodyExchange,
        start_date: datetime,
        weeks_ahead: int = 8
    ) -> None:
        """Generate exchange instances for the upcoming period."""
        if not exchange.is_recurring:
            # Single occurrence
            instance = CustodyExchangeInstance(
                id=str(uuid.uuid4()),
                exchange_id=exchange.id,
                scheduled_time=start_date,
                status="scheduled"
            )
            self.db.add(instance)
            return

        # Generate recurring instances in the family's local time
        from app.services.custody_exchange import exchange_timezone, recurrence_occurrences

        tz_name = await exchange_timezone(self.db, exchange)
        for at in recurrence_occurrences(
            exchange.scheduled_time, exchange.recurrence_pattern, exchange.recurrence_days,
            exchange.recurrence_exceptions, tz_name, start_date, start_date + timedelta(weeks=weeks_ahead),
        ):
            self.db.add(
                CustodyExchangeInstance(
                    id=str(uuid.uuid4()),
                    exchange_id=exchange.id,
                    scheduled_time=at,
                    status="scheduled",
                    window_start=at - timedelta(minutes=30),
                    window_end=at + timedelta(minutes=30),
                )
            )

    async def _set_expense_split(
        self,
        family_file: FamilyFile,
        agreement: Agreement,
        expense_data: ExpenseData
    ) -> None:
        """Store expense split ratio on family file (global + per-category)."""
        parent_a_pct, _ = parse_split_ratio(expense_data.split_ratio)

        family_file.agreement_expense_split_ratio = expense_data.split_ratio
        family_file.agreement_split_parent_a_percentage = parent_a_pct
        family_file.agreement_split_locked = True
        family_file.agreement_split_source_id = agreement.id
        family_file.agreement_split_set_at = datetime.utcnow()

        # Store per-category split overrides if specified
        if expense_data.category_splits:
            family_file.agreement_category_splits = expense_data.category_splits

    async def _set_exchange_location(
        self,
        family_file: FamilyFile,
        logistics_data: LogisticsData
    ) -> None:
        """Store default exchange location on family file."""
        family_file.default_exchange_location = logistics_data.exchange_location_address
        family_file.default_exchange_location_type = logistics_data.exchange_location

    # =========================================================================
    # Private Methods - ScheduleEvent Creation (Calendar Visibility)
    # =========================================================================

    async def _create_exchange_schedule_events(
        self,
        family_file: FamilyFile,
        agreement: Agreement,
        parenting_data: ParentingTimeData,
        logistics_data: Optional[LogisticsData],
        child_ids: List[str],
        created_by: str
    ) -> int:
        """
        Create ScheduleEvents for custody exchanges so they appear on the calendar.

        Each exchange gets a corresponding calendar event for visibility.
        The CustodyExchange handles tracking; the ScheduleEvent handles display.
        """
        events_created = 0
        pattern = parenting_data.schedule_pattern
        pattern_info = SCHEDULE_PATTERN_MAPPING.get(pattern, {})

        # Parse times
        hour, minute = parse_transition_time(parenting_data.transition_time)

        # Get exchange location
        location = None
        if logistics_data:
            location = logistics_data.exchange_location_address or logistics_data.exchange_location

        # Determine exchange days based on pattern
        if pattern == "2-2-3":
            exchange_days = ["Monday", "Wednesday", "Friday"]
        elif pattern == "every_other_weekend":
            exchange_days = ["Friday", "Sunday"]
        else:
            exchange_days = [parenting_data.transition_day]

        for day_name in exchange_days:
            day_num = get_day_number(day_name)
            start_time = await self._next_local_utc(family_file, day_num, hour, minute)
            end_time = start_time + timedelta(minutes=30)

            # Determine recurrence
            recurrence_pattern_str = pattern_info.get("recurrence_pattern", "weekly")
            if recurrence_pattern_str == "custom":
                recurrence_pattern_str = "weekly"

            event = ScheduleEvent(
                id=str(uuid.uuid4()),
                family_file_id=family_file.id,
                created_by=created_by,
                event_type="regular",
                event_category="exchange",
                start_time=start_time,
                end_time=end_time,
                all_day=False,
                custodial_parent_id=family_file.parent_a_id,
                child_ids=child_ids,
                title=f"{day_name} Custody Exchange",
                description=f"Custody exchange per SharedCare Agreement. Schedule: {pattern_info.get('description', pattern)}",
                location=location,
                visibility="co_parent",
                location_shared=True,
                is_exchange=True,
                exchange_location=location,
                agreement_id=agreement.id,
                is_agreement_derived=True,
                status="scheduled",
            )
            self.db.add(event)
            events_created += 1

        await self.db.flush()
        return events_created

    async def _extract_holiday_schedule(self, agreement: Agreement) -> List[HolidayScheduleData]:
        """Extract holiday schedule from parenting_time section structured_data."""
        result = await self.db.execute(
            select(AgreementSection).where(
                AgreementSection.agreement_id == agreement.id
            )
        )
        sections = result.scalars().all()
        holidays = []

        for section in sections:
            section_title_lower = (section.section_title or "").lower()
            section_type = section.section_type or ""

            if "parenting" in section_title_lower or section_type == "parenting_time":
                if section.structured_data:
                    holiday_list = section.structured_data.get("holiday_schedule", [])
                    if isinstance(holiday_list, list):
                        for h in holiday_list:
                            try:
                                holidays.append(HolidayScheduleData(
                                    holiday_name=h.get("holiday_name", "Holiday"),
                                    arrangement=h.get("arrangement", "alternate_yearly"),
                                    start_time=h.get("start_time"),
                                    end_time=h.get("end_time"),
                                    notes=h.get("notes"),
                                ))
                            except Exception as e:
                                logger.warning(f"Failed to parse holiday data: {e}")

        return holidays

    async def _create_holiday_events(
        self,
        agreement: Agreement,
        family_file: FamilyFile,
        child_ids: List[str],
        created_by: str
    ) -> int:
        """
        Create yearly recurring ScheduleEvents for each holiday in the agreement.

        Maps well-known holidays to approximate dates and creates events
        with arrangement details in the description.
        """
        holidays = await self._extract_holiday_schedule(agreement)
        if not holidays:
            return 0

        events_created = 0
        now = datetime.utcnow()
        current_year = now.year
        from app.services.schedule_engine import sync as _schedule_sync

        family_tz = await _schedule_sync.resolve_family_timezone(self.db, family_file)

        # Pre-load child birthdays for birthday event handling
        child_birthdays = {}
        if child_ids:
            from app.models.child import Child
            children_result = await self.db.execute(
                select(Child).where(Child.id.in_(child_ids))
            )
            for child in children_result.scalars().all():
                if child.date_of_birth:
                    child_birthdays[child.id] = child.date_of_birth

        for holiday in holidays:
            # Handle birthday events using actual child birth dates
            if "birthday" in holiday.holiday_name.lower():
                for child_id, dob in child_birthdays.items():
                    def _bday(year: int) -> datetime:
                        day = dob.day if (dob.month, dob.day) != (2, 29) or year % 4 == 0 and (
                            year % 100 != 0 or year % 400 == 0) else 28  # Feb 29 -> Feb 28
                        return _local_to_utc(datetime(year, dob.month, day, 9, 0), family_tz)

                    birthday_date = _bday(current_year)
                    if birthday_date < now:
                        birthday_date = _bday(current_year + 1)
                    arrangement_desc = self._describe_arrangement(holiday.arrangement)
                    event = ScheduleEvent(
                        family_file_id=family_file.id,
                        title=f"{holiday.holiday_name} - Child Birthday",
                        event_type="holiday",
                        event_category="birthday",
                        start_time=birthday_date,
                        end_time=birthday_date + timedelta(hours=12),
                        all_day=True,
                        custodial_parent_id=family_file.parent_a_id,
                        description=f"Birthday custody arrangement: {arrangement_desc}\n\nFrom SharedCare Agreement",
                        visibility="co_parent",
                        created_by=created_by,
                        child_ids=[child_id],
                        is_exchange=False,
                        agreement_id=agreement.id,
                        is_agreement_derived=True,
                        status="scheduled",
                    )
                    self.db.add(event)
                    events_created += 1
                continue

            # The holiday's real date, at a local time in the family's zone
            # (stored as naive UTC like every other event).
            holiday_date = self._get_holiday_date(holiday.holiday_name, current_year)
            if not holiday_date:
                # Unknown holiday, skip but log
                logger.info(f"Unknown holiday '{holiday.holiday_name}', skipping — no date mapping available")
                continue
            holiday_date = _local_to_utc(holiday_date, family_tz)

            # If the holiday already passed this year, use next year
            if holiday_date < now:
                nxt = self._get_holiday_date(holiday.holiday_name, current_year + 1)
                if not nxt:
                    continue
                holiday_date = _local_to_utc(nxt, family_tz)

            # Build description based on arrangement
            arrangement_desc = self._describe_arrangement(holiday.arrangement)
            description = f"Holiday custody arrangement: {arrangement_desc}"
            if holiday.notes:
                description += f"\nNotes: {holiday.notes}"
            description += f"\n\nFrom SharedCare Agreement"

            # Create the schedule event
            end_time = holiday_date + timedelta(hours=12)  # Default 12-hour event

            event = ScheduleEvent(
                id=str(uuid.uuid4()),
                family_file_id=family_file.id,
                created_by=created_by,
                event_type="holiday",
                event_category="exchange",
                start_time=holiday_date,
                end_time=end_time,
                all_day=True,
                custodial_parent_id=family_file.parent_a_id,
                child_ids=child_ids,
                title=f"{holiday.holiday_name}",
                description=description,
                visibility="co_parent",
                location_shared=False,
                is_exchange=False,
                agreement_id=agreement.id,
                is_agreement_derived=True,
                status="scheduled",
            )
            self.db.add(event)
            events_created += 1

        await self.db.flush()
        return events_created

    def _get_holiday_date(self, holiday_name: str, year: int) -> Optional[datetime]:
        """The holiday's start in LOCAL wall-clock time for `year`, or None.

        Real dates (Easter by computus, Thanksgiving = 4th Thursday, Mother's
        Day = 2nd Sunday of May, ...), from the same table the schedule engine
        uses. School breaks have no fixed date, so they are not guessed.
        """
        from datetime import time as _time

        from app.services.schedule_engine.from_court_order import _HOLIDAYS
        from app.services.schedule_engine.generator import _holiday_anchor
        from app.services.schedule_engine.rules import HolidayRule

        name = holiday_name.lower().strip()
        if "valentine" in name:
            return datetime(year, 2, 14, 9, 0)
        if "break" in name or "summer" in name or "birthday" in name:
            return None
        fields = next((f for key, f in _HOLIDAYS if key in name), None)
        if fields is None:
            return None
        day = _holiday_anchor(HolidayRule(name=holiday_name, assignment="A", **fields), year)
        if day is None:
            return None
        hour = 17 if ("christmas eve" in name or "halloween" in name or "new year's eve" in name) else 9
        return datetime.combine(day, _time(hour, 0))

    def _describe_arrangement(self, arrangement: str) -> str:
        """Convert arrangement code to human-readable description."""
        mapping = {
            "alternate_yearly": "Alternates each year between parents",
            "parent_a_even_years": "Parent A has even years, Parent B has odd years",
            "parent_b_even_years": "Parent B has even years, Parent A has odd years",
            "split_day": "Day is split between both parents",
            "always_parent_a": "Always with Parent A",
            "always_parent_b": "Always with Parent B",
        }
        return mapping.get(arrangement, arrangement)

    async def _extract_recurring_activities(self, agreement: Agreement) -> List[RecurringActivityData]:
        """Extract recurring activities from agreement sections."""
        result = await self.db.execute(
            select(AgreementSection).where(
                AgreementSection.agreement_id == agreement.id
            )
        )
        sections = result.scalars().all()
        activities = []

        for section in sections:
            if not section.structured_data:
                continue

            # Check for recurring_activities in any section
            activity_list = section.structured_data.get("recurring_activities", [])
            if isinstance(activity_list, list):
                for a in activity_list:
                    try:
                        activities.append(RecurringActivityData(
                            activity_name=a.get("activity_name", "Activity"),
                            child_name=a.get("child_name"),
                            day_of_week=a.get("day_of_week", "Monday"),
                            time=a.get("time", "4:00 PM"),
                            end_time=a.get("end_time"),
                            location=a.get("location"),
                            responsible_parent=a.get("responsible_parent", "during_own_time"),
                            cost_per_session=a.get("cost_per_session"),
                            cost_frequency=a.get("cost_frequency"),
                        ))
                    except Exception as e:
                        logger.warning(f"Failed to parse activity data: {e}")

        return activities

    async def _create_activity_events(
        self,
        agreement: Agreement,
        family_file: FamilyFile,
        expense_data: Optional[ExpenseData],
        child_ids: List[str],
        created_by: str
    ) -> int:
        """
        Create weekly recurring ScheduleEvents for each activity.

        Also creates Obligations if the activity has associated costs.
        """
        activities = await self._extract_recurring_activities(agreement)
        if not activities:
            return 0

        events_created = 0

        # Get split ratio for cost obligations
        petitioner_percentage = 50
        if expense_data and expense_data.split_ratio:
            petitioner_percentage, _ = parse_split_ratio(expense_data.split_ratio)

        for activity in activities:
            # Calculate first occurrence
            day_num = get_day_number(activity.day_of_week)

            # Parse times (family-local wall clock -> naive UTC)
            hour, minute = parse_transition_time(activity.time)
            start_time = await self._next_local_utc(family_file, day_num, hour, minute)

            if activity.end_time:
                end_hour, end_minute = parse_transition_time(activity.end_time)
                end_time = await self._next_local_utc(family_file, day_num, end_hour, end_minute)
                if end_time <= start_time:
                    end_time = start_time + timedelta(hours=1)
            else:
                end_time = start_time + timedelta(hours=1)

            # Map activity to category
            category = self._map_activity_category(activity.activity_name)

            # Build description
            description = f"Recurring activity from SharedCare Agreement"
            if activity.child_name:
                description += f"\nChild: {activity.child_name}"
            if activity.responsible_parent and activity.responsible_parent != "during_own_time":
                description += f"\nResponsible: {activity.responsible_parent}"
            if activity.cost_per_session:
                description += f"\nCost: ${activity.cost_per_session}/{activity.cost_frequency or 'session'}"

            event = ScheduleEvent(
                id=str(uuid.uuid4()),
                family_file_id=family_file.id,
                created_by=created_by,
                event_type="regular",
                event_category=category,
                start_time=start_time,
                end_time=end_time,
                all_day=False,
                custodial_parent_id=family_file.parent_a_id,
                child_ids=child_ids,
                title=activity.activity_name,
                description=description,
                location=activity.location,
                visibility="co_parent",
                location_shared=True if activity.location else False,
                is_exchange=False,
                agreement_id=agreement.id,
                is_agreement_derived=True,
                status="scheduled",
            )
            self.db.add(event)
            events_created += 1

            # Create obligation if activity has costs
            if activity.cost_per_session and activity.cost_per_session > 0:
                try:
                    await self._create_activity_obligation(
                        family_file=family_file,
                        agreement=agreement,
                        activity=activity,
                        child_ids=child_ids,
                        petitioner_percentage=petitioner_percentage,
                        created_by=created_by
                    )
                except Exception as e:
                    logger.warning(f"Failed to create obligation for activity {activity.activity_name}: {e}")

        await self.db.flush()
        return events_created

    def _map_activity_category(self, activity_name: str) -> str:
        """Map activity name to ScheduleEvent category."""
        name = activity_name.lower()
        if any(kw in name for kw in ["soccer", "basketball", "football", "baseball", "swim", "sport", "gym", "tennis", "dance", "cheer"]):
            return "sports"
        elif any(kw in name for kw in ["therapy", "counseling", "doctor", "dentist", "medical", "psych"]):
            return "medical"
        elif any(kw in name for kw in ["tutor", "school", "homework", "class", "lesson", "music", "band", "piano", "violin", "art"]):
            return "school"
        return "general"

    async def _create_activity_obligation(
        self,
        family_file: FamilyFile,
        agreement: Agreement,
        activity: RecurringActivityData,
        child_ids: List[str],
        petitioner_percentage: int,
        created_by: str
    ) -> None:
        """Create a recurring expense obligation for an activity with costs."""
        amount = Decimal(str(activity.cost_per_session))
        petitioner_share = amount * Decimal(petitioner_percentage) / 100
        respondent_share = amount - petitioner_share

        # Map cost frequency to recurrence
        freq_map = {
            "per_session": "weekly",
            "monthly": "monthly",
            "semester": "monthly",  # Approximate
            "annual": "monthly",    # Will be divided
        }
        frequency = freq_map.get(activity.cost_frequency or "per_session", "monthly")
        recurrence_rule = self._build_recurrence_rule(frequency=frequency, due_day=1)

        # Map to obligation category
        category = self._map_activity_category(activity.activity_name)
        purpose = "extracurricular" if category in ("sports", "general") else category

        template = Obligation(
            id=str(uuid.uuid4()),
            family_file_id=family_file.id,
            agreement_id=agreement.id,
            source_type="agreement",
            source_id=agreement.id,
            purpose_category=purpose,
            title=f"{activity.activity_name} - {frequency.capitalize()}",
            description=f"Recurring expense for {activity.activity_name}. From SharedCare Agreement.",
            child_ids=child_ids,
            total_amount=amount,
            petitioner_share=petitioner_share,
            respondent_share=respondent_share,
            petitioner_percentage=petitioner_percentage,
            split_from_agreement=True,
            status="template",
            is_recurring=True,
            recurrence_rule=recurrence_rule,
            verification_required=True,
            receipt_required=True,
            created_by=created_by,
        )
        self.db.add(template)
        await self.db.flush()

    async def _extract_communication_preferences(self, agreement: Agreement) -> Optional[CommunicationPreferencesData]:
        """Extract communication preferences from decision_communication section."""
        result = await self.db.execute(
            select(AgreementSection).where(
                AgreementSection.agreement_id == agreement.id
            )
        )
        sections = result.scalars().all()

        for section in sections:
            section_title_lower = (section.section_title or "").lower()
            section_type = section.section_type or ""

            if "decision" in section_title_lower or "communication" in section_title_lower or section_type == "decision_communication":
                if section.structured_data:
                    data = section.structured_data
                    try:
                        return CommunicationPreferencesData(
                            communication_platform=data.get("communication_platform", "commonground"),
                            response_timeframe=data.get("response_timeframe", "24_hours"),
                            emergency_contact_order=data.get("emergency_contact_order"),
                            major_decision_authority=data.get("major_decision_authority", "joint"),
                            decision_categories=data.get("decision_categories"),
                        )
                    except Exception as e:
                        logger.warning(f"Failed to parse communication preferences: {e}")

        return None

    async def _store_communication_preferences(
        self,
        agreement: Agreement,
        family_file: FamilyFile
    ) -> bool:
        """
        Extract communication preferences from agreement and store on FamilyFile.

        Returns True if preferences were stored, False otherwise.
        """
        prefs = await self._extract_communication_preferences(agreement)
        if not prefs:
            return False

        family_file.agreement_communication_platform = prefs.communication_platform
        family_file.agreement_response_timeframe = prefs.response_timeframe

        # Build decision authority JSON
        decision_authority = {}
        if prefs.major_decision_authority:
            decision_authority["major"] = prefs.major_decision_authority
        if prefs.decision_categories:
            decision_authority.update(prefs.decision_categories)
        if prefs.emergency_contact_order:
            decision_authority["emergency_contact_order"] = prefs.emergency_contact_order

        if decision_authority:
            family_file.agreement_decision_authority = decision_authority

        return True

    async def _extract_child_support(self, agreement: Agreement) -> Optional[ChildSupportData]:
        """
        Extract child_support structured data from agreement sections.

        Looks for section_10_child_support or sections with 'child support' in title.
        """
        result = await self.db.execute(
            select(AgreementSection).where(
                AgreementSection.agreement_id == agreement.id
            )
        )
        sections = result.scalars().all()

        for section in sections:
            section_title_lower = (section.section_title or "").lower()
            section_type = section.section_type or ""

            # Check for child support section
            if (
                "child support" in section_title_lower
                or section_type == "child_support"
                or "section_10" in section_type.lower()
            ):
                if section.structured_data:
                    data = section.structured_data
                    try:
                        return ChildSupportData(
                            has_support=data.get("has_support", False),
                            payer_parent_role=self._parse_payer_role(data),
                            receiver_parent_role=self._parse_receiver_role(data),
                            amount=self._parse_amount(data),
                            frequency=data.get("frequency", "monthly"),
                            due_day=self._parse_due_day(data),
                            payment_method=data.get("payment_method")
                        )
                    except Exception as e:
                        logger.warning(f"Failed to parse child_support data: {e}")

        return None

    def _parse_payer_role(self, data: Dict[str, Any]) -> Optional[str]:
        """Parse who pays child support from structured data."""
        payer = data.get("payer_parent_role") or data.get("payer") or data.get("paying_parent")
        if payer:
            payer_lower = str(payer).lower()
            if "parent_a" in payer_lower or "petitioner" in payer_lower or payer_lower == "a":
                return "parent_a"
            elif "parent_b" in payer_lower or "respondent" in payer_lower or payer_lower == "b":
                return "parent_b"
        return None

    def _parse_receiver_role(self, data: Dict[str, Any]) -> Optional[str]:
        """Parse who receives child support from structured data."""
        receiver = data.get("receiver_parent_role") or data.get("receiver") or data.get("receiving_parent")
        if receiver:
            receiver_lower = str(receiver).lower()
            if "parent_a" in receiver_lower or "petitioner" in receiver_lower or receiver_lower == "a":
                return "parent_a"
            elif "parent_b" in receiver_lower or "respondent" in receiver_lower or receiver_lower == "b":
                return "parent_b"
        # Infer from payer if not specified
        payer = self._parse_payer_role(data)
        if payer == "parent_a":
            return "parent_b"
        elif payer == "parent_b":
            return "parent_a"
        return None

    def _parse_amount(self, data: Dict[str, Any]) -> Optional[float]:
        """Parse payment amount from structured data."""
        amount = data.get("amount") or data.get("monthly_amount") or data.get("payment_amount")
        if amount is not None:
            try:
                if isinstance(amount, str):
                    # Remove currency symbols and commas
                    amount = re.sub(r"[^\d.]", "", amount)
                return float(amount)
            except (ValueError, TypeError):
                pass
        return None

    def _parse_due_day(self, data: Dict[str, Any]) -> Optional[int]:
        """Parse due day of month from structured data."""
        due_day = data.get("due_day") or data.get("payment_day") or data.get("due_date")
        if due_day is not None:
            try:
                day = int(due_day)
                if 1 <= day <= 28:
                    return day
            except (ValueError, TypeError):
                pass
        return 1  # Default to 1st of month

    # =========================================================================
    # Private Methods - Recurring Obligation Creation
    # =========================================================================

    async def _create_recurring_child_support(
        self,
        family_file: FamilyFile,
        agreement: Agreement,
        child_support_data: ChildSupportData,
        child_ids: List[str],
        created_by: str,
        months_ahead: int = 6
    ) -> tuple[Optional[Obligation], int]:
        """
        Create recurring child support template and generate instances.

        Args:
            family_file: The family file
            agreement: The agreement being activated
            child_support_data: Extracted child support configuration
            child_ids: List of child IDs affected
            created_by: User ID creating the obligations
            months_ahead: How many months of instances to generate

        Returns:
            Tuple of (template obligation, number of instances created)
        """
        if not child_support_data.amount:
            logger.warning("Child support has no amount specified, skipping")
            return None, 0

        # Determine payer and receiver parent IDs
        payer_id = None
        receiver_id = None

        if child_support_data.payer_parent_role == "parent_a":
            payer_id = family_file.parent_a_id
            receiver_id = family_file.parent_b_id
        elif child_support_data.payer_parent_role == "parent_b":
            payer_id = family_file.parent_b_id
            receiver_id = family_file.parent_a_id
        else:
            logger.warning("Child support payer role not specified, skipping")
            return None, 0

        if not payer_id or not receiver_id:
            logger.warning("Could not determine payer/receiver IDs")
            return None, 0

        # Build recurrence rule (iCal RRULE format)
        due_day = child_support_data.due_day or 1
        recurrence_rule = self._build_recurrence_rule(
            frequency=child_support_data.frequency,
            due_day=due_day
        )

        amount = Decimal(str(child_support_data.amount))

        # Create template obligation
        template = Obligation(
            id=str(uuid.uuid4()),
            family_file_id=family_file.id,
            agreement_id=agreement.id,
            source_type="agreement",
            source_id=agreement.id,
            purpose_category="child_support",
            title=f"Child Support - {child_support_data.frequency.capitalize()}",
            description=f"Recurring child support payment. Created by ARIA based on agreement: {agreement.title}",
            child_ids=child_ids,
            total_amount=amount,
            petitioner_share=amount if payer_id == family_file.parent_a_id else Decimal("0"),
            respondent_share=amount if payer_id == family_file.parent_b_id else Decimal("0"),
            petitioner_percentage=100 if payer_id == family_file.parent_a_id else 0,
            split_from_agreement=True,
            status="template",  # Mark as template, not for direct payment
            is_recurring=True,
            recurrence_rule=recurrence_rule,
            verification_required=False,
            receipt_required=False,
            created_by=created_by,
        )

        self.db.add(template)
        await self.db.flush()

        # Generate instances for the next N months
        instances_count = await self._generate_obligation_instances(
            template=template,
            family_file=family_file,
            payer_id=payer_id,
            months_ahead=months_ahead
        )

        return template, instances_count

    def _build_recurrence_rule(self, frequency: str, due_day: int) -> str:
        """Build iCal RRULE string for the given frequency."""
        freq_lower = frequency.lower()

        if freq_lower == "weekly":
            return "FREQ=WEEKLY"
        elif freq_lower == "biweekly":
            return "FREQ=WEEKLY;INTERVAL=2"
        elif freq_lower == "semimonthly":
            return f"FREQ=MONTHLY;BYMONTHDAY=1,15"
        else:  # monthly (default)
            return f"FREQ=MONTHLY;BYMONTHDAY={due_day}"

    async def _generate_obligation_instances(
        self,
        template: Obligation,
        family_file: FamilyFile,
        payer_id: str,
        months_ahead: int = 6
    ) -> int:
        """
        Generate obligation instances from a recurring template.

        Args:
            template: The template obligation with recurrence_rule
            family_file: The family file
            payer_id: ID of the parent who pays
            months_ahead: Number of months to generate ahead

        Returns:
            Number of instances created
        """
        # Get recurrence dates
        now = datetime.utcnow()
        end_date = now + relativedelta(months=months_ahead)
        dates = self._get_recurrence_dates(
            recurrence_rule=template.recurrence_rule,
            start_date=now,
            end_date=end_date
        )

        count = 0
        for due_date in dates:
            # Create instance obligation
            instance = Obligation(
                id=str(uuid.uuid4()),
                family_file_id=family_file.id,
                agreement_id=template.agreement_id,
                parent_obligation_id=template.id,  # Link to template
                source_type="agreement",
                source_id=template.agreement_id,
                purpose_category="child_support",
                title=f"Child Support - {due_date.strftime('%B %Y')}",
                description=template.description,  # Inherit description from template
                child_ids=template.child_ids,
                total_amount=template.total_amount,
                petitioner_share=template.petitioner_share,
                respondent_share=template.respondent_share,
                petitioner_percentage=template.petitioner_percentage,
                split_from_agreement=True,
                due_date=due_date,
                status="open",
                is_recurring=False,  # Instance is not recurring itself
                verification_required=False,
                receipt_required=False,
                created_by=template.created_by,
            )
            self.db.add(instance)
            await self.db.flush()

            # Create funding record for the payer
            funding = ObligationFunding(
                id=str(uuid.uuid4()),
                obligation_id=instance.id,
                parent_id=payer_id,
                amount_required=template.total_amount,
                amount_funded=Decimal("0"),
            )
            self.db.add(funding)

            count += 1

        await self.db.flush()
        return count

    def _get_recurrence_dates(
        self,
        recurrence_rule: str,
        start_date: datetime,
        end_date: datetime
    ) -> List[datetime]:
        """
        Parse RRULE and generate dates between start and end.

        Args:
            recurrence_rule: iCal RRULE string (e.g., "FREQ=MONTHLY;BYMONTHDAY=1")
            start_date: Start date for generation
            end_date: End date for generation

        Returns:
            List of datetime objects for each occurrence
        """
        dates = []

        # Parse the rule
        parts = {}
        for part in recurrence_rule.split(";"):
            if "=" in part:
                key, value = part.split("=", 1)
                parts[key] = value

        freq = parts.get("FREQ", "MONTHLY")
        interval = int(parts.get("INTERVAL", 1))
        by_monthday = parts.get("BYMONTHDAY")

        # Build rrule
        if freq == "WEEKLY":
            rule = rrule(
                WEEKLY,
                interval=interval,
                dtstart=start_date,
                until=end_date
            )
        else:  # MONTHLY
            if by_monthday:
                # Handle multiple days (e.g., "1,15" for semimonthly)
                days = [int(d) for d in by_monthday.split(",")]
                rule = rrule(
                    MONTHLY,
                    interval=interval,
                    bymonthday=days,
                    dtstart=start_date,
                    until=end_date
                )
            else:
                rule = rrule(
                    MONTHLY,
                    interval=interval,
                    dtstart=start_date,
                    until=end_date
                )

        for dt in rule:
            if start_date <= dt <= end_date:
                dates.append(dt)

        return dates

    async def _create_recurring_expense_templates(
        self,
        family_file: FamilyFile,
        agreement: Agreement,
        expense_data: ExpenseData,
        child_ids: List[str],
        created_by: str,
        months_ahead: int = 6
    ) -> tuple[int, int]:
        """
        Create recurring expense templates from agreement.

        This extracts specific recurring expenses mentioned in the agreement
        (e.g., "volleyball classes $100/month", "therapy $150/week") and creates
        recurring obligation templates for each.

        Args:
            family_file: The family file
            agreement: The agreement being activated
            expense_data: Extracted expense configuration (for split ratio)
            child_ids: List of child IDs affected
            created_by: User ID creating the obligations
            months_ahead: How many months of instances to generate

        Returns:
            Tuple of (templates_created, total_instances_created)
        """
        templates_created = 0
        total_instances = 0

        # Extract recurring expenses from agreement sections
        recurring_expenses = await self._extract_recurring_expenses(agreement)

        if not recurring_expenses:
            return 0, 0

        # Determine split percentages from expense_data
        petitioner_percentage = 50  # Default 50/50
        if expense_data and expense_data.split_ratio:
            petitioner_percentage, _ = parse_split_ratio(expense_data.split_ratio)

        # Create template for each recurring expense
        for expense in recurring_expenses:
            try:
                template, instances_count = await self._create_single_expense_template(
                    family_file=family_file,
                    agreement=agreement,
                    expense=expense,
                    child_ids=child_ids,
                    petitioner_percentage=petitioner_percentage,
                    created_by=created_by,
                    months_ahead=months_ahead
                )
                if template:
                    templates_created += 1
                    total_instances += instances_count
            except Exception as e:
                logger.error(f"Failed to create expense template for {expense.get('category')}: {e}")
                capture_error(e)
                continue

        return templates_created, total_instances

    async def _extract_recurring_expenses(self, agreement: Agreement) -> List[Dict[str, Any]]:
        """
        Extract recurring expenses from agreement sections.

        Looks for structured_data with 'recurring_expenses' field containing:
        [
            {
                "category": "extracurricular",  # or "medical", "education", etc.
                "description": "Volleyball classes",
                "amount": 100.00,
                "frequency": "monthly",  # "weekly", "biweekly", "monthly"
                "due_day": 1  # Optional: day of month (1-28)
            }
        ]

        Args:
            agreement: The agreement to extract from

        Returns:
            List of recurring expense dictionaries
        """
        result = await self.db.execute(
            select(AgreementSection).where(
                AgreementSection.agreement_id == agreement.id
            )
        )
        sections = result.scalars().all()

        all_recurring_expenses = []

        for section in sections:
            if not section.structured_data:
                continue

            # Check if this section has recurring_expenses
            recurring_expenses = section.structured_data.get("recurring_expenses")
            if recurring_expenses and isinstance(recurring_expenses, list):
                all_recurring_expenses.extend(recurring_expenses)

        return all_recurring_expenses

    async def _create_single_expense_template(
        self,
        family_file: FamilyFile,
        agreement: Agreement,
        expense: Dict[str, Any],
        child_ids: List[str],
        petitioner_percentage: int,
        created_by: str,
        months_ahead: int = 6
    ) -> tuple[Optional[Obligation], int]:
        """
        Create a single recurring expense template with instances.

        Args:
            family_file: The family file
            agreement: The agreement
            expense: Expense dictionary with category, description, amount, frequency
            child_ids: List of child IDs
            petitioner_percentage: Split percentage for petitioner (parent_a)
            created_by: User ID
            months_ahead: Months to generate ahead

        Returns:
            Tuple of (template obligation, number of instances created)
        """
        # Extract expense details
        category = expense.get("category", "other")
        description = expense.get("description", "Recurring expense")
        amount = Decimal(str(expense.get("amount", 0)))
        frequency = expense.get("frequency", "monthly")
        due_day = expense.get("due_day", 1)

        if amount <= 0:
            logger.warning(f"Skipping expense template with zero or negative amount: {description}")
            return None, 0

        # Build recurrence rule
        recurrence_rule = self._build_recurrence_rule(frequency=frequency, due_day=due_day)

        # Calculate shares
        petitioner_share = amount * Decimal(petitioner_percentage) / 100
        respondent_share = amount - petitioner_share

        # Create template obligation
        template = Obligation(
            id=str(uuid.uuid4()),
            family_file_id=family_file.id,
            agreement_id=agreement.id,
            source_type="agreement",
            source_id=agreement.id,
            purpose_category=category,
            title=f"{description} - {frequency.capitalize()}",
            description=f"Recurring {description}. Created by ARIA based on agreement: {agreement.title}",
            child_ids=child_ids,
            total_amount=amount,
            petitioner_share=petitioner_share,
            respondent_share=respondent_share,
            petitioner_percentage=petitioner_percentage,
            split_from_agreement=True,
            status="template",
            is_recurring=True,
            recurrence_rule=recurrence_rule,
            verification_required=True,
            receipt_required=True,
            created_by=created_by,
        )

        self.db.add(template)
        await self.db.flush()

        # Generate instances
        instances_count = await self._generate_expense_instances(
            template=template,
            family_file=family_file,
            months_ahead=months_ahead
        )

        return template, instances_count

    async def _generate_expense_instances(
        self,
        template: Obligation,
        family_file: FamilyFile,
        months_ahead: int = 6
    ) -> int:
        """
        Generate obligation instances from a recurring expense template.

        Unlike child support (which has a specific payer), expense obligations
        create funding records for BOTH parents based on split ratio.

        Args:
            template: The template obligation with recurrence_rule
            family_file: The family file
            months_ahead: Number of months to generate ahead

        Returns:
            Number of instances created
        """
        # Get recurrence dates
        now = datetime.utcnow()
        end_date = now + relativedelta(months=months_ahead)
        dates = self._get_recurrence_dates(
            recurrence_rule=template.recurrence_rule,
            start_date=now,
            end_date=end_date
        )

        count = 0
        for due_date in dates:
            # Create instance obligation
            instance = Obligation(
                id=str(uuid.uuid4()),
                family_file_id=family_file.id,
                agreement_id=template.agreement_id,
                parent_obligation_id=template.id,
                source_type="agreement",
                source_id=template.agreement_id,
                purpose_category=template.purpose_category,
                title=f"{template.title} - {due_date.strftime('%B %Y')}",
                description=template.description,  # Inherit ARIA attribution
                child_ids=template.child_ids,
                total_amount=template.total_amount,
                petitioner_share=template.petitioner_share,
                respondent_share=template.respondent_share,
                petitioner_percentage=template.petitioner_percentage,
                split_from_agreement=True,
                due_date=due_date,
                status="open",
                is_recurring=False,
                verification_required=template.verification_required,
                receipt_required=template.receipt_required,
                created_by=template.created_by,
            )
            self.db.add(instance)
            await self.db.flush()

            # Create funding records for BOTH parents (split expense)
            if family_file.parent_a_id and template.petitioner_share > 0:
                funding_a = ObligationFunding(
                    id=str(uuid.uuid4()),
                    obligation_id=instance.id,
                    parent_id=family_file.parent_a_id,
                    amount_required=template.petitioner_share,
                    amount_funded=Decimal("0"),
                )
                self.db.add(funding_a)

            if family_file.parent_b_id and template.respondent_share > 0:
                funding_b = ObligationFunding(
                    id=str(uuid.uuid4()),
                    obligation_id=instance.id,
                    parent_id=family_file.parent_b_id,
                    amount_required=template.respondent_share,
                    amount_funded=Decimal("0"),
                )
                self.db.add(funding_b)

            count += 1

        await self.db.flush()
        return count
