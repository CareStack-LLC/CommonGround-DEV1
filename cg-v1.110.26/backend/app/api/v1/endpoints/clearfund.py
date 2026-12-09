"""
ClearFund API endpoints - Purpose-locked financial obligations.

Endpoints for managing obligations, funding, verification, and ledger entries.
"""

import logging
from typing import Optional
import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, Query, Request, UploadFile, File, status, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import User
from app.services.storage import (
    storage_service,
    StorageBucket,
    build_receipt_path,
)
from app.schemas.clearfund import (
    ObligationCreate,
    ObligationCreateFromRequest,
    ObligationUpdate,
    ObligationResponse,
    ObligationListResponse,
    ObligationCancel,
    ObligationDispute,
    ObligationFilters,
    FundingCreate,
    FundingStatusResponse,
    AttestationCreate,
    AttestationResponse,
    VerificationCreate,
    ReceiptUpload,
    VerificationArtifactResponse,
    ReceiptReview,
    CategorySplitsResponse,
    CategorySpendingSummary,
    LedgerListResponse,
    PrepaymentCreate,
    ReportedPaymentDispute,
    BalanceSummary,
    ClearFundAnalytics,
    ObligationMetrics,
)
from app.services.clearfund import ClearFundService, LedgerService
from app.services.activity import log_expense_activity
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

router = APIRouter()


# ============================================================================
# Obligation Endpoints
# ============================================================================

@router.post("/obligations/", status_code=status.HTTP_201_CREATED)
async def create_obligation(
    data: ObligationCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationResponse:
    """
    Create a new financial obligation.

    Creates an obligation that both parents must fund according to their
    agreed-upon split. The purpose is locked at creation.
    """
    service = ClearFundService(db)
    obligation = await service.create_obligation(data, current_user)

    # Log activity for the expense request
    if obligation.family_file_id:
        actor_name = f"{current_user.first_name} {current_user.last_name}".strip() or "A parent"
        try:
            await log_expense_activity(
                db=db,
                family_file_id=obligation.family_file_id,
                actor_id=str(current_user.id),
                actor_name=actor_name,
                expense_id=str(obligation.id),
                expense_description=obligation.title,
                amount=float(obligation.total_amount),
                action="requested"
            )
        except Exception as e:
            # Don't fail obligation creation if activity logging fails
            logger.warning("Failed to log expense activity: %s", e)

    return ObligationResponse.model_validate(obligation)


@router.post("/obligations/from-request", status_code=status.HTTP_201_CREATED)
async def create_from_request(
    data: ObligationCreateFromRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationResponse:
    """
    Create an obligation from an approved expense request.

    Converts an approved expense request into a trackable obligation
    with funding requirements and verification.
    """
    service = ClearFundService(db)
    obligation = await service.create_from_expense_request(
        data.expense_request_id, current_user
    )
    return ObligationResponse.model_validate(obligation)


@router.get("/obligations/")
async def list_obligations(
    case_id: str = Query(..., description="Case ID"),
    agreement_id: Optional[str] = Query(None, description="Filter by SharedCare Agreement ID"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by status(es), comma-separated"),
    category: Optional[str] = Query(None, description="Filter by category(ies), comma-separated"),
    is_overdue: Optional[bool] = Query(None, description="Only overdue obligations"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(20, ge=1, le=100, description="Items per page"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationListResponse:
    """
    List obligations for a case with optional filters.

    Supports filtering by status, category, overdue state, and agreement_id.
    Results are paginated.
    """
    # Build filters
    filters = ObligationFilters(
        status=status_filter.split(",") if status_filter else None,
        purpose_category=category.split(",") if category else None,
        is_overdue=is_overdue,
        agreement_id=agreement_id,
    )

    service = ClearFundService(db)
    obligations, total = await service.list_obligations(
        case_id, filters, page, page_size, current_user
    )

    return ObligationListResponse(
        items=[ObligationResponse.model_validate(o) for o in obligations],
        total=total,
        page=page,
        page_size=page_size,
        has_more=(page * page_size) < total,
    )


@router.get("/obligations/{obligation_id}")
async def get_obligation(
    obligation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationResponse:
    """Get obligation details."""
    service = ClearFundService(db)
    obligation = await service.get_obligation(obligation_id, current_user)
    return ObligationResponse.model_validate(obligation)


@router.put("/obligations/{obligation_id}")
async def update_obligation(
    obligation_id: str,
    data: ObligationUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationResponse:
    """
    Update obligation details.

    Only certain fields can be updated (due_date, notes, receipt_required).
    Purpose and amounts are immutable after creation.
    """
    service = ClearFundService(db)
    obligation = await service.update_obligation(obligation_id, data, current_user)
    return ObligationResponse.model_validate(obligation)


@router.post("/obligations/{obligation_id}/cancel")
async def cancel_obligation(
    obligation_id: str,
    data: ObligationCancel,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationResponse:
    """
    Cancel an obligation.

    Only open or partially funded obligations can be cancelled.
    Requires a reason for audit purposes.
    """
    service = ClearFundService(db)
    obligation = await service.cancel_obligation(
        obligation_id, data.reason, current_user
    )
    return ObligationResponse.model_validate(obligation)


class ObligationResponseIn(BaseModel):
    approve: bool
    # Required to decline; an optional note when approving. Both stay in the record.
    reason: Optional[str] = Field(None, max_length=1000)


@router.post("/obligations/{obligation_id}/respond")
async def respond_to_obligation(
    obligation_id: str,
    data: ObligationResponseIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationResponse:
    """The other parent approves or declines a new expense (expense_approval flag)."""
    service = ClearFundService(db)
    obligation = await service.respond_to_obligation(
        obligation_id, current_user, data.approve, data.reason
    )
    return ObligationResponse.model_validate(obligation)


@router.post("/obligations/{obligation_id}/dispute")
async def dispute_obligation(
    obligation_id: str,
    data: ObligationDispute,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationResponse:
    """
    Dispute an obligation.

    Either parent can dispute an expense obligation. Disputes freeze
    the obligation and create an audit trail for court records.
    """
    service = ClearFundService(db)
    obligation = await service.dispute_obligation(
        obligation_id, data.reason, current_user
    )
    return ObligationResponse.model_validate(obligation)


@router.post("/obligations/{obligation_id}/resolve-dispute")
async def resolve_dispute(
    obligation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationResponse:
    """
    Resolve a dispute on an obligation.

    Marks the dispute as resolved, returning the obligation to its
    previous workflow state.
    """
    service = ClearFundService(db)
    obligation = await service.resolve_dispute(obligation_id, current_user)
    return ObligationResponse.model_validate(obligation)


# ============================================================================
# Funding Endpoints
# ============================================================================

@router.post("/obligations/{obligation_id}/fund")
async def record_funding(
    obligation_id: str,
    data: FundingCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Record a funding payment.

    Records that the current user has contributed toward their share
    of the obligation.
    """
    service = ClearFundService(db)
    funding = await service.record_funding(obligation_id, data, current_user)
    reported = getattr(funding, "reported_entry", None)
    if reported is not None:
        # The parent's own word: shown as "Reported by", not counted as paid
        # until the other parent confirms it.
        return {
            "funding_id": funding.id,
            "ledger_id": reported.id,
            "status": "pending_confirmation",
            "amount_reported": str(reported.amount),
            "amount_funded": str(funding.amount_funded),
            "amount_required": str(funding.amount_required),
            "is_fully_funded": funding.is_fully_funded,
            "message": "Payment reported. It counts once the other parent confirms it.",
        }
    return {
        "funding_id": funding.id,
        "status": "verified",
        "amount_funded": str(funding.amount_funded),
        "amount_required": str(funding.amount_required),
        "is_fully_funded": funding.is_fully_funded,
        "message": "Funding recorded successfully"
    }


@router.get("/obligations/{obligation_id}/funding")
async def get_funding_status(
    obligation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get funding status for an obligation.

    Shows how much each parent has contributed toward their share.
    """
    service = ClearFundService(db)
    return await service.get_funding_status(obligation_id, current_user)


# ============================================================================
# Attestation Endpoints
# ============================================================================

@router.post("/obligations/{obligation_id}/attest")
async def create_attestation(
    obligation_id: str,
    data: AttestationCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> AttestationResponse:
    """
    Create an attestation (sworn statement).

    A legal attestation declaring the purpose of the obligation
    and committing to proper use of funds.
    """
    service = ClearFundService(db)
    attestation = await service.create_attestation(
        obligation_id,
        data,
        current_user,
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    )
    return AttestationResponse.model_validate(attestation)


@router.get("/obligations/{obligation_id}/attestation")
async def get_attestation(
    obligation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> Optional[AttestationResponse]:
    """Get attestation for an obligation."""
    service = ClearFundService(db)
    attestation = await service.get_attestation(obligation_id, current_user)
    if attestation:
        return AttestationResponse.model_validate(attestation)
    return None


# ============================================================================
# Verification Endpoints
# ============================================================================

@router.post("/obligations/{obligation_id}/verify")
async def record_verification(
    obligation_id: str,
    data: VerificationCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> VerificationArtifactResponse:
    """
    Record a verification artifact.

    Provides proof that funds were spent as intended (transaction data,
    vendor confirmation, etc.)
    """
    service = ClearFundService(db)
    artifact = await service.record_verification(obligation_id, data, current_user)
    return VerificationArtifactResponse.model_validate(artifact)


@router.post("/obligations/{obligation_id}/receipt")
async def upload_receipt(
    obligation_id: str,
    receipt_url: str = Query(..., description="URL of uploaded receipt"),
    receipt_file_name: str = Query(..., description="File name"),
    receipt_file_type: str = Query("image/jpeg", description="MIME type"),
    amount: float = Query(..., gt=0, description="Receipt amount"),
    vendor_name: Optional[str] = Query(None, description="Vendor name"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> VerificationArtifactResponse:
    """
    Upload a receipt as verification.

    Attaches a receipt image/document as proof of purchase.
    """
    from decimal import Decimal

    # The URL is rendered as a link for the co-parent and professionals.
    if not receipt_url.lower().startswith(("https://", "http://")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Receipt link must be an http(s) URL.",
        )

    service = ClearFundService(db)
    artifact = await service.upload_receipt(
        obligation_id,
        receipt_url,
        receipt_file_name,
        receipt_file_type,
        Decimal(str(amount)),
        vendor_name,
        current_user
    )
    return VerificationArtifactResponse.model_validate(artifact)


@router.post("/obligations/{obligation_id}/receipt/upload")
async def upload_receipt_file(
    obligation_id: str,
    file: UploadFile = File(...),
    amount: float = Query(..., gt=0, description="Receipt amount"),
    vendor_name: Optional[str] = Query(None, description="Vendor name"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> VerificationArtifactResponse:
    """
    Upload a receipt file for verification to Supabase Storage.

    Accepts an image or PDF file, saves it to cloud storage, and creates a verification artifact.
    """
    from pathlib import Path

    # Validate file type
    allowed_types = ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"]
    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File type {file.content_type} not allowed. Use JPEG, PNG, GIF, WebP, or PDF."
        )

    # Read and validate file size (max 10MB)
    content = await file.read()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File too large. Maximum size is 10MB."
        )

    # Real type from the bytes + optional ClamAV (fails closed).
    from app.services.upload_safety import RECEIPT_TYPES, ensure_safe_upload
    safety = await ensure_safe_upload(
        content,
        declared_type=file.content_type,
        filename=file.filename,
        allowed=RECEIPT_TYPES,
        max_bytes=10 * 1024 * 1024,
    )

    # Get the obligation to verify access and get family context
    service = ClearFundService(db)
    obligation = await service.get_obligation(obligation_id, current_user)

    # Determine the family context (family_file_id or case_id)
    family_context_id = obligation.family_file_id or obligation.case_id
    if not family_context_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Obligation must be associated with a family file or case"
        )

    # Generate unique filename
    file_ext = Path(file.filename or "receipt.jpg").suffix.lower()
    if not file_ext:
        file_ext = ".jpg" if file.content_type.startswith("image/") else ".pdf"
    unique_filename = f"{uuid.uuid4().hex[:8]}{file_ext}"
    storage_path = build_receipt_path(family_context_id, obligation_id, unique_filename)

    # Upload to Supabase Storage
    try:
        receipt_url = await storage_service.upload_file(
            bucket=StorageBucket.RECEIPTS,
            path=storage_path,
            file_content=content,
            content_type=safety.mime,
        )
    except Exception as e:
        logger.exception(f"Failed to upload receipt file: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to upload file."
        )

    # Create verification artifact
    artifact = await service.upload_receipt(
        obligation_id,
        receipt_url,
        file.filename or unique_filename,
        file.content_type or "image/jpeg",
        Decimal(str(amount)),
        vendor_name,
        current_user
    )
    return VerificationArtifactResponse.model_validate(artifact)


@router.get("/obligations/{obligation_id}/artifacts")
async def list_artifacts(
    obligation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> list[VerificationArtifactResponse]:
    """List all verification artifacts for an obligation."""
    service = ClearFundService(db)
    obligation = await service.get_obligation(obligation_id, current_user)
    return [
        VerificationArtifactResponse.model_validate(a)
        for a in obligation.verification_artifacts
    ]


@router.post("/artifacts/{artifact_id}/review")
async def review_receipt(
    artifact_id: str,
    data: ReceiptReview,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> VerificationArtifactResponse:
    """
    Review a receipt as the co-parent.

    Acknowledge or dispute a receipt uploaded by the other parent.
    Disputes freeze the obligation and create an audit trail.
    """
    service = ClearFundService(db)
    artifact = await service.review_receipt(
        artifact_id,
        data.review_status,
        data.review_notes,
        current_user
    )
    return VerificationArtifactResponse.model_validate(artifact)


# ============================================================================
# Category Splits Endpoint
# ============================================================================

@router.get("/splits/{family_file_id}")
async def get_category_splits(
    family_file_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> CategorySplitsResponse:
    """
    Get per-category split ratios for a family file.

    Returns the agreement-defined split configuration so the expense
    creation form can auto-apply correct percentages per category.
    """
    service = ClearFundService(db)
    return await service.get_category_splits(family_file_id, current_user)


# ============================================================================
# Completion Endpoints
# ============================================================================

@router.post("/obligations/{obligation_id}/complete")
async def complete_obligation(
    obligation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationResponse:
    """
    Mark an obligation as completed.

    Only verified (or funded, if verification not required) obligations
    can be marked complete.
    """
    service = ClearFundService(db)
    obligation = await service.complete_obligation(obligation_id, current_user)
    return ObligationResponse.model_validate(obligation)


# ============================================================================
# Ledger Endpoints
# ============================================================================

@router.get("/ledger/")
async def get_ledger(
    case_id: str = Query(..., description="Case ID"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(50, ge=1, le=100, description="Items per page"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> LedgerListResponse:
    """
    Get ledger entries for a case.

    Returns the complete financial ledger showing all transactions
    and running balances.
    """
    from app.schemas.clearfund import LedgerEntry

    service = LedgerService(db)
    entries, total = await service.get_ledger_entries(
        case_id, current_user, page, page_size
    )
    items = await _ledger_items(db, entries)

    return LedgerListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        has_more=(page * page_size) < total,
    )


@router.get("/ledger/balance")
async def get_balance(
    case_id: str = Query(..., description="Case ID"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> BalanceSummary:
    """
    Get balance summary for a case.

    Shows who owes whom and overall financial status.
    """
    service = ClearFundService(db)
    return await service.get_balance_summary(case_id, current_user)


@router.post("/ledger/prepayment")
async def record_prepayment(
    case_id: str = Query(..., description="Case ID"),
    data: PrepaymentCreate = ...,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Record a prepayment credit.

    Adds a credit to the ledger that can be applied to future obligations
    using FIFO (first-in, first-out).
    """
    service = LedgerService(db)
    entry = await service.record_prepayment(
        case_id,
        data.amount,
        data.description,
        current_user,
        data.stripe_payment_intent_id,
    )
    pending = entry.confirmation_status == "pending_confirmation"
    return {
        "ledger_id": entry.id,
        "amount": str(entry.amount),
        "status": entry.confirmation_status,
        "message": (
            "Credit reported. It counts once the other parent confirms it."
            if pending else "Prepayment recorded successfully"
        ),
    }


async def _ledger_items(db: AsyncSession, entries) -> list:
    """LedgerEntry rows with the reporter's first name and counts_as_paid."""
    from sqlalchemy import select as _select

    from app.models.payment import COUNTED_CONFIRMATION_STATUSES
    from app.schemas.clearfund import LedgerEntry

    ids = {e.reported_by for e in entries if e.reported_by}
    names: dict = {}
    if ids:
        rows = (await db.execute(_select(User.id, User.first_name).where(User.id.in_(ids)))).all()
        names = {r[0]: (r[1] or "A parent") for r in rows}
    out = []
    for e in entries:
        item = LedgerEntry.model_validate(e)
        item.reported_by_name = names.get(e.reported_by) if e.reported_by else None
        item.counts_as_paid = (
            e.confirmation_status is None or e.confirmation_status in COUNTED_CONFIRMATION_STATUSES
        )
        out.append(item)
    return out


async def _ledger_item(db: AsyncSession, entry):
    return (await _ledger_items(db, [entry]))[0]


@router.post("/ledger/{entry_id}/confirm")
async def confirm_reported_payment(
    entry_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """The other parent confirms a payment that was reported (not Stripe-paid)."""
    entry = await ClearFundService(db).confirm_reported_payment(entry_id, current_user)
    return await _ledger_item(db, entry)


@router.post("/ledger/{entry_id}/dispute")
async def dispute_reported_payment(
    entry_id: str,
    data: ReportedPaymentDispute,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """The other parent disputes a reported payment, with a note."""
    entry = await ClearFundService(db).dispute_reported_payment(entry_id, current_user, data.note)
    return await _ledger_item(db, entry)


@router.post("/ledger/{entry_id}/withdraw")
async def withdraw_reported_payment(
    entry_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """The reporting parent withdraws their report before it's confirmed."""
    entry = await ClearFundService(db).withdraw_reported_payment(entry_id, current_user)
    return await _ledger_item(db, entry)


# ============================================================================
# Analytics Endpoints
# ============================================================================

@router.get("/analytics/")
async def get_analytics(
    case_id: str = Query(..., description="Case ID"),
    months: int = Query(6, ge=1, le=24, description="Months of history"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ClearFundAnalytics:
    """
    Get ClearFund dashboard analytics.

    Returns summary metrics, balances, monthly totals, and recent activity.
    """
    service = ClearFundService(db)

    # Get metrics and balance
    metrics = await service.get_obligation_metrics(case_id, current_user)
    balance = await service.get_balance_summary(case_id, current_user)

    # Get monthly totals
    monthly_totals = await service.get_monthly_totals(case_id, current_user, months=months)

    # Get recent activity
    obligations, _ = await service.list_obligations(
        case_id, current_user, page=1, page_size=5
    )

    return ClearFundAnalytics(
        case_id=case_id,
        balance_summary=balance,
        obligation_metrics=metrics,
        monthly_totals=monthly_totals,
        recent_activity=[
            ObligationResponse.model_validate(o) for o in obligations
        ],
    )


@router.get("/analytics/metrics")
async def get_metrics(
    case_id: str = Query(..., description="Case ID"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ObligationMetrics:
    """Get obligation metrics for dashboard cards."""
    service = ClearFundService(db)
    return await service.get_obligation_metrics(case_id, current_user)


@router.get("/analytics/category-spending")
async def get_category_spending(
    case_id: str = Query(..., description="Case ID"),
    period_start: Optional[str] = Query(None, description="Start date (YYYY-MM-DD)"),
    period_end: Optional[str] = Query(None, description="End date (YYYY-MM-DD)"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> CategorySpendingSummary:
    """
    Get per-category spending summary.

    Returns spending totals broken down by category with
    petitioner/respondent contributions.
    """
    from datetime import datetime as dt

    start = dt.fromisoformat(period_start) if period_start else None
    end = dt.fromisoformat(period_end) if period_end else None

    service = ClearFundService(db)
    return await service.get_category_spending_summary(
        case_id, current_user, period_start=start, period_end=end
    )


# ============================================================================
# Recurring Obligation Endpoints
# ============================================================================

@router.post("/obligations/{obligation_id}/regenerate-instances")
async def regenerate_instances(
    obligation_id: str,
    months_ahead: int = Query(3, ge=1, le=12, description="Months of instances to generate"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Generate additional instances for a recurring obligation template.

    Only works on template obligations (is_recurring=True, status='template').
    Skips dates that already have instances to prevent duplicates.

    Args:
        obligation_id: Template obligation ID
        months_ahead: Number of months to generate (1-12)

    Returns:
        Number of new instances created
    """
    service = ClearFundService(db)
    count = await service.regenerate_recurring_instances(
        template_obligation_id=obligation_id,
        current_user=current_user,
        months_ahead=months_ahead
    )
    return {
        "template_id": obligation_id,
        "instances_created": count,
        "months_generated": months_ahead
    }
