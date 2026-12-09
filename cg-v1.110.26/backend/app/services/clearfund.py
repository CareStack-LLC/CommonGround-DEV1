"""
ClearFund service - Business logic for purpose-locked financial obligations.

Key Invariants:
1. Platform never holds money (Stripe handles all funds)
2. All obligations have immutable purpose
3. All payments applied FIFO
4. No obligation closed without verification
5. All state transitions logged
"""

import logging
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Optional, Tuple, List

logger = logging.getLogger(__name__)

from fastapi import HTTPException, status
from sqlalchemy import select, and_, or_, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from dateutil.rrule import rrule, WEEKLY, MONTHLY
from dateutil.relativedelta import relativedelta

from app.models.clearfund import (
    Obligation,
    ObligationFunding,
    Attestation,
    VerificationArtifact,
    VirtualCardAuthorization,
    OBLIGATION_STATUSES,
)
from app.models.payment import PaymentLedger, ExpenseRequest
from app.models.case import Case, CaseParticipant
from app.models.family_file import FamilyFile
from app.models.user import User
from app.services.access_control import check_case_or_family_file_access, AccessResult
from app.services.realtime import realtime_service, RealtimeEventType
from app.schemas.clearfund import (
    ObligationCreate,
    ObligationUpdate,
    ObligationFilters,
    FundingCreate,
    AttestationCreate,
    VerificationCreate,
    BalanceSummary,
    ObligationMetrics,
)



# Statuses that are not money anyone owes: withdrawn, lapsed, not yet agreed
# (expense_approval), declined by the other parent, or recurring templates
# (their dated instances are the real obligations).
_NOT_OWED_STATUSES = ("cancelled", "expired", "pending_approval", "declined", "template")


def _counted_ledger_clause():
    """Ledger rows that count as paid: legacy (NULL), Stripe-verified, confirmed.

    A parent's self-reported payment (pending, disputed or withdrawn) is shown
    in the ledger but never reduces what they owe until the other parent
    confirms it.
    """
    from app.models.payment import COUNTED_CONFIRMATION_STATUSES

    return or_(
        PaymentLedger.confirmation_status.is_(None),
        PaymentLedger.confirmation_status.in_(COUNTED_CONFIRMATION_STATUSES),
    )

class ClearFundService:
    """Service for ClearFund obligation management."""

    def __init__(self, db: AsyncSession):
        """Initialize service with database session."""
        self.db = db

    # ========================================================================
    # Access Control Helpers
    # ========================================================================

    async def _verify_case_access(self, case_id: str, user: User) -> AccessResult:
        """
        Verify user has access to the case or family file.

        Args:
            case_id: Can be Case ID or Family File ID
            user: User to verify

        Returns:
            AccessResult with has_access, effective_case_id, is_family_file
        """
        access = await check_case_or_family_file_access(
            self.db, case_id, user.id, load_case=True, load_family_file=True
        )

        if not access.has_access:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You don't have access to this case"
            )

        return access

    async def _get_case_participants(self, case_id: str, is_family_file: bool = False) -> Tuple[str, str]:
        """
        Get parent IDs for a case or family file.

        For cases: returns (petitioner_id, respondent_id)
        For family files: returns (parent_a_id, parent_b_id)
        """
        if is_family_file:
            # For family files, get parents directly
            result = await self.db.execute(
                select(FamilyFile).where(FamilyFile.id == case_id)
            )
            family_file = result.scalar_one_or_none()
            if family_file:
                return family_file.parent_a_id, family_file.parent_b_id
            return None, None
        else:
            # For cases, get from participants
            result = await self.db.execute(
                select(CaseParticipant)
                .where(
                    and_(
                        CaseParticipant.case_id == case_id,
                        CaseParticipant.is_active == True
                    )
                )
            )
            participants = result.scalars().all()

            petitioner_id = None
            respondent_id = None

            for p in participants:
                if p.role == "petitioner":
                    petitioner_id = p.user_id
                elif p.role == "respondent":
                    respondent_id = p.user_id

            return petitioner_id, respondent_id

    # ========================================================================
    # Obligation CRUD
    # ========================================================================

    async def create_obligation(
        self,
        data: ObligationCreate,
        user: User
    ) -> Obligation:
        """
        Create a new obligation.

        Args:
            data: Obligation creation data (case_id can be Case or Family File ID)
            user: User creating the obligation

        Returns:
            Created obligation

        Raises:
            HTTPException: If creation fails
        """
        # Verify case access (supports both Case and Family File)
        access = await self._verify_case_access(data.case_id, user)

        try:
            # Determine split percentage - check for agreement-locked split
            petitioner_percentage = data.petitioner_percentage
            split_from_agreement = False

            # Check if family file has locked agreement split
            if access.is_family_file and not data.override_agreement_split:
                result = await self.db.execute(
                    select(FamilyFile).where(FamilyFile.id == data.case_id)
                )
                family_file = result.scalar_one_or_none()

                if family_file and family_file.agreement_split_locked:
                    # Check category-specific split first, then fall back to global
                    category_splits = family_file.agreement_category_splits or {}
                    if data.purpose_category in category_splits:
                        petitioner_percentage = category_splits[data.purpose_category]
                        split_from_agreement = True
                    elif family_file.agreement_split_parent_a_percentage is not None:
                        petitioner_percentage = family_file.agreement_split_parent_a_percentage
                        split_from_agreement = True

            # Calculate shares from percentage
            petitioner_share = data.total_amount * Decimal(petitioner_percentage) / 100
            respondent_share = data.total_amount - petitioner_share

            # With the expense_approval family flag, a parent's new expense waits
            # for the other parent's approval before it can be paid.
            from app.services import feature_flags as _ff
            from app.services.feature_gate import feature_gate as _fg

            _family_has_feature = _fg.family_has_feature

            initial_status = "open"
            # (Court-ordered and agreement-based expenses are already agreed.)
            if (
                data.source_type == "request"
                and access.is_family_file
                and await _ff.is_enabled(self.db, data.case_id, "expense_approval")
                # Plan (Plus): the flag can only restrict, never grant beyond plan.
                and await _family_has_feature(self.db, data.case_id, "expense_approval")
            ):
                initial_status = "pending_approval"

            # Create the obligation - set case_id or family_file_id based on access type
            obligation = Obligation(
                case_id=access.effective_case_id if not access.is_family_file else None,
                family_file_id=data.case_id if access.is_family_file else None,
                source_type=data.source_type,
                source_id=data.source_id,
                purpose_category=data.purpose_category,
                title=data.title,
                description=data.description,
                child_ids=data.child_ids,
                total_amount=data.total_amount,
                petitioner_share=petitioner_share,
                respondent_share=respondent_share,
                petitioner_percentage=petitioner_percentage,
                split_from_agreement=split_from_agreement,
                due_date=data.due_date,
                status=initial_status,
                verification_required=data.verification_required,
                receipt_required=data.receipt_required,
                notes=data.notes,
                created_by=user.id,
            )
            self.db.add(obligation)
            await self.db.flush()

            # Create funding records for each parent
            # For family files, use parent_a/b; for cases, use petitioner/respondent
            petitioner_id, respondent_id = await self._get_case_participants(
                data.case_id, is_family_file=access.is_family_file
            )

            if petitioner_id:
                petitioner_funding = ObligationFunding(
                    obligation_id=obligation.id,
                    parent_id=petitioner_id,
                    amount_required=petitioner_share,
                    amount_funded=Decimal("0"),
                )
                self.db.add(petitioner_funding)

            if respondent_id:
                respondent_funding = ObligationFunding(
                    obligation_id=obligation.id,
                    parent_id=respondent_id,
                    amount_required=respondent_share,
                    amount_funded=Decimal("0"),
                )
                self.db.add(respondent_funding)

            # Create inline attestation if requested
            if getattr(data, 'include_attestation', False) and getattr(data, 'attestation_text', None):
                attestation = Attestation(
                    obligation_id=obligation.id,
                    attesting_parent_id=user.id,
                    attestation_text=data.attestation_text,
                    purpose_declaration=f"Funds will be used for: {data.title} ({data.purpose_category})",
                    receipt_commitment=data.receipt_required,
                    purpose_commitment=True,
                    legal_acknowledgment=True,
                    attested_at=datetime.utcnow(),
                )
                self.db.add(attestation)

            await self.db.commit()
            await self.db.refresh(obligation)

            if obligation.status == "pending_approval":
                await self._notify_other_parent(
                    obligation, user, "Expense needs your approval",
                    f"{user.first_name or 'Your co-parent'} added \"{obligation.title}\" "
                    f"(${obligation.total_amount}). Approve or decline it.",
                )

            # WS5: Broadcast obligation creation via WebSocket
            broadcast_id = obligation.family_file_id or obligation.case_id
            if broadcast_id:
                await realtime_service.broadcast_obligation_created(
                    family_file_id=broadcast_id,
                    obligation_id=str(obligation.id),
                    obligation_data={
                        "id": str(obligation.id),
                        "title": obligation.title,
                        "purpose_category": obligation.purpose_category,
                        "total_amount": str(obligation.total_amount),
                        "status": obligation.status,
                        "due_date": obligation.due_date.isoformat() if obligation.due_date else None,
                    }
                )

            return obligation

        except HTTPException:
            raise
        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to create obligation: {str(e)}"
            ) from e

    async def create_from_expense_request(
        self,
        expense_request_id: str,
        user: User
    ) -> Obligation:
        """
        Create an obligation from an approved expense request.

        Args:
            expense_request_id: ID of approved expense request
            user: User creating the obligation

        Returns:
            Created obligation
        """
        # Get the expense request
        result = await self.db.execute(
            select(ExpenseRequest).where(ExpenseRequest.id == expense_request_id)
        )
        request = result.scalar_one_or_none()

        if not request:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Expense request not found"
            )

        if request.status != "approved":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Expense request must be approved before creating obligation"
            )

        # Create obligation from request
        data = ObligationCreate(
            case_id=request.case_id,
            source_type="request",
            source_id=expense_request_id,
            purpose_category=request.category,
            title=request.title,
            description=request.description,
            child_ids=request.child_ids,
            total_amount=request.total_amount,
            petitioner_percentage=100 - request.split_percentage,  # Inverse of split
            due_date=request.due_date,
            verification_required=True,
            receipt_required=True,
        )

        return await self.create_obligation(data, user)

    async def _get_obligation(
        self,
        obligation_id: str,
    ) -> Optional[Obligation]:
        """Internal: fetch obligation by ID without access check. Returns None if not found."""
        result = await self.db.execute(
            select(Obligation)
            .options(
                selectinload(Obligation.funding_records),
                selectinload(Obligation.attestation),
                selectinload(Obligation.verification_artifacts),
            )
            .where(Obligation.id == obligation_id)
        )
        return result.scalar_one_or_none()

    async def _lock_obligation(self, obligation_id: str) -> Obligation:
        """Acquire a FOR UPDATE row lock on the obligation and return its
        current state.

        Call after get_obligation() has done the access check. Concurrent
        mutations (e.g., two parents funding at once) serialize on this lock,
        preventing lost updates on amount_funded/amount_verified and duplicate
        status transitions. Status guards MUST be (re-)checked against the
        returned row — the pre-lock snapshot may be stale.

        populate_existing refreshes the identity-mapped instance loaded by
        get_obligation() with the locked row's values.
        """
        result = await self.db.execute(
            select(Obligation)
            .where(Obligation.id == obligation_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        obligation = result.scalar_one_or_none()
        if not obligation:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Obligation not found"
            )
        return obligation

    async def get_obligation(
        self,
        obligation_id: str,
        user: User
    ) -> Obligation:
        """Get an obligation by ID."""
        result = await self.db.execute(
            select(Obligation)
            .options(
                selectinload(Obligation.funding_records),
                selectinload(Obligation.attestation),
                selectinload(Obligation.verification_artifacts),
            )
            .where(Obligation.id == obligation_id)
        )
        obligation = result.scalar_one_or_none()

        if not obligation:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Obligation not found"
            )

        # Verify access - check case_id or family_file_id
        # Family File obligations have family_file_id set and case_id as NULL
        access_id = obligation.case_id or obligation.family_file_id
        if not access_id:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Obligation has no case or family file associated"
            )
        await self._verify_case_access(access_id, user)

        return obligation

    async def list_obligations(
        self,
        case_id: str,
        filters: Optional[ObligationFilters] = None,
        page: int = 1,
        page_size: int = 20,
        user: Optional[User] = None
    ) -> Tuple[list[Obligation], int]:
        """
        List obligations for a case with optional filters.

        Args:
            case_id: The case ID or Family File ID
            filters: Optional filters
            page: Page number
            page_size: Items per page
            user: Optional user for access verification. If None, skips access check
                  (for court professional access where auth is handled by endpoint).

        Returns:
            Tuple of (obligations, total_count)
        """
        # Verify case access if user provided and determine if Family File
        effective_case_id = case_id
        is_family_file = False
        if user is not None:
            access = await self._verify_case_access(case_id, user)
            effective_case_id = access.effective_case_id
            is_family_file = access.is_family_file
        else:
            # For court access, check if this looks like a family file
            # by checking if it exists as a family file
            from app.models.family_file import FamilyFile
            ff_result = await self.db.execute(
                select(FamilyFile).where(FamilyFile.id == case_id)
            )
            is_family_file = ff_result.scalar_one_or_none() is not None

        # Build query - use case_id or family_file_id based on type
        if is_family_file:
            # Check both family_file_id and case_id for backwards compatibility
            # (older obligations may have family file ID stored in case_id before migration)
            query = (
                select(Obligation)
                .options(
                    selectinload(Obligation.funding_records),
                    selectinload(Obligation.attestation),
                )
                .where(or_(
                    Obligation.family_file_id == case_id,
                    Obligation.case_id == case_id
                ))
            )
        else:
            query = (
                select(Obligation)
                .options(
                    selectinload(Obligation.funding_records),
                    selectinload(Obligation.attestation),
                )
                .where(Obligation.case_id == effective_case_id)
            )

        # Apply filters
        if filters:
            if filters.status:
                query = query.where(Obligation.status.in_(filters.status))
            if filters.purpose_category:
                query = query.where(Obligation.purpose_category.in_(filters.purpose_category))
            if filters.agreement_id:
                query = query.where(Obligation.agreement_id == filters.agreement_id)
            if filters.created_by:
                query = query.where(Obligation.created_by == filters.created_by)
            if filters.due_before:
                query = query.where(Obligation.due_date <= filters.due_before)
            if filters.due_after:
                query = query.where(Obligation.due_date >= filters.due_after)
            if filters.is_overdue:
                query = query.where(
                    and_(
                        Obligation.due_date < datetime.utcnow(),
                        Obligation.status.notin_(["completed", "cancelled", "expired"])
                    )
                )
            if filters.min_amount:
                query = query.where(Obligation.total_amount >= filters.min_amount)
            if filters.max_amount:
                query = query.where(Obligation.total_amount <= filters.max_amount)

        # Count total
        count_query = select(func.count()).select_from(query.subquery())
        total_result = await self.db.execute(count_query)
        total = total_result.scalar()

        # Apply pagination
        query = query.order_by(Obligation.created_at.desc())
        query = query.offset((page - 1) * page_size).limit(page_size)

        result = await self.db.execute(query)
        obligations = list(result.scalars().all())

        return obligations, total

    async def update_obligation(
        self,
        obligation_id: str,
        data: ObligationUpdate,
        user: User
    ) -> Obligation:
        """Update an obligation (limited fields)."""
        obligation = await self.get_obligation(obligation_id, user)

        # Only allow updates for open obligations
        if obligation.status not in ["open", "partially_funded"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot update obligation in status: {obligation.status}"
            )

        try:
            if data.due_date is not None:
                obligation.due_date = data.due_date
            if data.notes is not None:
                obligation.notes = data.notes
            if data.receipt_required is not None:
                obligation.receipt_required = data.receipt_required

            await self.db.commit()
            await self.db.refresh(obligation)

            # WS5: Broadcast obligation update via WebSocket
            broadcast_id = obligation.family_file_id or obligation.case_id
            if broadcast_id:
                await realtime_service.broadcast_obligation_updated(
                    family_file_id=broadcast_id,
                    obligation_id=str(obligation.id),
                    obligation_data={
                        "id": str(obligation.id),
                        "title": obligation.title,
                        "status": obligation.status,
                        "due_date": obligation.due_date.isoformat() if obligation.due_date else None,
                        "notes": obligation.notes,
                    }
                )

            return obligation

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to update obligation: {str(e)}"
            ) from e

    async def cancel_obligation(
        self,
        obligation_id: str,
        reason: str,
        user: User
    ) -> Obligation:
        """Cancel an obligation."""
        obligation = await self.get_obligation(obligation_id, user)
        obligation = await self._lock_obligation(obligation_id)

        # Only allow cancellation for open/partially funded obligations
        if obligation.status not in ["open", "partially_funded"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot cancel obligation in status: {obligation.status}"
            )

        try:
            obligation.status = "cancelled"
            obligation.cancelled_at = datetime.utcnow()
            obligation.cancellation_reason = reason

            await self.db.commit()
            await self.db.refresh(obligation)

            # WS5: Broadcast obligation cancellation via WebSocket
            broadcast_id = obligation.family_file_id or obligation.case_id
            if broadcast_id:
                await realtime_service.broadcast_obligation_updated(
                    family_file_id=broadcast_id,
                    obligation_id=str(obligation.id),
                    obligation_data={
                        "id": str(obligation.id),
                        "title": obligation.title,
                        "status": "cancelled",
                        "cancelled_at": obligation.cancelled_at.isoformat() if obligation.cancelled_at else None,
                        "cancellation_reason": reason,
                    }
                )

            return obligation

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to cancel obligation: {str(e)}"
            ) from e

    # ========================================================================
    # Dispute
    # ========================================================================

    async def _notify_other_parent(self, obligation, user, title: str, body: str) -> None:
        try:
            from app.models.family_file import FamilyFile
            from app.services.notification_service import notification_service

            if not obligation.family_file_id:
                return
            fam = (
                await self.db.execute(select(FamilyFile).where(FamilyFile.id == obligation.family_file_id))
            ).scalar_one_or_none()
            if not fam:
                return
            other = fam.parent_b_id if user.id == fam.parent_a_id else fam.parent_a_id
            if other:
                await notification_service.create(
                    db=self.db, user_id=str(other), notification_type="other", title=title,
                    body=body, action_url=f"/payments/{obligation.id}", family_file_id=fam.id,
                )
        except Exception as exc:  # notification is best-effort
            logger.warning("obligation notification failed: %s", exc)

    async def respond_to_obligation(
        self, obligation_id: str, user: User, approve: bool, reason: Optional[str] = None
    ) -> Obligation:
        """The other parent approves (opens for payment) or declines a new expense."""
        obligation = await self.get_obligation(obligation_id, user)
        if obligation.status != "pending_approval":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"This expense is {obligation.status.replace('_', ' ')}, not waiting for approval.",
            )
        if obligation.created_by == user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The other parent approves or declines this expense.",
            )
        if not approve and not (reason or "").strip():
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please give a reason.")
        obligation.status = "open" if approve else "declined"
        note = (reason or "").strip()
        if note:
            # Kept in the record: the decline reason, or an optional note on approval.
            label = "Approved" if approve else "Declined"
            obligation.notes = ((obligation.notes or "") + f"\n{label}: {note}").strip()
        await self.db.commit()
        await self.db.refresh(obligation)
        await self._notify_other_parent(
            obligation, user,
            "Expense approved" if approve else "Expense declined",
            f"\"{obligation.title}\" was {'approved and is ready to pay' if approve else 'declined: ' + note}.",
        )
        return obligation

    async def dispute_obligation(
        self,
        obligation_id: str,
        reason: str,
        user: User
    ) -> Obligation:
        """Dispute an obligation. Either parent can dispute."""
        obligation = await self.get_obligation(obligation_id, user)
        obligation = await self._lock_obligation(obligation_id)

        if obligation.status in ["completed", "cancelled", "expired"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot dispute obligation in status: {obligation.status}"
            )

        if obligation.dispute_status == "disputed":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Obligation is already disputed"
            )

        try:
            obligation.dispute_status = "disputed"
            obligation.dispute_reason = reason
            obligation.disputed_at = datetime.utcnow()
            obligation.disputed_by = str(user.id)

            await self.db.commit()
            await self.db.refresh(obligation)

            # Broadcast dispute via WebSocket
            broadcast_id = obligation.family_file_id or obligation.case_id
            if broadcast_id:
                await realtime_service.broadcast_obligation_updated(
                    family_file_id=broadcast_id,
                    obligation_id=str(obligation.id),
                    obligation_data={
                        "id": str(obligation.id),
                        "title": obligation.title,
                        "status": obligation.status,
                        "dispute_status": "disputed",
                        "disputed_by": str(user.id),
                        "dispute_reason": reason,
                    }
                )

            return obligation

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to dispute obligation: {str(e)}"
            ) from e

    async def resolve_dispute(
        self,
        obligation_id: str,
        user: User
    ) -> Obligation:
        """Resolve a dispute on an obligation."""
        obligation = await self.get_obligation(obligation_id, user)
        obligation = await self._lock_obligation(obligation_id)

        if obligation.dispute_status != "disputed":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Obligation is not currently disputed"
            )

        try:
            obligation.dispute_status = "resolved"

            await self.db.commit()
            await self.db.refresh(obligation)

            broadcast_id = obligation.family_file_id or obligation.case_id
            if broadcast_id:
                await realtime_service.broadcast_obligation_updated(
                    family_file_id=broadcast_id,
                    obligation_id=str(obligation.id),
                    obligation_data={
                        "id": str(obligation.id),
                        "title": obligation.title,
                        "status": obligation.status,
                        "dispute_status": "resolved",
                    }
                )

            return obligation

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to resolve dispute: {str(e)}"
            ) from e

    # ========================================================================
    # Funding
    # ========================================================================

    async def record_funding(
        self,
        obligation_id: str,
        data: FundingCreate,
        user: User
    ) -> ObligationFunding:
        """Record a funding payment from a parent."""
        obligation = await self.get_obligation(obligation_id, user)
        obligation = await self._lock_obligation(obligation_id)

        if obligation.status in ["completed", "cancelled", "expired"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot fund obligation in status: {obligation.status}"
            )

        # Track the pre-transition status so side effects (virtual card
        # issuance) only fire on the actual non-funded -> funded transition.
        prev_status = obligation.status

        # Find user's funding record (locked — serializes concurrent
        # fundings from the same parent)
        result = await self.db.execute(
            select(ObligationFunding).where(
                and_(
                    ObligationFunding.obligation_id == obligation_id,
                    ObligationFunding.parent_id == user.id
                )
            ).with_for_update()
        )
        funding = result.scalar_one_or_none()

        if not funding:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Funding record not found for this user"
            )

        # Money-path hardening: when a Stripe PaymentIntent is supplied, verify
        # it actually succeeded for (at least) this amount before recording, and
        # claim it atomically so the same payment can never fund twice.
        if obligation.status in ("pending_approval", "declined"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This expense hasn't been approved by the other parent yet.",
            )

        pi_id = getattr(data, "stripe_payment_intent_id", None)
        _idem_key = f"cf_pi:{pi_id}" if pi_id else None
        _redis = None
        from app.core.config import settings as _settings
        # Only a PaymentIntent we actually checked with Stripe counts as paid
        # straight away. Anything else is the parent's own word: it's recorded
        # as "reported" and waits for the other parent to confirm.
        stripe_verified = bool(pi_id and _settings.STRIPE_SECRET_KEY)
        if not stripe_verified:
            return await self._record_reported_funding(obligation, funding, data, user)
        if pi_id:
            if _settings.STRIPE_SECRET_KEY:
                try:
                    import asyncio as _asyncio

                    import stripe
                    stripe.api_key = _settings.STRIPE_SECRET_KEY
                    # Sync SDK call: keep it off the event loop.
                    pi = await _asyncio.to_thread(stripe.PaymentIntent.retrieve, pi_id)
                except Exception as e:
                    logger.warning("record_funding: cannot retrieve PaymentIntent %s: %s", pi_id, e)
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Could not verify the payment. Please try again.",
                    )
                if getattr(pi, "status", None) != "succeeded":
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Payment not completed (status: {getattr(pi, 'status', 'unknown')}).",
                    )
                try:
                    expected_cents = int((Decimal(str(data.amount)) * 100).to_integral_value())
                except Exception:
                    expected_cents = 0
                paid_cents = int(getattr(pi, "amount_received", 0) or getattr(pi, "amount", 0) or 0)
                if paid_cents < expected_cents:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Payment amount is less than the funding amount.",
                    )
                # The payment must be for THIS obligation (when tagged) — any
                # other succeeded PaymentIntent must not fund it.
                pi_meta = dict(getattr(pi, "metadata", None) or {})
                tagged = pi_meta.get("obligation_id")
                if tagged and tagged != str(obligation.id):
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="That payment belongs to a different expense.",
                    )
            # Durable check (Redis below is only a fast path and fails open):
            # a PaymentIntent funds at most one obligation share, ever.
            already = (
                await self.db.execute(
                    select(ObligationFunding.id).where(
                        ObligationFunding.stripe_payment_intent_id == pi_id,
                        ObligationFunding.id != funding.id,
                    )
                )
            ).first()
            if already or (funding.stripe_payment_intent_id == pi_id and funding.amount_funded > 0):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="This payment has already been recorded.",
                )
            # Atomic idempotency claim — a PaymentIntent funds at most once.
            try:
                from app.core.redis_client import get_redis
                _redis = await get_redis()
                if _redis is not None:
                    claimed = await _redis.set(_idem_key, "1", ex=7 * 24 * 3600, nx=True)
                    if not claimed:
                        raise HTTPException(
                            status_code=status.HTTP_409_CONFLICT,
                            detail="This payment has already been recorded.",
                        )
            except HTTPException:
                raise
            except Exception:
                _redis = None  # fail-open on cache outage; PI verification still applied

        try:
            # Update funding amount (capped at this parent's share), and move
            # the obligation total by the SAME capped amount — the uncapped
            # increment let one parent mark the whole obligation funded.
            new_funded = funding.amount_funded + data.amount
            if new_funded > funding.amount_required:
                new_funded = funding.amount_required  # Cap at required amount
            applied = new_funded - funding.amount_funded
            if applied <= 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Your share of this expense is already fully paid.",
                )

            funding.amount_funded = new_funded
            funding.stripe_payment_intent_id = data.stripe_payment_intent_id
            funding.payment_method = data.payment_method
            funding.notes = data.notes

            if new_funded >= funding.amount_required:
                funding.is_fully_funded = True
                funding.funded_at = datetime.utcnow()

            # Update obligation total funded
            obligation.amount_funded = min(
                obligation.amount_funded + applied, obligation.total_amount
            )

            # Check if fully funded
            if obligation.amount_funded >= obligation.total_amount:
                obligation.status = "funded"
                obligation.funded_at = datetime.utcnow()
            elif obligation.amount_funded > 0:
                obligation.status = "partially_funded"

            # Create ledger entry
            # Determine if this is a Family File obligation
            is_family_file = obligation.family_file_id is not None
            access_id = obligation.case_id or obligation.family_file_id
            petitioner_id, respondent_id = await self._get_case_participants(
                access_id, is_family_file=is_family_file
            )
            other_parent_id = respondent_id if user.id == petitioner_id else petitioner_id

            # Calculate running balance (simplified - should aggregate from all entries)
            ledger_entry = PaymentLedger(
                case_id=obligation.case_id if not is_family_file else None,
                family_file_id=obligation.family_file_id if is_family_file else None,
                entry_type="payment",
                obligor_id=user.id,
                obligee_id=other_parent_id or user.id,
                # The amount actually applied (capped at this parent's share),
                # not what was typed — the ledger must match the funding rows.
                amount=applied,
                running_balance=Decimal("0"),  # Will be calculated
                obligation_id=obligation.id,
                credit_source="payment",
                description=f"Funding for: {obligation.title}",
                effective_date=datetime.utcnow(),
                confirmation_status="verified",
                payment_method=data.payment_method,
            )
            self.db.add(ledger_entry)

            await self.db.commit()
            await self.db.refresh(funding)

            # WS5: Broadcast payment received via WebSocket
            broadcast_id = obligation.family_file_id or obligation.case_id
            if broadcast_id:
                await realtime_service.broadcast_payment_received(
                    family_file_id=broadcast_id,
                    obligation_id=str(obligation.id),
                    payer_id=user.id,
                    amount=str(data.amount)
                )

                # Also broadcast obligation update with new funding status
                await realtime_service.broadcast_obligation_updated(
                    family_file_id=broadcast_id,
                    obligation_id=str(obligation.id),
                    obligation_data={
                        "id": str(obligation.id),
                        "title": obligation.title,
                        "status": obligation.status,
                        "amount_funded": str(obligation.amount_funded),
                        "total_amount": str(obligation.total_amount),
                    }
                )

            # Wave 4-Alt: when an obligation transitions to fully-funded, attempt
            # to auto-issue a virtual card. Non-fatal if Issuing is not yet
            # configured — the obligation still goes to `funded` and can be
            # retried via an admin endpoint once the account is approved.
            if obligation.status == "funded" and prev_status != "funded":
                try:
                    await issue_virtual_card_on_funding(self.db, str(obligation.id))
                except Exception as issuing_exc:  # pragma: no cover — best-effort
                    logger.warning(
                        "issue_virtual_card_on_funding failed for obligation=%s: %s",
                        obligation.id, issuing_exc,
                    )

            return funding

        except HTTPException:
            raise
        except Exception as e:
            await self.db.rollback()
            # Release the idempotency claim so a legitimate retry isn't blocked.
            if _idem_key and _redis is not None:
                try:
                    await _redis.delete(_idem_key)
                except Exception:
                    pass
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to record funding: {str(e)}"
            ) from e

    # ------------------------------------------------------------------
    # Self-reported payments: "Reported by <parent>", pending confirmation
    # ------------------------------------------------------------------

    async def _pending_reported_total(self, obligation_id: str, parent_id: str) -> Decimal:
        total = (
            await self.db.execute(
                select(func.coalesce(func.sum(PaymentLedger.amount), 0)).where(
                    PaymentLedger.obligation_id == obligation_id,
                    PaymentLedger.obligor_id == parent_id,
                    PaymentLedger.confirmation_status == "pending_confirmation",
                )
            )
        ).scalar()
        return Decimal(str(total or 0))

    async def _record_reported_funding(
        self, obligation: Obligation, funding: ObligationFunding, data: FundingCreate, user: User
    ) -> ObligationFunding:
        """Record money a parent SAYS they paid (cash, Venmo, check...).

        Nothing is counted as paid yet: a ledger row is written with
        ``confirmation_status="pending_confirmation"`` and the other parent
        is asked to confirm or dispute it.
        """
        pending = await self._pending_reported_total(obligation.id, user.id)
        room = funding.amount_required - funding.amount_funded - pending
        amount = min(Decimal(str(data.amount)), room)
        if amount <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Your share of this expense is already fully paid."
                    if pending <= 0
                    else "You've already reported your full share; it's waiting for the other parent to confirm."
                ),
            )
        is_family_file = obligation.family_file_id is not None
        access_id = obligation.case_id or obligation.family_file_id
        petitioner_id, respondent_id = await self._get_case_participants(
            access_id, is_family_file=is_family_file
        )
        other_parent_id = respondent_id if user.id == petitioner_id else petitioner_id
        entry = PaymentLedger(
            case_id=obligation.case_id if not is_family_file else None,
            family_file_id=obligation.family_file_id if is_family_file else None,
            entry_type="payment",
            obligor_id=user.id,
            obligee_id=other_parent_id or user.id,
            amount=amount,
            running_balance=Decimal("0"),
            obligation_id=obligation.id,
            credit_source="payment",
            description=f"Reported payment for: {obligation.title}",
            effective_date=datetime.utcnow(),
            confirmation_status="pending_confirmation",
            reported_by=user.id,
            payment_method=data.payment_method,
        )
        if data.notes:
            entry.description = f"{entry.description} ({data.notes[:200]})"[:300]
        self.db.add(entry)
        await self.db.commit()
        await self.db.refresh(funding)
        await self.db.refresh(entry)
        await self._notify_reported_payment(entry, user, obligation)
        funding.reported_entry = entry  # transient, for the endpoint response
        return funding

    async def _family_for_entry(self, entry: PaymentLedger) -> Optional[FamilyFile]:
        if not entry.family_file_id:
            return None
        return (
            await self.db.execute(select(FamilyFile).where(FamilyFile.id == entry.family_file_id))
        ).scalar_one_or_none()

    async def _notify_reported_payment(
        self, entry: PaymentLedger, user: User, obligation: Optional[Obligation]
    ) -> None:
        """In-app + email (NotificationService) to the parent who must confirm."""
        try:
            from app.services.notification_service import notification_service

            other = entry.obligee_id
            if not other or other == user.id:
                return
            name = (user.first_name or "The other parent").strip()
            what = f"\"{obligation.title}\"" if obligation else "a prepayment credit"
            action = f"/payments/{obligation.id}" if obligation else (
                f"/payments/ledger?case_id={entry.family_file_id or entry.case_id}"
            )
            await notification_service.create(
                db=self.db, user_id=str(other), notification_type="other",
                title=f"{name} reported a ${entry.amount} payment",
                body=(
                    f"{name} says they paid ${entry.amount} toward {what}. "
                    "Please confirm it if you received it, or dispute it with a note."
                ),
                action_url=action, family_file_id=entry.family_file_id,
                metadata={"category": "payments", "ledger_entry_id": entry.id,
                          "cta_text": "Review payment"},
            )
        except Exception as exc:  # best-effort
            logger.warning("reported-payment notification failed: %s", exc)

    async def _load_reported_entry(self, entry_id: str, user: User) -> PaymentLedger:
        entry = (
            await self.db.execute(
                select(PaymentLedger).where(PaymentLedger.id == entry_id).with_for_update()
            )
        ).scalar_one_or_none()
        if not entry:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")
        # Membership of the family (or case) the entry belongs to.
        await self._verify_case_access(entry.family_file_id or entry.case_id, user)
        if not entry.confirmation_status or entry.confirmation_status == "verified":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This payment doesn't need confirmation.",
            )
        return entry

    async def confirm_reported_payment(self, entry_id: str, user: User) -> PaymentLedger:
        """The OTHER parent confirms a reported payment; only then it counts."""
        entry = await self._load_reported_entry(entry_id, user)
        if entry.reported_by == user.id or entry.obligor_id == user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The other parent confirms a payment you reported.",
            )
        if entry.confirmation_status not in ("pending_confirmation", "disputed"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"This payment is {entry.confirmation_status.replace('_', ' ')}.",
            )
        obligation = None
        if entry.obligation_id:
            obligation = await self._lock_obligation(entry.obligation_id)
            if obligation.status in ("cancelled", "expired"):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"This expense is {obligation.status}.",
                )
            funding = (
                await self.db.execute(
                    select(ObligationFunding).where(
                        ObligationFunding.obligation_id == obligation.id,
                        ObligationFunding.parent_id == entry.obligor_id,
                    ).with_for_update()
                )
            ).scalar_one_or_none()
            if funding is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Funding record not found")
            prev_status = obligation.status
            applied = min(entry.amount, funding.amount_required - funding.amount_funded)
            if applied <= 0:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="That parent's share is already fully paid.",
                )
            entry.amount = applied  # the ledger must match the funding rows
            funding.amount_funded = funding.amount_funded + applied
            if entry.payment_method:
                funding.payment_method = entry.payment_method
            if funding.amount_funded >= funding.amount_required:
                funding.is_fully_funded = True
                funding.funded_at = datetime.utcnow()
            obligation.amount_funded = min(obligation.amount_funded + applied, obligation.total_amount)
            if obligation.amount_funded >= obligation.total_amount:
                obligation.status = "funded"
                obligation.funded_at = datetime.utcnow()
            elif obligation.amount_funded > 0 and obligation.status in ("open", "partially_funded"):
                obligation.status = "partially_funded"
        if entry.credit_source == "prepayment":
            entry.fifo_remaining = entry.amount
        entry.confirmation_status = "confirmed"
        entry.confirmed_by = user.id
        entry.confirmed_at = datetime.utcnow()
        await self.db.commit()
        await self.db.refresh(entry)
        if obligation is not None:
            await self.db.refresh(obligation)
            broadcast_id = obligation.family_file_id or obligation.case_id
            if broadcast_id:
                try:
                    await realtime_service.broadcast_obligation_updated(
                        family_file_id=broadcast_id, obligation_id=str(obligation.id),
                        obligation_data={"id": str(obligation.id), "status": obligation.status,
                                         "amount_funded": str(obligation.amount_funded),
                                         "total_amount": str(obligation.total_amount)},
                    )
                except Exception:  # pragma: no cover - best effort
                    pass
            if obligation.status == "funded" and prev_status != "funded":
                try:
                    await issue_virtual_card_on_funding(self.db, str(obligation.id))
                except Exception as issuing_exc:  # pragma: no cover
                    logger.warning("issue_virtual_card_on_funding failed: %s", issuing_exc)
        await self._notify_reporter(entry, user, "confirmed", None)
        return entry

    async def dispute_reported_payment(self, entry_id: str, user: User, note: str) -> PaymentLedger:
        """The OTHER parent says the reported money never arrived (with a note)."""
        note = (note or "").strip()
        if not note:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please add a note.")
        entry = await self._load_reported_entry(entry_id, user)
        if entry.reported_by == user.id or entry.obligor_id == user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The other parent disputes a payment you reported.",
            )
        if entry.confirmation_status != "pending_confirmation":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"This payment is {entry.confirmation_status.replace('_', ' ')}.",
            )
        entry.confirmation_status = "disputed"
        entry.disputed_by = user.id
        entry.disputed_at = datetime.utcnow()
        entry.dispute_note = note[:1000]
        await self.db.commit()
        await self.db.refresh(entry)
        await self._notify_reporter(entry, user, "disputed", note)
        return entry

    async def withdraw_reported_payment(self, entry_id: str, user: User) -> PaymentLedger:
        """The reporter takes back a report before it's confirmed."""
        entry = await self._load_reported_entry(entry_id, user)
        if entry.reported_by != user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the parent who reported this payment can withdraw it.",
            )
        if entry.confirmation_status not in ("pending_confirmation", "disputed"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"This payment is {entry.confirmation_status.replace('_', ' ')} and can't be withdrawn.",
            )
        entry.confirmation_status = "withdrawn"
        entry.withdrawn_at = datetime.utcnow()
        if entry.credit_source == "prepayment":
            entry.fifo_remaining = Decimal("0")
        await self.db.commit()
        await self.db.refresh(entry)
        return entry

    async def _notify_reporter(self, entry: PaymentLedger, user: User, outcome: str, note: Optional[str]) -> None:
        try:
            from app.services.notification_service import notification_service

            if not entry.reported_by:
                return
            name = (user.first_name or "The other parent").strip()
            body = f"{name} {outcome} the ${entry.amount} payment you reported."
            if note:
                body += f" Note: {note[:300]}"
            action = f"/payments/{entry.obligation_id}" if entry.obligation_id else (
                f"/payments/ledger?case_id={entry.family_file_id or entry.case_id}"
            )
            await notification_service.create(
                db=self.db, user_id=str(entry.reported_by), notification_type="other",
                title=f"Payment {outcome}", body=body, action_url=action,
                family_file_id=entry.family_file_id,
                metadata={"category": "payments", "ledger_entry_id": entry.id},
            )
        except Exception as exc:  # best-effort
            logger.warning("reported-payment outcome notification failed: %s", exc)

    async def get_funding_status(
        self,
        obligation_id: str,
        user: User
    ) -> dict:
        """Get funding status for an obligation."""
        obligation = await self.get_obligation(obligation_id, user)

        # Determine if this is a Family File obligation
        is_family_file = obligation.family_file_id is not None
        access_id = obligation.case_id or obligation.family_file_id
        petitioner_id, respondent_id = await self._get_case_participants(
            access_id, is_family_file=is_family_file
        )

        petitioner_funding = None
        respondent_funding = None

        for funding in obligation.funding_records:
            if funding.parent_id == petitioner_id:
                petitioner_funding = funding
            elif funding.parent_id == respondent_id:
                respondent_funding = funding

        return {
            "obligation_id": obligation.id,
            "total_amount": obligation.total_amount,
            "amount_funded": obligation.amount_funded,
            "funding_percentage": obligation.funding_percentage,
            "is_fully_funded": obligation.is_fully_funded,
            "petitioner_funding": petitioner_funding,
            "respondent_funding": respondent_funding,
        }

    # ========================================================================
    # Attestation
    # ========================================================================

    async def create_attestation(
        self,
        obligation_id: str,
        data: AttestationCreate,
        user: User,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None
    ) -> Attestation:
        """Create an attestation for an obligation."""
        obligation = await self.get_obligation(obligation_id, user)

        # Check if attestation already exists
        if obligation.attestation:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Attestation already exists for this obligation"
            )

        try:
            attestation = Attestation(
                obligation_id=obligation_id,
                attesting_parent_id=user.id,
                attestation_text=data.attestation_text,
                purpose_declaration=data.purpose_declaration,
                receipt_commitment=data.receipt_commitment,
                purpose_commitment=data.purpose_commitment,
                legal_acknowledgment=data.legal_acknowledgment,
                ip_address=ip_address,
                user_agent=user_agent,
                attested_at=datetime.utcnow(),
            )
            self.db.add(attestation)

            await self.db.commit()
            await self.db.refresh(attestation)
            return attestation

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to create attestation: {str(e)}"
            ) from e

    async def get_attestation(
        self,
        obligation_id: str,
        user: User
    ) -> Optional[Attestation]:
        """Get attestation for an obligation."""
        obligation = await self.get_obligation(obligation_id, user)
        return obligation.attestation

    # ========================================================================
    # Verification
    # ========================================================================

    async def record_verification(
        self,
        obligation_id: str,
        data: VerificationCreate,
        user: User
    ) -> VerificationArtifact:
        """Record a verification artifact."""
        obligation = await self.get_obligation(obligation_id, user)
        obligation = await self._lock_obligation(obligation_id)

        if obligation.status not in ["funded", "pending_verification"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot verify obligation in status: {obligation.status}"
            )

        try:
            artifact = VerificationArtifact(
                obligation_id=obligation_id,
                artifact_type=data.artifact_type,
                stripe_transaction_id=data.stripe_transaction_id,
                vendor_name=data.vendor_name,
                vendor_mcc=data.vendor_mcc,
                transaction_date=data.transaction_date,
                amount_verified=data.amount_verified,
                verified_by=user.id,
                verification_method="manual",
                verification_notes=data.verification_notes,
                verified_at=datetime.utcnow(),
            )
            self.db.add(artifact)

            # Update obligation
            obligation.amount_verified += data.amount_verified
            if obligation.status == "funded":
                obligation.status = "pending_verification"

            if obligation.amount_verified >= obligation.total_amount:
                obligation.status = "verified"
                obligation.verified_at = datetime.utcnow()

            await self.db.commit()
            await self.db.refresh(artifact)
            return artifact

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to record verification: {str(e)}"
            ) from e

    async def upload_receipt(
        self,
        obligation_id: str,
        receipt_url: str,
        receipt_file_name: str,
        receipt_file_type: str,
        amount: Decimal,
        vendor_name: Optional[str],
        user: User
    ) -> VerificationArtifact:
        """Upload a receipt as verification."""
        obligation = await self.get_obligation(obligation_id, user)
        obligation = await self._lock_obligation(obligation_id)

        try:
            artifact = VerificationArtifact(
                obligation_id=obligation_id,
                artifact_type="receipt",
                vendor_name=vendor_name,
                amount_verified=amount,
                receipt_url=receipt_url,
                receipt_file_name=receipt_file_name,
                receipt_file_type=receipt_file_type,
                verified_by=user.id,
                verification_method="manual",
                verified_at=datetime.utcnow(),
            )
            self.db.add(artifact)

            # Update obligation
            obligation.amount_verified += amount
            if obligation.amount_verified >= obligation.total_amount:
                obligation.status = "verified"
                obligation.verified_at = datetime.utcnow()

            await self.db.commit()
            await self.db.refresh(artifact)
            return artifact

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to upload receipt: {str(e)}"
            ) from e

    async def complete_obligation(
        self,
        obligation_id: str,
        user: User
    ) -> Obligation:
        """Mark an obligation as completed."""
        obligation = await self.get_obligation(obligation_id, user)
        obligation = await self._lock_obligation(obligation_id)

        if obligation.status not in ["verified", "funded"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot complete obligation in status: {obligation.status}"
            )

        # If verification required, check it's verified
        if obligation.verification_required and obligation.status != "verified":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Obligation requires verification before completion"
            )

        try:
            obligation.status = "completed"
            obligation.completed_at = datetime.utcnow()

            await self.db.commit()
            await self.db.refresh(obligation)

            # WS5: Broadcast obligation completion via WebSocket
            broadcast_id = obligation.family_file_id or obligation.case_id
            if broadcast_id:
                await realtime_service.broadcast_obligation_updated(
                    family_file_id=broadcast_id,
                    obligation_id=str(obligation.id),
                    obligation_data={
                        "id": str(obligation.id),
                        "title": obligation.title,
                        "status": "completed",
                        "completed_at": obligation.completed_at.isoformat() if obligation.completed_at else None,
                    }
                )

            return obligation

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to complete obligation: {str(e)}"
            ) from e

    # ========================================================================
    # Analytics
    # ========================================================================

    async def get_obligation_metrics(
        self,
        case_id: str,
        user: Optional[User] = None
    ) -> ObligationMetrics:
        """Get obligation metrics for a case.

        Args:
            case_id: The case ID or Family File ID
            user: Optional user for access verification. If None, skips access check
                  (for court professional access where auth is handled by endpoint).
        """
        effective_case_id = case_id
        is_family_file = False
        if user is not None:
            access = await self._verify_case_access(case_id, user)
            effective_case_id = access.effective_case_id
            is_family_file = access.is_family_file
        else:
            # For court access, check if this is a family file
            from app.models.family_file import FamilyFile
            ff_result = await self.db.execute(
                select(FamilyFile).where(FamilyFile.id == case_id)
            )
            is_family_file = ff_result.scalar_one_or_none() is not None

        # Build query filter based on case_id or family_file_id
        if is_family_file:
            # Check both for backwards compatibility with older data
            id_filter = or_(
                Obligation.family_file_id == case_id,
                Obligation.case_id == case_id
            )
        else:
            id_filter = Obligation.case_id == effective_case_id

        result = await self.db.execute(
            select(
                Obligation.status,
                func.count(Obligation.id).label("count")
            )
            .where(id_filter)
            .group_by(Obligation.status)
        )
        counts = {row[0]: row[1] for row in result.all()}

        # Count overdue
        overdue_result = await self.db.execute(
            select(func.count(Obligation.id))
            .where(
                and_(
                    id_filter,
                    Obligation.due_date < datetime.utcnow(),
                    Obligation.status.notin_(["completed", "cancelled", "expired"])
                )
            )
        )
        overdue = overdue_result.scalar() or 0

        return ObligationMetrics(
            total_open=counts.get("open", 0),
            total_pending_funding=counts.get("partially_funded", 0),
            total_funded=counts.get("funded", 0),
            total_verified=counts.get("verified", 0),
            total_completed=counts.get("completed", 0),
            total_overdue=overdue,
            total_cancelled=counts.get("cancelled", 0),
        )

    async def get_balance_summary(
        self,
        case_id: str,
        user: Optional[User] = None
    ) -> BalanceSummary:
        """Get balance summary for a case.

        Args:
            case_id: The case ID or Family File ID
            user: Optional user for access verification. If None, skips access check
                  (for court professional access where auth is handled by endpoint).
        """
        effective_case_id = case_id
        is_family_file = False
        if user is not None:
            access = await self._verify_case_access(case_id, user)
            effective_case_id = access.effective_case_id
            is_family_file = access.is_family_file
        else:
            # For court access, check if this is a family file
            from app.models.family_file import FamilyFile
            ff_result = await self.db.execute(
                select(FamilyFile).where(FamilyFile.id == case_id)
            )
            is_family_file = ff_result.scalar_one_or_none() is not None

        petitioner_id, respondent_id = await self._get_case_participants(
            case_id, is_family_file=is_family_file
        )

        # Build obligation filter based on case_id or family_file_id
        if is_family_file:
            obligation_filter = Obligation.family_file_id == case_id
        else:
            obligation_filter = Obligation.case_id == effective_case_id

        # Calculate balances from ledger - use correct column based on type
        if is_family_file:
            ledger_filter = PaymentLedger.family_file_id == case_id
        else:
            ledger_filter = PaymentLedger.case_id == effective_case_id

        result = await self.db.execute(
            select(
                PaymentLedger.obligor_id,
                func.sum(PaymentLedger.amount).label("total")
            )
            .where(ledger_filter, _counted_ledger_clause())
            .group_by(PaymentLedger.obligor_id)
        )
        totals = {row[0]: row[1] for row in result.all()}

        petitioner_paid = totals.get(petitioner_id, Decimal("0"))
        respondent_paid = totals.get(respondent_id, Decimal("0"))

        # Calculate what each party owes from ALL obligations (not just open ones)
        # We need total obligation amounts to calculate accurate balances
        all_obligations_result = await self.db.execute(
            select(
                func.sum(Obligation.petitioner_share).label("petitioner_total"),
                func.sum(Obligation.respondent_share).label("respondent_total")
            )
            .where(
                and_(
                    obligation_filter,
                    Obligation.status.notin_(_NOT_OWED_STATUSES)  # Include completed
                )
            )
        )
        all_shares_row = all_obligations_result.one_or_none()

        petitioner_total_owed = Decimal(str(all_shares_row.petitioner_total or 0)) if all_shares_row else Decimal("0")
        respondent_total_owed = Decimal(str(all_shares_row.respondent_total or 0)) if all_shares_row else Decimal("0")

        # Calculate balance = total_owed - total_paid
        # Positive = they still owe money
        # Negative = they overpaid (are owed money back)
        petitioner_balance = petitioner_total_owed - petitioner_paid
        respondent_balance = respondent_total_owed - respondent_paid

        # Calculate what each party CURRENTLY owes from OPEN obligations only
        # The Obligation model has petitioner_share and respondent_share fields
        open_obligations_result = await self.db.execute(
            select(
                func.sum(Obligation.petitioner_share).label("petitioner_total"),
                func.sum(Obligation.respondent_share).label("respondent_total")
            )
            .where(
                and_(
                    obligation_filter,
                    Obligation.status.notin_(("completed",) + _NOT_OWED_STATUSES)
                )
            )
        )
        shares_row = open_obligations_result.one_or_none()

        petitioner_owes = Decimal(str(shares_row.petitioner_total or 0)) if shares_row else Decimal("0")
        respondent_owes = Decimal(str(shares_row.respondent_total or 0)) if shares_row else Decimal("0")

        # Subtract what each party has already funded via ObligationFunding
        if petitioner_id:
            pet_funded = await self.db.execute(
                select(func.sum(ObligationFunding.amount_funded))
                .join(Obligation, ObligationFunding.obligation_id == Obligation.id)
                .where(
                    and_(
                        obligation_filter,
                        ObligationFunding.parent_id == petitioner_id,
                        Obligation.status.notin_(("completed",) + _NOT_OWED_STATUSES)
                    )
                )
            )
            petitioner_funded = pet_funded.scalar() or Decimal("0")
            petitioner_owes = max(Decimal("0"), petitioner_owes - petitioner_funded)

        if respondent_id:
            resp_funded = await self.db.execute(
                select(func.sum(ObligationFunding.amount_funded))
                .join(Obligation, ObligationFunding.obligation_id == Obligation.id)
                .where(
                    and_(
                        obligation_filter,
                        ObligationFunding.parent_id == respondent_id,
                        Obligation.status.notin_(("completed",) + _NOT_OWED_STATUSES)
                    )
                )
            )
            respondent_funded = resp_funded.scalar() or Decimal("0")
            respondent_owes = max(Decimal("0"), respondent_owes - respondent_funded)

        # Get obligation counts (pass original case_id since it handles conversion)
        metrics = await self.get_obligation_metrics(case_id, user)

        # Get totals this month
        month_start = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        month_result = await self.db.execute(
            select(func.sum(Obligation.total_amount))
            .where(
                and_(
                    obligation_filter,
                    Obligation.created_at >= month_start
                )
            )
        )
        total_this_month = month_result.scalar() or Decimal("0")

        # Get overdue total
        overdue_result = await self.db.execute(
            select(func.sum(Obligation.total_amount - Obligation.amount_funded))
            .where(
                and_(
                    obligation_filter,
                    Obligation.due_date < datetime.utcnow(),
                    Obligation.status.notin_(("completed",) + _NOT_OWED_STATUSES)
                )
            )
        )
        total_overdue = overdue_result.scalar() or Decimal("0")

        return BalanceSummary(
            case_id=effective_case_id,
            petitioner_id=petitioner_id or "",
            respondent_id=respondent_id or "",
            petitioner_balance=petitioner_balance,  # Fixed: now shows owed - paid
            respondent_balance=respondent_balance,  # Fixed: now shows owed - paid
            petitioner_owes_respondent=petitioner_owes,
            respondent_owes_petitioner=respondent_owes,
            net_balance=petitioner_balance - respondent_balance,  # Fixed: positive = petitioner owes more
            total_obligations_open=metrics.total_open,
            total_obligations_funded=metrics.total_funded,
            total_obligations_completed=metrics.total_completed,
            total_this_month=total_this_month,
            total_overdue=total_overdue,
        )

    # =========================================================================
    # Recurring Obligation Methods
    # =========================================================================

    async def regenerate_recurring_instances(
        self,
        template_obligation_id: str,
        current_user: User,
        months_ahead: int = 3
    ) -> int:
        """
        Generate additional instances for a recurring obligation template.

        Skips dates that already have instances to prevent duplicates.

        Args:
            template_obligation_id: Template obligation ID
            current_user: Current user for access check
            months_ahead: Number of months to generate (1-12)

        Returns:
            Number of new instances created

        Raises:
            HTTPException: If not a valid template or no access
        """
        # Get template
        template = await self._get_obligation(template_obligation_id)
        if not template:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Obligation not found"
            )

        # Verify it's a recurring template
        if not template.is_recurring or template.status != "template":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Not a recurring obligation template"
            )

        # Check access
        access = await check_case_or_family_file_access(
            self.db,
            case_id=template.case_id,
            family_file_id=template.family_file_id,
            user=current_user
        )
        if not access.has_access:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied"
            )

        # Get family file for parent IDs
        family_file = None
        if template.family_file_id:
            result = await self.db.execute(
                select(FamilyFile).where(FamilyFile.id == template.family_file_id)
            )
            family_file = result.scalar_one_or_none()

        if not family_file:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No family file associated with obligation"
            )

        # Determine payer from template
        if template.petitioner_percentage == 100:
            payer_id = family_file.parent_a_id
        elif template.petitioner_percentage == 0:
            payer_id = family_file.parent_b_id
        else:
            # Split obligation - both parents pay
            payer_id = None

        # Get existing instance due dates to avoid duplicates
        existing_dates_result = await self.db.execute(
            select(Obligation.due_date).where(
                Obligation.parent_obligation_id == template.id,
                Obligation.due_date.isnot(None)
            )
        )
        existing_dates = {row[0].date() for row in existing_dates_result.fetchall()}

        # Generate new dates
        now = datetime.utcnow()
        end_date = now + relativedelta(months=months_ahead)
        dates = self._get_recurrence_dates(
            recurrence_rule=template.recurrence_rule,
            start_date=now,
            end_date=end_date
        )

        # Create instances for new dates only
        count = 0
        for due_date in dates:
            if due_date.date() in existing_dates:
                continue  # Skip existing

            instance = Obligation(
                id=str(uuid.uuid4()),
                case_id=template.case_id,
                family_file_id=template.family_file_id,
                agreement_id=template.agreement_id,
                parent_obligation_id=template.id,
                source_type="agreement",
                source_id=template.source_id,
                purpose_category=template.purpose_category,
                title=f"Child Support - {due_date.strftime('%B %Y')}",
                description=template.description,
                child_ids=template.child_ids,
                total_amount=template.total_amount,
                petitioner_share=template.petitioner_share,
                respondent_share=template.respondent_share,
                petitioner_percentage=template.petitioner_percentage,
                split_from_agreement=True,
                due_date=due_date,
                status="open",
                is_recurring=False,
                verification_required=False,
                receipt_required=False,
                created_by=str(current_user.id),
            )
            self.db.add(instance)
            await self.db.flush()

            # Create funding record(s)
            if payer_id:
                # Single payer
                funding = ObligationFunding(
                    id=str(uuid.uuid4()),
                    obligation_id=instance.id,
                    parent_id=payer_id,
                    amount_required=template.total_amount,
                    amount_funded=Decimal("0"),
                )
                self.db.add(funding)
            else:
                # Split funding
                if template.petitioner_share > 0 and family_file.parent_a_id:
                    self.db.add(ObligationFunding(
                        id=str(uuid.uuid4()),
                        obligation_id=instance.id,
                        parent_id=family_file.parent_a_id,
                        amount_required=template.petitioner_share,
                        amount_funded=Decimal("0"),
                    ))
                if template.respondent_share > 0 and family_file.parent_b_id:
                    self.db.add(ObligationFunding(
                        id=str(uuid.uuid4()),
                        obligation_id=instance.id,
                        parent_id=family_file.parent_b_id,
                        amount_required=template.respondent_share,
                        amount_funded=Decimal("0"),
                    ))

            count += 1

        await self.db.commit()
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

        if not recurrence_rule:
            return dates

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


    # ========================================================================
    # Receipt Review
    # ========================================================================

    async def review_receipt(
        self,
        artifact_id: str,
        review_status: str,
        review_notes: Optional[str],
        user: User
    ) -> VerificationArtifact:
        """
        Review a receipt as the co-parent (acknowledge or dispute).

        Args:
            artifact_id: Verification artifact ID
            review_status: "acknowledged" or "disputed"
            review_notes: Notes about the review
            user: Reviewing user (must be the OTHER parent, not uploader)

        Returns:
            Updated VerificationArtifact

        Raises:
            HTTPException: If review fails
        """
        # Get the artifact
        result = await self.db.execute(
            select(VerificationArtifact)
            .options(selectinload(VerificationArtifact.obligation))
            .where(VerificationArtifact.id == artifact_id)
        )
        artifact = result.scalar_one_or_none()
        if not artifact:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Verification artifact not found"
            )

        # Verify the reviewer is NOT the uploader
        if artifact.verified_by and str(artifact.verified_by) == str(user.id):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot review your own receipt"
            )

        # Verify case access
        obligation = artifact.obligation
        if obligation:
            case_id = obligation.family_file_id or obligation.case_id
            if case_id:
                await self._verify_case_access(case_id, user)

        try:
            artifact.reviewed_by = str(user.id)
            artifact.review_status = review_status
            artifact.reviewed_at = datetime.utcnow()
            artifact.review_notes = review_notes

            # If disputed, also update the obligation's dispute status
            if review_status == "disputed" and obligation:
                obligation.dispute_status = "disputed"
                obligation.dispute_reason = f"Receipt disputed: {review_notes}"
                obligation.disputed_at = datetime.utcnow()
                obligation.disputed_by = str(user.id)

            await self.db.commit()
            await self.db.refresh(artifact)

            # Broadcast via WebSocket
            if obligation:
                broadcast_id = obligation.family_file_id or obligation.case_id
                if broadcast_id:
                    await realtime_service.broadcast_obligation_updated(
                        family_file_id=broadcast_id,
                        obligation_id=str(obligation.id),
                        obligation_data={
                            "id": str(obligation.id),
                            "title": obligation.title,
                            "receipt_review": {
                                "artifact_id": str(artifact.id),
                                "review_status": review_status,
                                "reviewed_by": str(user.id),
                            }
                        }
                    )

            return artifact

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to review receipt: {str(e)}"
            ) from e

    # ========================================================================
    # Category Spending Analytics
    # ========================================================================

    async def get_category_spending_summary(
        self,
        case_id: str,
        user: User,
        period_start: Optional[datetime] = None,
        period_end: Optional[datetime] = None,
    ):
        """
        Get per-category spending summary.

        Returns totals per category with petitioner/respondent breakdown.
        """
        access = await self._verify_case_access(case_id, user)

        if access.is_family_file:
            obligation_filter = or_(
                Obligation.family_file_id == case_id,
                Obligation.case_id == case_id
            )
        else:
            obligation_filter = Obligation.case_id == access.effective_case_id

        # Build date filter
        filters = [
            obligation_filter,
            Obligation.status.notin_(["cancelled", "expired", "template"])
        ]
        if period_start:
            filters.append(Obligation.created_at >= period_start)
        if period_end:
            filters.append(Obligation.created_at <= period_end)

        result = await self.db.execute(
            select(
                Obligation.purpose_category,
                func.sum(Obligation.total_amount).label("total_amount"),
                func.sum(Obligation.petitioner_share).label("petitioner_amount"),
                func.sum(Obligation.respondent_share).label("respondent_amount"),
                func.count(Obligation.id).label("count"),
            )
            .where(and_(*filters))
            .group_by(Obligation.purpose_category)
            .order_by(func.sum(Obligation.total_amount).desc())
        )
        rows = result.all()

        from app.schemas.clearfund import CategorySpending, CategorySpendingSummary

        categories = []
        grand_total = Decimal("0")
        for row in rows:
            total = Decimal(str(row.total_amount or 0))
            grand_total += total
            categories.append(CategorySpending(
                category=row.purpose_category,
                total_amount=total,
                petitioner_amount=Decimal(str(row.petitioner_amount or 0)),
                respondent_amount=Decimal(str(row.respondent_amount or 0)),
                obligation_count=row.count,
            ))

        return CategorySpendingSummary(
            case_id=case_id,
            period_start=period_start,
            period_end=period_end,
            categories=categories,
            total_amount=grand_total,
        )

    async def get_monthly_totals(
        self,
        case_id: str,
        user: User,
        months: int = 6
    ) -> list:
        """
        Get monthly spending totals with category breakdown.

        Args:
            case_id: Case or Family File ID
            user: Current user
            months: Number of months to look back

        Returns:
            List of MonthlyTotals
        """
        access = await self._verify_case_access(case_id, user)

        if access.is_family_file:
            obligation_filter = or_(
                Obligation.family_file_id == case_id,
                Obligation.case_id == case_id
            )
        else:
            obligation_filter = Obligation.case_id == access.effective_case_id

        # Calculate start date
        now = datetime.utcnow()
        start_date = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        start_date = start_date - relativedelta(months=months - 1)

        result = await self.db.execute(
            select(
                func.date_trunc('month', Obligation.created_at).label("month"),
                Obligation.purpose_category,
                func.sum(Obligation.total_amount).label("total_amount"),
            )
            .where(
                and_(
                    obligation_filter,
                    Obligation.created_at >= start_date,
                    Obligation.status.notin_(["cancelled", "expired", "template"])
                )
            )
            .group_by(
                func.date_trunc('month', Obligation.created_at),
                Obligation.purpose_category
            )
            .order_by(func.date_trunc('month', Obligation.created_at))
        )
        rows = result.all()

        from app.schemas.clearfund import MonthlyTotals

        # Aggregate by month
        month_data: dict = {}
        for row in rows:
            month_key = row.month.strftime("%Y-%m") if row.month else "unknown"
            if month_key not in month_data:
                month_data[month_key] = {"total": Decimal("0"), "by_category": {}}
            amount = Decimal(str(row.total_amount or 0))
            month_data[month_key]["total"] += amount
            month_data[month_key]["by_category"][row.purpose_category] = amount

        return [
            MonthlyTotals(
                month=month,
                total_amount=data["total"],
                by_category=data["by_category"],
            )
            for month, data in sorted(month_data.items())
        ]

    async def get_category_splits(
        self,
        family_file_id: str,
        user: User
    ):
        """
        Get per-category split ratios for a family file.

        Returns the split configuration for the expense creation form.
        """
        await self._verify_case_access(family_file_id, user)

        result = await self.db.execute(
            select(FamilyFile).where(FamilyFile.id == family_file_id)
        )
        family_file = result.scalar_one_or_none()
        if not family_file:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Family file not found"
            )

        from app.schemas.clearfund import CategorySplitsResponse

        # Determine global split ratio string
        global_ratio = None
        if family_file.agreement_split_parent_a_percentage is not None:
            pct_a = family_file.agreement_split_parent_a_percentage
            pct_b = 100 - pct_a
            global_ratio = f"{pct_a}/{pct_b}"

        return CategorySplitsResponse(
            family_file_id=family_file_id,
            split_locked=bool(family_file.agreement_split_locked),
            global_split_ratio=global_ratio,
            global_parent_a_percentage=family_file.agreement_split_parent_a_percentage,
            category_splits=family_file.agreement_category_splits or {},
            source_agreement_id=None,  # Agreement ID not tracked on family_file; splits are stored directly
        )


class LedgerService:
    """Service for FIFO ledger management."""

    def __init__(self, db: AsyncSession):
        """Initialize service with database session."""
        self.db = db

    async def get_ledger_entries(
        self,
        case_id: str,
        user: User,
        page: int = 1,
        page_size: int = 50
    ) -> Tuple[list[PaymentLedger], int]:
        """Get paginated ledger entries for a case or family file."""
        # Access check (was missing: any user could read any case's ledger),
        # and family-file entries live under family_file_id, not case_id.
        access = await ClearFundService(self.db)._verify_case_access(case_id, user)
        if access.is_family_file:
            scope = PaymentLedger.family_file_id == case_id
        else:
            scope = PaymentLedger.case_id == access.effective_case_id
        query = (
            select(PaymentLedger)
            .where(scope)
            .order_by(PaymentLedger.effective_date.desc())
        )

        # Count
        count_query = select(func.count()).select_from(query.subquery())
        total_result = await self.db.execute(count_query)
        total = total_result.scalar()

        # Paginate
        query = query.offset((page - 1) * page_size).limit(page_size)
        result = await self.db.execute(query)
        entries = list(result.scalars().all())

        return entries, total

    async def get_ledger_history(
        self,
        case_id: str,
        filters: "LedgerFilters",
        page: int = 1,
        page_size: int = 50
    ) -> dict:
        """Get paginated ledger history for court access.

        Unlike get_ledger_entries, this doesn't require user access verification
        because it's intended for court professional access where auth is
        handled by the endpoint.
        """
        # Build query
        query = (
            select(PaymentLedger)
            .where(PaymentLedger.case_id == case_id)
            .order_by(PaymentLedger.effective_date.desc())
        )

        # Count
        count_query = select(func.count()).select_from(query.subquery())
        total_result = await self.db.execute(count_query)
        total = total_result.scalar() or 0

        # Paginate
        query = query.offset((page - 1) * page_size).limit(page_size)
        result = await self.db.execute(query)
        entries = list(result.scalars().all())

        return {
            "items": entries,
            "total": total,
            "has_more": (page * page_size) < total
        }

    async def record_prepayment(
        self,
        case_id: str,
        amount: Decimal,
        description: str,
        user: User,
        stripe_payment_intent_id: Optional[str] = None
    ) -> PaymentLedger:
        """Record a prepayment credit."""
        # Access check (was missing: anyone could credit any case's ledger).
        cf = ClearFundService(self.db)
        access = await cf._verify_case_access(case_id, user)
        try:
            # Get other parent
            pet, resp = await cf._get_case_participants(case_id, is_family_file=access.is_family_file)
            other_parent_id = (resp if user.id == pet else pet) or user.id

            verified = await self._verify_prepayment_intent(stripe_payment_intent_id, amount)
            entry = PaymentLedger(
                case_id=None if access.is_family_file else access.effective_case_id,
                family_file_id=case_id if access.is_family_file else None,
                entry_type="credit",
                obligor_id=user.id,
                obligee_id=other_parent_id,
                amount=amount,
                running_balance=Decimal("0"),
                credit_source="prepayment",
                # Available for FIFO only once it counts (Stripe or confirmed).
                fifo_remaining=amount if verified else Decimal("0"),
                description=description,
                effective_date=datetime.utcnow(),
                confirmation_status="verified" if verified else "pending_confirmation",
                reported_by=None if verified else user.id,
                payment_id=stripe_payment_intent_id if verified else None,
            )
            self.db.add(entry)

            await self.db.commit()
            await self.db.refresh(entry)
            if not verified:
                await cf._notify_reported_payment(entry, user, None)
            return entry

        except HTTPException:
            raise
        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to record prepayment: {str(e)}"
            ) from e

    async def _verify_prepayment_intent(self, pi_id: Optional[str], amount: Decimal) -> bool:
        """True only when Stripe confirms the PaymentIntent succeeded for >= amount
        and it isn't already used by another ledger row. Raises on a bad PI."""
        from app.core.config import settings as _settings

        if not pi_id or not _settings.STRIPE_SECRET_KEY:
            return False
        try:
            import asyncio as _asyncio

            import stripe
            stripe.api_key = _settings.STRIPE_SECRET_KEY
            pi = await _asyncio.to_thread(stripe.PaymentIntent.retrieve, pi_id)
        except Exception as e:
            logger.warning("record_prepayment: cannot retrieve PaymentIntent %s: %s", pi_id, e)
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                detail="Could not verify the payment. Please try again.")
        if getattr(pi, "status", None) != "succeeded":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                detail="Payment not completed.")
        paid_cents = int(getattr(pi, "amount_received", 0) or getattr(pi, "amount", 0) or 0)
        if paid_cents < int((Decimal(str(amount)) * 100).to_integral_value()):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                detail="Payment amount is less than the credit amount.")
        used = (await self.db.execute(
            select(PaymentLedger.id).where(PaymentLedger.payment_id == pi_id)
        )).first()
        if used:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                                detail="This payment has already been recorded.")
        return True

    async def get_running_balance(
        self,
        case_id: str,
        parent_id: str
    ) -> Decimal:
        """Get running balance for a parent in a case."""
        result = await self.db.execute(
            select(func.sum(PaymentLedger.amount))
            .where(
                and_(
                    PaymentLedger.case_id == case_id,
                    PaymentLedger.obligor_id == parent_id,
                    _counted_ledger_clause(),
                )
            )
        )
        return result.scalar() or Decimal("0")


# ─────────────────────────────────────────────────────────────────────────
# Wave 4-Alt: auto-issue virtual card on obligation fully-funded
# ─────────────────────────────────────────────────────────────────────────

async def issue_virtual_card_on_funding(
    db: AsyncSession, obligation_id: str
) -> Optional[VirtualCardAuthorization]:
    """Create (or retrieve) a Stripe Issuing virtual card for a funded obligation.

    Idempotent: if a `VirtualCardAuthorization` already exists for this
    obligation with a `stripe_card_id`, we return it unchanged. If Issuing
    is not configured on the platform (no `STRIPE_SECRET_KEY`), we quietly
    return None — the obligation stays `funded` so the parent can retry
    once the capability is provisioned.

    Flow:
        1. Load the obligation.
        2. Resolve the "requesting" (= spending) parent from the `created_by`
           field — this is who the card gets issued to.
        3. Create or reuse a Stripe cardholder for that parent.
        4. Build spending_controls from mcc_mapping + obligation amount.
        5. Create the virtual card via Stripe Issuing.
        6. Upsert the `VirtualCardAuthorization` row linking the card to the
           obligation.
    """
    from app.models.user import UserProfile
    from app.services.mcc_mapping import build_spending_controls
    from app.services.stripe_issuing import (
        create_cardholder,
        create_virtual_card,
        is_issuing_available,
    )

    obligation = (
        await db.execute(select(Obligation).where(Obligation.id == obligation_id))
    ).scalar_one_or_none()
    if not obligation:
        logger.warning("issue_virtual_card_on_funding: obligation %s not found", obligation_id)
        return None

    if obligation.status != "funded":
        logger.info(
            "issue_virtual_card_on_funding: obligation %s status=%s (expected 'funded'); skipping",
            obligation_id, obligation.status,
        )
        return None

    # Idempotency check — already issued?
    existing = (
        await db.execute(
            select(VirtualCardAuthorization).where(
                VirtualCardAuthorization.obligation_id == obligation_id
            )
        )
    ).scalar_one_or_none()
    if existing and getattr(existing, "stripe_card_id", None):
        return existing

    if not is_issuing_available():
        logger.info(
            "issue_virtual_card_on_funding: STRIPE_SECRET_KEY missing; leaving obligation %s at 'funded' for retry",
            obligation_id,
        )
        return None

    # Resolve requesting parent.
    requester_id = obligation.created_by
    requester = (
        await db.execute(
            select(User).where(User.id == requester_id).options(selectinload(User.profile))
        )
    ).scalar_one_or_none()
    if not requester:
        logger.warning("issue_virtual_card_on_funding: requester %s not found", requester_id)
        return None

    # Create / reuse Stripe cardholder. UserProfile carries stripe_cardholder_id
    # on a field we reuse to dedupe across obligations.
    profile: Optional[UserProfile] = getattr(requester, "profile", None)
    cardholder_id: Optional[str] = getattr(profile, "stripe_cardholder_id", None) if profile else None

    if not cardholder_id:
        try:
            cardholder = await create_cardholder(
                name=(
                    f"{requester.first_name or ''} {requester.last_name or ''}".strip()
                    or requester.email
                ),
                email=requester.email,
                phone=getattr(requester, "phone", None) or "+10000000000",
                billing_address={
                    "line1": getattr(profile, "address_line1", None) or "N/A",
                    "city": getattr(profile, "city", None) or "N/A",
                    "state": getattr(profile, "state", None) or "CA",
                    "postal_code": getattr(profile, "zip_code", None) or "00000",
                    "country": "US",
                },
                external_ref=str(requester.id),
            )
            cardholder_id = cardholder.get("id")
            if profile and cardholder_id:
                # Persist on the profile for reuse across future obligations.
                # If the attr doesn't exist (new deploys pre-migration), skip.
                try:
                    profile.stripe_cardholder_id = cardholder_id
                except Exception:
                    pass
        except Exception as exc:
            logger.warning(
                "issue_virtual_card_on_funding: create_cardholder failed for user=%s: %s",
                requester.id, exc,
            )
            return None

    # Build spending controls from the obligation purpose category.
    spending_controls = build_spending_controls(
        category=getattr(obligation, "purpose_category", "general"),
        amount_usd=float(obligation.total_amount or 0),
    )

    try:
        card = await create_virtual_card(
            cardholder_id=cardholder_id,
            spending_controls=spending_controls,
            card_ref=str(obligation.id),
        )
    except Exception as exc:
        logger.warning(
            "issue_virtual_card_on_funding: create_virtual_card failed for obligation=%s: %s",
            obligation_id, exc,
        )
        return None

    # Upsert the VCA row.
    if existing:
        existing.stripe_card_id = card.get("id")
        existing.stripe_cardholder_id = cardholder_id
        try:
            existing.amount_remaining = obligation.total_amount
            existing.amount_spent = Decimal(0)
        except Exception:
            pass
        vca = existing
    else:
        vca = VirtualCardAuthorization(
            id=str(uuid.uuid4()),
            obligation_id=str(obligation.id),
            stripe_card_id=card.get("id"),
            stripe_cardholder_id=cardholder_id,
            amount_authorized=obligation.total_amount,
            amount_spent=Decimal(0),
            amount_remaining=obligation.total_amount,
            status="active",
        )
        db.add(vca)

    await db.commit()
    await db.refresh(vca)
    logger.info(
        "issue_virtual_card_on_funding: issued stripe_card_id=%s for obligation=%s",
        vca.stripe_card_id, obligation.id,
    )
    return vca
