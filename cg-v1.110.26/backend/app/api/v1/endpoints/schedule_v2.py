"""Schedule engine API: preview a schedule before approval, read planned custody.

- POST /schedule-v2/agreements/{agreement_id}/preview
    12 weeks (default) of who-has-the-children and handoffs, in the family's
    local time. Uses rules from the request body if given (so the review screen
    can show "what if" edits), else the agreement's stored rules, else rules
    mapped from its parenting-time section. Writes nothing.
- GET /schedule-v2/family-files/{family_file_id}/intervals?start=&end=
    The stored plan (custody intervals) for a date range.

Both require the caller to be a parent in the family.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import List, Literal, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.agreement import Agreement
from app.models.custody_interval import CustodyInterval
from app.models.family_file import FamilyFile
from app.models.user import User
from app.services.schedule_engine import ScheduleRules, generate
from app.services.schedule_engine import sync as schedule_sync

router = APIRouter()

MAX_PREVIEW_DAYS = 400


class PreviewBlock(BaseModel):
    parent: str  # "A" | "B"
    parent_id: Optional[str]
    start_local: datetime
    end_local: datetime
    source: str


class PreviewHandoff(BaseModel):
    at_local: datetime
    from_parent_id: Optional[str]
    to_parent_id: Optional[str]
    source: str


class PreviewResponse(BaseModel):
    timezone: str
    rules: ScheduleRules
    rules_origin: str  # request | stored | agreement_section
    blocks: List[PreviewBlock]
    handoffs: List[PreviewHandoff]
    parent_a_days: float
    parent_b_days: float
    warnings: List[str]


class IntervalOut(BaseModel):
    custodial_parent_id: str
    start_at: datetime  # UTC
    end_at: datetime  # UTC
    source: str


async def _family_for_parent(db: AsyncSession, family_file_id: str, user: User) -> FamilyFile:
    fam = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))
    ).scalar_one_or_none()
    if not fam or user.id not in (fam.parent_a_id, fam.parent_b_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return fam


async def _ensure_v2(db: AsyncSession, fam: FamilyFile) -> None:
    """Families from before schedule_v2 get their v2 plan on first use."""
    from app.services.schedule_engine.backfill import ensure_for_request

    await ensure_for_request(db, fam)


def _local(dt_utc: datetime, tz: str) -> datetime:
    return dt_utc.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(tz)).replace(tzinfo=None)


@router.post("/agreements/{agreement_id}/preview", response_model=PreviewResponse)
async def preview_schedule(
    agreement_id: str,
    rules: Optional[ScheduleRules] = Body(None),
    start: Optional[date] = Query(None),
    days: int = Query(84, ge=1, le=MAX_PREVIEW_DAYS),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PreviewResponse:
    agreement = (
        await db.execute(select(Agreement).where(Agreement.id == agreement_id))
    ).scalar_one_or_none()
    if not agreement or not agreement.family_file_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    fam = await _family_for_parent(db, agreement.family_file_id, current_user)
    tz = await schedule_sync.resolve_family_timezone(db, fam)

    warnings: List[str] = []
    origin = "request"
    if rules is None:
        rules = schedule_sync.load_rules(agreement)
        origin = "stored"
    if rules is None:
        from app.services.agreement_activation import AgreementActivationService

        parenting = await AgreementActivationService(db)._extract_parenting_time(agreement)
        if parenting is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="This agreement has no parenting-time schedule yet.",
            )
        mapping = schedule_sync.rules_from_parenting(parenting, tz, date.today())
        warnings.extend(mapping.warnings)
        if mapping.rules is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=" ".join(warnings))
        rules, origin = mapping.rules, "agreement_section"
        hol_rules, hol_warnings = schedule_sync.builder_holiday_rules(
            await AgreementActivationService(db)._extract_holiday_schedule(agreement)
        )
        if hol_rules:
            rules = rules.model_copy(update={"holidays": hol_rules})
        warnings.extend(hol_warnings)

    return _build_preview(rules, fam, start or date.today(), days, origin, warnings)


def _build_preview(
    rules: ScheduleRules, fam: FamilyFile, first: date, days: int,
    origin: str, warnings: List[str],
) -> PreviewResponse:
    """Generate `days` of schedule from `rules` (in memory, nothing stored)."""
    sched = generate(rules, first, first + timedelta(days=days))
    ids = {"A": fam.parent_a_id, "B": fam.parent_b_id}
    totals = {"A": timedelta(), "B": timedelta()}
    for iv in sched.intervals:
        totals[iv.parent] += iv.end - iv.start

    return PreviewResponse(
        timezone=rules.timezone,
        rules=rules,
        rules_origin=origin,
        blocks=[
            PreviewBlock(
                parent=iv.parent, parent_id=ids[iv.parent],
                start_local=_local(iv.start, rules.timezone),
                end_local=_local(iv.end, rules.timezone), source=iv.source,
            )
            for iv in sched.intervals
        ],
        handoffs=[
            PreviewHandoff(
                at_local=_local(ex.at, rules.timezone),
                from_parent_id=ids[ex.from_parent], to_parent_id=ids[ex.to_parent],
                source=ex.source,
            )
            for ex in sched.exchanges
        ],
        parent_a_days=round(totals["A"].total_seconds() / 86400, 1),
        parent_b_days=round(totals["B"].total_seconds() / 86400, 1),
        warnings=list(warnings),
    )


@router.get("/family-files/{family_file_id}/intervals", response_model=List[IntervalOut])
async def list_intervals(
    family_file_id: str,
    start: date = Query(...),
    end: date = Query(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[IntervalOut]:
    if end <= start or (end - start).days > MAX_PREVIEW_DAYS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid date range")
    fam = await _family_for_parent(db, family_file_id, current_user)
    await _ensure_v2(db, fam)
    lo, hi = datetime.combine(start, datetime.min.time()), datetime.combine(end, datetime.min.time())
    rows = (
        await db.execute(
            select(CustodyInterval)
            .where(
                CustodyInterval.family_file_id == family_file_id,
                CustodyInterval.status == "active",
                CustodyInterval.end_at > lo,
                CustodyInterval.start_at < hi,
            )
            .order_by(CustodyInterval.start_at)
        )
    ).scalars().all()
    return [
        IntervalOut(
            custodial_parent_id=r.custodial_parent_id, start_at=r.start_at,
            end_at=r.end_at, source=r.source,
        )
        for r in rows
    ]


# ---------------------------------------------------------------------------
# Parent court-order intake: upload -> review -> adopt
# ---------------------------------------------------------------------------

from fastapi import BackgroundTasks, File, Form, UploadFile  # noqa: E402

MAX_UPLOAD_BYTES = 20 * 1024 * 1024


class CourtOrderUploadOut(BaseModel):
    upload_id: str
    status: str


TERMS_KEY = "court_order_terms"


class ChildSupportTerms(BaseModel):
    """Recorded on the agreement only; no ClearFund payments are created from it."""
    payer: Optional[Literal["A", "B"]] = None
    amount: Optional[float] = Field(None, ge=0, le=1_000_000)
    frequency: Optional[Literal["weekly", "biweekly", "monthly", "other"]] = None
    notes: Optional[str] = Field(None, max_length=2000)


class FirstRefusalTerms(BaseModel):
    enabled: bool = False
    threshold_hours: Optional[float] = Field(None, ge=0, le=168)
    notes: Optional[str] = Field(None, max_length=2000)


class CourtOrderTerms(BaseModel):
    """The non-schedule terms the parents confirmed on the review screen."""
    exchange_location: Optional[str] = Field(None, max_length=500)
    decision_making: Optional[Literal["joint", "A", "B", "other"]] = None
    decision_making_notes: Optional[str] = Field(None, max_length=2000)
    right_of_first_refusal: Optional[FirstRefusalTerms] = None
    child_support: Optional[ChildSupportTerms] = None


class AdoptedOut(BaseModel):
    agreement_id: str
    status: str  # pending_approval | active | ...
    parent_a_confirmed: bool
    parent_b_confirmed: bool
    petitioner_is: Optional[str] = None
    rules: Optional[ScheduleRules] = None
    terms: Optional[CourtOrderTerms] = None


class CourtOrderReviewOut(BaseModel):
    upload_id: str
    status: str  # pending | processing | completed | failed
    filename: Optional[str] = None
    family_file_id: Optional[str] = None
    viewer_parent: Optional[Literal["A", "B"]] = None  # which parent is asking
    error: Optional[str] = None
    confidence: Optional[float] = None
    petitioner_is: str
    extraction: Optional[dict] = None
    proposed_rules: Optional[ScheduleRules] = None
    warnings: List[str] = []
    parent_a_days_12wk: Optional[float] = None
    parent_b_days_12wk: Optional[float] = None
    adopted: Optional[AdoptedOut] = None


class CourtOrderListItem(BaseModel):
    upload_id: str
    filename: str
    status: str
    uploaded_at: Optional[datetime] = None
    confidence: Optional[float] = None
    agreement_id: Optional[str] = None
    agreement_status: Optional[str] = None


class AdoptRequest(BaseModel):
    petitioner_is: Literal["A", "B"] = "A"
    rules: Optional[ScheduleRules] = None  # edited on the review screen
    terms: Optional[CourtOrderTerms] = None


class AdoptOut(BaseModel):
    agreement_id: str
    status: str
    reused: bool = False


class CourtOrderPreviewIn(BaseModel):
    petitioner_is: Literal["A", "B"] = "A"
    rules: Optional[ScheduleRules] = None  # None -> rules mapped from the order


def _terms_summary(terms: Optional[CourtOrderTerms]) -> str:
    """Plain-text summary stored on the agreement (shown in agreement views)."""
    lines = ["Parenting plan adopted from a court order."]
    if not terms:
        return lines[0]
    who = {"A": "Parent A", "B": "Parent B", "joint": "both parents (joint)", "other": "as the order states"}
    if terms.exchange_location:
        lines.append(f"Exchange location: {terms.exchange_location}")
    if terms.decision_making:
        lines.append(f"Decision-making: {who[terms.decision_making]}")
    if terms.decision_making_notes:
        lines.append(f"Decision-making notes: {terms.decision_making_notes}")
    rofr = terms.right_of_first_refusal
    if rofr is not None:
        if rofr.enabled:
            hours = f" for {rofr.threshold_hours:g}+ hours" if rofr.threshold_hours else ""
            lines.append(f"Right of first refusal: yes{hours}")
        else:
            lines.append("Right of first refusal: no")
    cs = terms.child_support
    if cs is not None and (cs.payer or cs.amount is not None):
        amount = f"${cs.amount:,.2f}" if cs.amount is not None else "an amount"
        freq = f" {cs.frequency}" if cs.frequency else ""
        payer = who[cs.payer] if cs.payer else "a parent"
        lines.append(f"Child support: {payer} pays {amount}{freq} (recorded only)")
    return "\n".join(lines)


async def _agreement_for_upload(db: AsyncSession, family_file_id: str, upload_id: str):
    """Newest agreement adopted from this upload, if any."""
    rows = (
        await db.execute(
            select(Agreement)
            .where(
                Agreement.family_file_id == family_file_id,
                Agreement.agreement_version == "court_order",
            )
            .order_by(Agreement.created_at.desc())
        )
    ).scalars().all()
    for ag in rows:
        if ((ag.rules or {}).get(TERMS_KEY) or {}).get("source_upload_id") == upload_id:
            return ag
    return None


def _adopted_out(ag: Agreement) -> AdoptedOut:
    stored = dict((ag.rules or {}).get(TERMS_KEY) or {})
    petitioner_is = stored.pop("petitioner_is", None)
    stored.pop("source_upload_id", None)
    return AdoptedOut(
        agreement_id=ag.id, status=ag.status,
        parent_a_confirmed=bool(ag.petitioner_approved),
        parent_b_confirmed=bool(ag.respondent_approved),
        petitioner_is=petitioner_is,
        rules=schedule_sync.load_rules(ag),
        terms=CourtOrderTerms.model_validate(stored) if stored else None,
    )


async def _require_schedule_v2(db: AsyncSession, family_file_id: str) -> None:
    from app.services import feature_flags
    from app.services.feature_gate import feature_gate

    # Plan first (automatic scheduling is Plus); the flag only further restricts.
    await feature_gate.ensure_family_plan(db, family_file_id, "auto_scheduling")
    if not await feature_flags.is_enabled(db, family_file_id, "schedule_v2"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Court-order import isn't enabled for this family yet.",
        )


async def _upload_for_parent(db: AsyncSession, upload_id: str, user: User):
    from app.models.custody_order import AgreementUpload

    upload = (
        await db.execute(select(AgreementUpload).where(AgreementUpload.id == upload_id))
    ).scalar_one_or_none()
    if not upload or not upload.family_file_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    fam = await _family_for_parent(db, upload.family_file_id, user)
    return upload, fam


def _sniff_mime(content: bytes, declared: Optional[str]) -> Optional[str]:
    if content[:5] == b"%PDF-":
        return "application/pdf"
    if content[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if content[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "image/webp"
    if content[:2] == b"PK" and declared and "wordprocessingml" in declared:
        return declared
    return None


@router.post("/family-files/{family_file_id}/court-orders", response_model=CourtOrderUploadOut)
async def upload_court_order(
    family_file_id: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> CourtOrderUploadOut:
    """Upload an existing custody order (PDF, scan/photo, or Word) for extraction."""
    import uuid as _uuid

    from app.models.custody_order import AgreementUpload
    from app.services.custody_extraction import CustodyExtractionService, compute_file_hash

    await _family_for_parent(db, family_file_id, current_user)
    await _require_schedule_v2(db, family_file_id)

    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File is larger than 20 MB.")
    mime = _sniff_mime(content, file.content_type)
    if mime is None:
        raise HTTPException(
            status_code=415, detail="Upload a PDF, a photo (JPG, PNG, WebP) or a Word document."
        )
    # Full check: real type (docx must really be a macro-free Word file),
    # name/type mismatch, and ClamAV when configured (fails closed).
    from app.services.upload_safety import COURT_ORDER_TYPES, ensure_safe_upload

    mime = (
        await ensure_safe_upload(
            content,
            declared_type=mime,
            filename=file.filename,
            allowed=COURT_ORDER_TYPES,
            max_bytes=MAX_UPLOAD_BYTES,
            type_error_status=415,
        )
    ).mime

    file_url = ""
    try:
        from app.services.storage import StorageBucket, build_document_path, storage_service

        name = f"{_uuid.uuid4().hex[:8]}_{(file.filename or 'custody_order')[:120]}"
        file_url = await storage_service.upload_file(
            bucket=StorageBucket.DOCUMENTS,
            path=build_document_path(family_file_id, "custody_orders", name),
            file_content=content,
            content_type=mime,
        )
    except Exception:  # storage is best-effort; extraction still runs on the bytes
        file_url = ""

    upload = AgreementUpload(
        id=str(_uuid.uuid4()),
        case_id=None,
        family_file_id=family_file_id,
        uploaded_by=current_user.id,
        uploaded_by_type="parent",
        original_filename=(file.filename or "custody_order")[:500],
        file_url=file_url,
        file_size_bytes=len(content),
        file_hash=compute_file_hash(content),
        mime_type=mime,
        document_type="custody_order",
        extraction_status="pending",
    )
    db.add(upload)
    await db.commit()

    async def _run() -> None:
        from app.core.database import AsyncSessionLocal

        async with AsyncSessionLocal() as session:
            await CustodyExtractionService(session).extract_parent_upload(upload.id, content, mime)

    background_tasks.add_task(_run)
    return CourtOrderUploadOut(upload_id=upload.id, status="pending")


@router.get("/court-orders/{upload_id}", response_model=CourtOrderReviewOut)
async def review_court_order(
    upload_id: str,
    petitioner_is: str = Query("A", pattern="^[AB]$"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> CourtOrderReviewOut:
    """Extraction status, the extracted terms, and the schedule they map to."""
    from app.schemas.custody_order import CustodyOrderExtraction
    from app.services.schedule_engine.from_court_order import rules_from_custody_order

    upload, fam = await _upload_for_parent(db, upload_id, current_user)
    out = CourtOrderReviewOut(
        upload_id=upload.id, status=upload.extraction_status, error=upload.extraction_error,
        filename=upload.original_filename,
        family_file_id=fam.id,
        viewer_parent="A" if current_user.id == fam.parent_a_id else "B",
        confidence=float(upload.extraction_confidence) if upload.extraction_confidence is not None else None,
        petitioner_is=petitioner_is,
    )
    adopted = await _agreement_for_upload(db, fam.id, upload.id)
    if adopted is not None:
        out.adopted = _adopted_out(adopted)
    if upload.extraction_status != "completed" or not upload.raw_extracted_json:
        return out

    out.extraction = upload.raw_extracted_json
    tz = await schedule_sync.resolve_family_timezone(db, fam)
    order = CustodyOrderExtraction(**upload.raw_extracted_json)
    mapping = rules_from_custody_order(order, tz, date.today(), petitioner_is=petitioner_is)
    out.proposed_rules, out.warnings = mapping.rules, mapping.warnings
    if mapping.rules:
        sched = generate(mapping.rules, date.today(), date.today() + timedelta(days=84))
        tot = {"A": timedelta(), "B": timedelta()}
        for iv in sched.intervals:
            tot[iv.parent] += iv.end - iv.start
        out.parent_a_days_12wk = round(tot["A"].total_seconds() / 86400, 1)
        out.parent_b_days_12wk = round(tot["B"].total_seconds() / 86400, 1)
    return out


@router.get("/family-files/{family_file_id}/court-orders", response_model=List[CourtOrderListItem])
async def list_court_orders(
    family_file_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[CourtOrderListItem]:
    """The family's uploaded court orders, newest first, with any adopted agreement."""
    from app.models.custody_order import AgreementUpload

    await _family_for_parent(db, family_file_id, current_user)
    uploads = (
        await db.execute(
            select(AgreementUpload)
            .where(AgreementUpload.family_file_id == family_file_id)
            .order_by(AgreementUpload.created_at.desc())
            .limit(50)
        )
    ).scalars().all()
    agreements = (
        await db.execute(
            select(Agreement)
            .where(
                Agreement.family_file_id == family_file_id,
                Agreement.agreement_version == "court_order",
            )
            .order_by(Agreement.created_at.desc())
        )
    ).scalars().all()
    by_upload: dict = {}
    for ag in agreements:  # newest first, so keep the first one seen
        src = ((ag.rules or {}).get(TERMS_KEY) or {}).get("source_upload_id")
        if src and src not in by_upload:
            by_upload[src] = ag
    out = []
    for u in uploads:
        ag = by_upload.get(u.id)
        out.append(CourtOrderListItem(
            upload_id=u.id, filename=u.original_filename, status=u.extraction_status,
            uploaded_at=u.created_at,
            confidence=float(u.extraction_confidence) if u.extraction_confidence is not None else None,
            agreement_id=ag.id if ag else None, agreement_status=ag.status if ag else None,
        ))
    return out


@router.post("/court-orders/{upload_id}/preview", response_model=PreviewResponse)
async def preview_court_order(
    upload_id: str,
    body: Optional[CourtOrderPreviewIn] = Body(None),
    start: Optional[date] = Query(None),
    days: int = Query(84, ge=1, le=MAX_PREVIEW_DAYS),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PreviewResponse:
    """Day-by-day preview of the (possibly edited) schedule. Writes nothing."""
    from app.schemas.custody_order import CustodyOrderExtraction
    from app.services.schedule_engine.from_court_order import rules_from_custody_order

    body = body or CourtOrderPreviewIn()
    upload, fam = await _upload_for_parent(db, upload_id, current_user)
    if body.rules is not None:
        return _build_preview(body.rules, fam, start or date.today(), days, "request", [])
    if upload.extraction_status != "completed" or not upload.raw_extracted_json:
        raise HTTPException(status_code=409, detail="The order hasn't finished processing.")
    tz = await schedule_sync.resolve_family_timezone(db, fam)
    order = CustodyOrderExtraction(**upload.raw_extracted_json)
    mapping = rules_from_custody_order(order, tz, date.today(), petitioner_is=body.petitioner_is)
    if mapping.rules is None:
        raise HTTPException(
            status_code=422,
            detail=" ".join(mapping.warnings) or "This order couldn't be mapped to a schedule.",
        )
    return _build_preview(
        mapping.rules, fam, start or date.today(), days, "court_order", mapping.warnings
    )


@router.post("/court-orders/{upload_id}/adopt", response_model=AdoptOut)
async def adopt_court_order(
    upload_id: str,
    body: AdoptRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AdoptOut:
    """Turn a reviewed court order into an agreement both parents approve.

    The agreement is created as `pending_approval` with the confirmed schedule
    rules and terms attached. Adopting does not approve it: each parent then
    confirms through POST /agreements/{id}/approve, and once both have, the
    agreement activates and the schedule engine generates the calendar.

    Adopting the same upload again updates the pending agreement in place
    (until either parent has confirmed; then it returns 409).
    """
    import uuid as _uuid

    from app.schemas.custody_order import CustodyOrderExtraction
    from app.services.schedule_engine.from_court_order import rules_from_custody_order

    upload, fam = await _upload_for_parent(db, upload_id, current_user)
    await _require_schedule_v2(db, fam.id)
    if upload.extraction_status != "completed" or not upload.raw_extracted_json:
        raise HTTPException(status_code=409, detail="The order hasn't finished processing.")

    existing = await _agreement_for_upload(db, fam.id, upload.id)
    if existing is not None and (
        existing.status != "pending_approval"
        or existing.petitioner_approved
        or existing.respondent_approved
    ):
        raise HTTPException(
            status_code=409,
            detail="A parent has already confirmed this plan, so it can't be changed here.",
        )

    order = CustodyOrderExtraction(**upload.raw_extracted_json)
    rules = body.rules
    if rules is None:
        tz = await schedule_sync.resolve_family_timezone(db, fam)
        rules = rules_from_custody_order(order, tz, date.today(), body.petitioner_is).rules
    if rules is None:
        raise HTTPException(
            status_code=422,
            detail="Choose a schedule on the review screen; this order couldn't be mapped automatically.",
        )

    agreement = existing
    if agreement is None:
        agreement = Agreement(
            id=str(_uuid.uuid4()),
            family_file_id=fam.id,
            title="Court-ordered parenting plan",
            agreement_version="court_order",
            status="pending_approval",
            court_ordered=True,
            court_order_number=(order.case_number or None),
        )
        db.add(agreement)
    schedule_sync.store_rules(agreement, rules)
    stored = dict(agreement.rules or {})
    stored[TERMS_KEY] = {
        **(body.terms.model_dump(mode="json", exclude_none=True) if body.terms else {}),
        "source_upload_id": upload.id,
        "petitioner_is": body.petitioner_is,
    }
    agreement.rules = stored  # reassign so SQLAlchemy sees the JSON change
    agreement.summary = _terms_summary(body.terms)

    upload.reviewed_at = datetime.utcnow()
    upload.reviewed_by = current_user.id
    upload.review_notes = f"Adopted as agreement {agreement.id} (petitioner is parent {body.petitioner_is})"
    await db.commit()
    return AdoptOut(agreement_id=agreement.id, status=agreement.status, reused=existing is not None)


# ---------------------------------------------------------------------------
# Custody tracker v2
# ---------------------------------------------------------------------------

class CustodyDayOut(BaseModel):
    day: date
    planned_parent_id: Optional[str]
    actual_parent_id: Optional[str]
    method: str
    disputed: bool


class CustodyDaysResponse(BaseModel):
    timezone: str
    parent_a_id: str
    parent_b_id: Optional[str]
    days: List[CustodyDayOut]
    planned_overnights: dict
    actual_overnights_to_date: dict
    missed_days: int
    disputed_days: int


@router.get("/family-files/{family_file_id}/custody-days", response_model=CustodyDaysResponse)
async def custody_days(
    family_file_id: str,
    start: date = Query(...),
    end: date = Query(...),
    child_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> CustodyDaysResponse:
    """Who has the children each night: planned (schedule) and actual (handoffs).

    The schedule and handoffs are family-wide. With `child_id`, days a parent
    recorded by hand for that child (manual overrides) replace the actual.
    """
    from app.models.child import Child
    from app.models.custody_day_record import CustodyDayRecord, DeterminationMethod
    from app.services.schedule_engine import tracker

    if end <= start or (end - start).days > MAX_PREVIEW_DAYS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid date range")
    fam = await _family_for_parent(db, family_file_id, current_user)
    await _ensure_v2(db, fam)
    tz = await schedule_sync.resolve_family_timezone(db, fam)
    today = schedule_sync.local_today(tz)
    views = await tracker.compute_days(db, fam, start, end)
    if child_id:
        child = (
            await db.execute(select(Child).where(Child.id == child_id, Child.family_file_id == fam.id))
        ).scalar_one_or_none()
        if child is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
        manual = {
            r.record_date: r.custodial_parent_id
            for r in (
                await db.execute(
                    select(CustodyDayRecord).where(
                        CustodyDayRecord.family_file_id == fam.id,
                        CustodyDayRecord.child_id == child_id,
                        CustodyDayRecord.record_date >= start,
                        CustodyDayRecord.record_date < end,
                        CustodyDayRecord.determination_method == DeterminationMethod.MANUAL_OVERRIDE.value,
                    )
                )
            ).scalars().all()
        }
        for v in views:
            if v.day in manual and v.day <= today:
                v.actual_parent_id = manual[v.day]
                v.method = DeterminationMethod.MANUAL_OVERRIDE.value
    summary = tracker.summarize(views, fam.parent_a_id, fam.parent_b_id, until=today)
    return CustodyDaysResponse(
        timezone=tz,
        parent_a_id=fam.parent_a_id,
        parent_b_id=fam.parent_b_id,
        days=[CustodyDayOut(day=v.day, planned_parent_id=v.planned_parent_id,
                            actual_parent_id=v.actual_parent_id, method=v.method,
                            disputed=v.disputed) for v in views],
        planned_overnights={k: v for k, v in summary["planned"].items() if k},
        actual_overnights_to_date={k: v for k, v in summary["actual"].items() if k},
        missed_days=summary["missed_days"],
        disputed_days=summary["disputed_days"],
    )


# ---------------------------------------------------------------------------
# Schedule change requests (swaps that actually change the schedule)
# ---------------------------------------------------------------------------

class ChangeRequestIn(BaseModel):
    start_local: datetime
    end_local: datetime
    with_parent: str = "me"  # "me" | "other": who has the children in this window
    reason: str
    expires_in_hours: int = 72


class ChangeResponseIn(BaseModel):
    approve: bool
    note: Optional[str] = None


class ChangeRequestOut(BaseModel):
    id: str
    status: str
    requested_by: str
    custodial_parent_id: str
    start_local: datetime
    end_local: datetime
    reason: str
    expires_at: datetime
    response_note: Optional[str] = None


def _to_utc_naive(local: datetime, tz: str) -> datetime:
    from datetime import timezone as _tz

    return local.replace(tzinfo=ZoneInfo(tz)).astimezone(_tz.utc).replace(tzinfo=None)


async def _change_out(db, req, fam) -> ChangeRequestOut:
    tz = await schedule_sync.resolve_family_timezone(db, fam)
    return ChangeRequestOut(
        id=req.id, status=req.status, requested_by=req.requested_by,
        custodial_parent_id=req.custodial_parent_id,
        start_local=_local(req.start_at, tz), end_local=_local(req.end_at, tz),
        reason=req.reason, expires_at=req.expires_at, response_note=req.response_note,
    )


async def _apply_family_schedule(db: AsyncSession, fam: FamilyFile) -> None:
    """Regenerate the active agreement's plan (applies approved changes)."""
    from app.models.child import Child
    from app.services import feature_flags
    from app.services.schedule_engine import tracker

    agreement, rules = await schedule_sync.active_schedule(db, fam)
    if rules is None:
        return
    child_ids = [
        str(c.id) for c in (
            await db.execute(select(Child).where(Child.family_file_id == fam.id, Child.status == "active"))
        ).scalars().all()
    ]
    today = schedule_sync.local_today(await schedule_sync.resolve_family_timezone(db, fam))
    await schedule_sync.materialize(
        db, fam, agreement, rules, child_ids, fam.parent_a_id,
        start=today, end=today + timedelta(days=schedule_sync.HORIZON_DAYS),
    )
    if await feature_flags.is_enabled(db, fam.id, "custody_tracker_v2"):
        await tracker.rebuild_day_records(
            db, fam, child_ids, today - timedelta(days=1), today + timedelta(days=schedule_sync.HORIZON_DAYS)
        )


@router.post("/family-files/{family_file_id}/change-requests", response_model=ChangeRequestOut)
async def create_change_request(
    family_file_id: str,
    body: ChangeRequestIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ChangeRequestOut:
    from app.models.schedule_change_request import ScheduleChangeRequest
    from app.services.notification_service import NotificationService

    fam = await _family_for_parent(db, family_file_id, current_user)
    await _require_schedule_v2(db, fam.id)
    if not fam.parent_b_id:
        raise HTTPException(status_code=409, detail="The other parent hasn't joined yet.")
    await _ensure_v2(db, fam)
    if (await schedule_sync.active_schedule(db, fam))[1] is None:
        # Approving it would change nothing: say so instead of a silent no-op.
        raise HTTPException(
            status_code=409,
            detail="Your family doesn't have a regular schedule yet. Activate a parenting "
                   "agreement (or set up recurring handoffs) first.",
        )
    if body.with_parent not in ("me", "other"):
        raise HTTPException(status_code=400, detail="with_parent must be 'me' or 'other'")
    if not body.reason.strip() or len(body.reason) > 1000:
        raise HTTPException(status_code=400, detail="Add a short reason (up to 1000 characters).")
    tz = await schedule_sync.resolve_family_timezone(db, fam)
    start_at, end_at = _to_utc_naive(body.start_local, tz), _to_utc_naive(body.end_local, tz)
    if end_at <= start_at or (end_at - start_at) > timedelta(days=60):
        raise HTTPException(status_code=400, detail="Choose an end after the start, up to 60 days.")
    if end_at <= datetime.utcnow():
        raise HTTPException(status_code=400, detail="That time has already passed.")

    other_id = fam.parent_b_id if current_user.id == fam.parent_a_id else fam.parent_a_id
    req = ScheduleChangeRequest(
        family_file_id=fam.id,
        requested_by=current_user.id,
        custodial_parent_id=current_user.id if body.with_parent == "me" else other_id,
        start_at=start_at, end_at=end_at, reason=body.reason.strip(),
        expires_at=datetime.utcnow() + timedelta(hours=max(1, min(body.expires_in_hours, 24 * 14))),
    )
    db.add(req)
    await db.commit()
    try:
        await NotificationService().create(
            db, user_id=other_id, notification_type="agreement_change",
            title="Schedule change request",
            body=f"{current_user.first_name or 'Your co-parent'} asked to change the schedule "
                 f"{_local(start_at, tz):%a %b %-d, %-I:%M %p} – {_local(end_at, tz):%a %b %-d, %-I:%M %p}.",
            action_url=f"/schedule?change={req.id}", family_file_id=fam.id,
        )
    except Exception:
        pass  # notification is best-effort; the request is saved
    return await _change_out(db, req, fam)


@router.post("/change-requests/{request_id}/respond", response_model=ChangeRequestOut)
async def respond_change_request(
    request_id: str,
    body: ChangeResponseIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ChangeRequestOut:
    from app.models.schedule_change_request import ScheduleChangeRequest
    from app.services.notification_service import NotificationService

    req = (
        await db.execute(select(ScheduleChangeRequest).where(ScheduleChangeRequest.id == request_id))
    ).scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Not found")
    fam = await _family_for_parent(db, req.family_file_id, current_user)
    if current_user.id == req.requested_by:
        raise HTTPException(status_code=403, detail="The other parent responds to this request.")
    if req.status != "pending":
        raise HTTPException(status_code=409, detail=f"This request is already {req.status}.")
    if req.expires_at <= datetime.utcnow():
        req.status = "expired"
        await db.commit()
        raise HTTPException(status_code=409, detail="This request has expired.")

    req.status = "approved" if body.approve else "declined"
    req.responded_by, req.responded_at = current_user.id, datetime.utcnow()
    req.response_note = (body.note or "").strip()[:1000] or None
    if body.approve:
        await _apply_family_schedule(db, fam)
    await db.commit()
    try:
        await NotificationService().create(
            db, user_id=req.requested_by, notification_type="agreement_change",
            title=f"Schedule change {req.status}",
            body=f"Your schedule change request was {req.status}.",
            action_url=f"/schedule?change={req.id}", family_file_id=fam.id,
        )
    except Exception:
        pass
    return await _change_out(db, req, fam)


@router.post("/change-requests/{request_id}/cancel", response_model=ChangeRequestOut)
async def cancel_change_request(
    request_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ChangeRequestOut:
    """The requester withdraws a pending or approved change (future windows only)."""
    from app.models.schedule_change_request import ScheduleChangeRequest

    req = (
        await db.execute(select(ScheduleChangeRequest).where(ScheduleChangeRequest.id == request_id))
    ).scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Not found")
    fam = await _family_for_parent(db, req.family_file_id, current_user)
    if current_user.id != req.requested_by:
        raise HTTPException(status_code=403, detail="Only the parent who asked can withdraw it.")
    if req.status not in ("pending", "approved") or req.start_at <= datetime.utcnow():
        raise HTTPException(status_code=409, detail="This request can't be withdrawn now.")
    was_approved = req.status == "approved"
    req.status = "cancelled"
    if was_approved:
        await _apply_family_schedule(db, fam)
    await db.commit()
    return await _change_out(db, req, fam)


@router.get("/family-files/{family_file_id}/change-requests", response_model=List[ChangeRequestOut])
async def list_change_requests(
    family_file_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[ChangeRequestOut]:
    from app.models.schedule_change_request import ScheduleChangeRequest

    fam = await _family_for_parent(db, family_file_id, current_user)
    rows = (
        await db.execute(
            select(ScheduleChangeRequest)
            .where(ScheduleChangeRequest.family_file_id == fam.id)
            .order_by(ScheduleChangeRequest.created_at.desc())
            .limit(100)
        )
    ).scalars().all()
    now = datetime.utcnow()
    for r in rows:
        if r.status == "pending" and r.expires_at <= now:
            r.status = "expired"
    await db.commit()
    return [await _change_out(db, r, fam) for r in rows]


# ---------------------------------------------------------------------------
# Private calendar feed (Google / Apple / Outlook subscribe by URL)
# ---------------------------------------------------------------------------

from fastapi import Request  # noqa: E402
from fastapi.responses import Response  # noqa: E402


def _feed_sig(user_id: str, family_file_id: str, generation: int = 0) -> str:
    import hashlib
    import hmac

    from app.core.config import settings

    # Generation 0 signs exactly like the original links, so they keep working
    # until the parent resets their link for the first time.
    msg = f"ics-feed|{user_id}|{family_file_id}"
    if generation:
        msg += f"|{generation}"
    return hmac.new(settings.SECRET_KEY.encode(), msg.encode(), hashlib.sha256).hexdigest()[:32]


def make_feed_token(user_id: str, family_file_id: str, generation: int = 0) -> str:
    import base64

    ids = base64.urlsafe_b64encode(f"{user_id}:{family_file_id}".encode()).decode().rstrip("=")
    return f"{ids}.{_feed_sig(user_id, family_file_id, generation)}"


def _split_feed_token(token: str):
    """(user_id, family_file_id, sig) from a token, or None. Not yet verified."""
    import base64

    try:
        ids, sig = token.rsplit(".", 1)
        user_id, family_file_id = base64.urlsafe_b64decode(ids + "=" * (-len(ids) % 4)).decode().split(":", 1)
    except Exception:
        return None
    return user_id, family_file_id, sig


async def _feed_key(db: AsyncSession, user_id: str, family_file_id: str):
    from app.models.calendar_feed_key import CalendarFeedKey

    return (
        await db.execute(
            select(CalendarFeedKey).where(
                CalendarFeedKey.user_id == user_id, CalendarFeedKey.family_file_id == family_file_id
            )
        )
    ).scalar_one_or_none()


async def _verify_feed_token(db: AsyncSession, token: str):
    import hmac

    parts = _split_feed_token(token)
    if not parts:
        return None
    user_id, family_file_id, sig = parts
    key = await _feed_key(db, user_id, family_file_id)
    generation = key.generation if key else 0
    if not hmac.compare_digest(sig, _feed_sig(user_id, family_file_id, generation)):
        return None
    return user_id, family_file_id


def _ics_escape(text: str) -> str:
    return (text or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _ics_dt(dt: datetime) -> str:
    return dt.strftime("%Y%m%dT%H%M%SZ")


class FeedOut(BaseModel):
    url: str
    rotated_at: Optional[datetime] = None  # naive UTC; when the link was last reset


def _feed_out(request: Request, user_id: str, family_file_id: str, key) -> FeedOut:
    token = make_feed_token(user_id, family_file_id, key.generation if key else 0)
    base = str(request.base_url).rstrip("/")
    return FeedOut(
        url=f"{base}/api/v1/schedule-v2/ics/{token}.ics",
        rotated_at=key.rotated_at if key else None,
    )


@router.get("/family-files/{family_file_id}/calendar-feed", response_model=FeedOut)
async def calendar_feed_url(
    family_file_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> FeedOut:
    """Your private subscribe-by-URL link for this family's schedule."""
    await _family_for_parent(db, family_file_id, current_user)
    key = await _feed_key(db, current_user.id, family_file_id)
    return _feed_out(request, current_user.id, family_file_id, key)


@router.post("/family-files/{family_file_id}/calendar-feed/rotate", response_model=FeedOut)
async def rotate_calendar_feed(
    family_file_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> FeedOut:
    """Reset your private link: the old URL stops working, a new one is returned.

    Only affects the caller's own link; the other parent's link is unchanged.
    """
    from app.models.calendar_feed_key import CalendarFeedKey

    await _family_for_parent(db, family_file_id, current_user)
    key = await _feed_key(db, current_user.id, family_file_id)
    if key is None:
        key = CalendarFeedKey(user_id=current_user.id, family_file_id=family_file_id, generation=0)
        db.add(key)
    key.generation = (key.generation or 0) + 1
    key.rotated_at = datetime.utcnow()
    await db.commit()
    return _feed_out(request, current_user.id, family_file_id, key)


@router.get("/ics/{token}.ics")
async def calendar_feed(token: str, db: AsyncSession = Depends(get_db)) -> Response:
    """iCalendar feed: handoffs and who has the children, -30 to +120 days.

    No login (calendar apps can't send one); the signed token identifies the
    parent and family, and membership is re-checked on every fetch so a parent
    who leaves the family stops receiving it.
    """
    from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance

    parsed = await _verify_feed_token(db, token)
    if not parsed:
        raise HTTPException(status_code=404, detail="Not found")
    user_id, family_file_id = parsed
    fam = (await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))).scalar_one_or_none()
    if not fam or user_id not in (fam.parent_a_id, fam.parent_b_id):
        raise HTTPException(status_code=404, detail="Not found")

    names = {}
    for uid in (fam.parent_a_id, fam.parent_b_id):
        if uid:
            u = (await db.execute(select(User).where(User.id == uid))).scalar_one_or_none()
            names[uid] = "you" if uid == user_id else ((u.first_name if u else None) or "the other parent")

    now = datetime.utcnow()
    lo, hi = now - timedelta(days=30), now + timedelta(days=120)
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CommonGround//Schedule//EN",
        "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:CommonGround schedule",
        "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
    ]
    stamp = _ics_dt(now)

    intervals = (
        await db.execute(
            select(CustodyInterval).where(
                CustodyInterval.family_file_id == fam.id, CustodyInterval.status == "active",
                CustodyInterval.end_at > lo, CustodyInterval.start_at < hi,
            ).order_by(CustodyInterval.start_at)
        )
    ).scalars().all()
    for iv in intervals:
        who = names.get(iv.custodial_parent_id, "the other parent")
        label = "Kids with you" if who == "you" else f"Kids with {who}"
        if iv.source.startswith("holiday:"):
            label += f" ({iv.source.split(':', 1)[1]})"
        lines += ["BEGIN:VEVENT", f"UID:interval-{iv.id}@commonground", f"DTSTAMP:{stamp}",
                  f"DTSTART:{_ics_dt(iv.start_at)}", f"DTEND:{_ics_dt(iv.end_at)}",
                  f"SUMMARY:{_ics_escape(label)}", "TRANSP:TRANSPARENT", "END:VEVENT"]

    rows = (
        await db.execute(
            select(CustodyExchangeInstance, CustodyExchange)
            .join(CustodyExchange, CustodyExchange.id == CustodyExchangeInstance.exchange_id)
            .where(
                CustodyExchange.family_file_id == fam.id,
                CustodyExchangeInstance.status != "cancelled",
                CustodyExchangeInstance.scheduled_time >= lo,
                CustodyExchangeInstance.scheduled_time < hi,
            )
        )
    ).all()
    for inst, series in rows:
        frm = names.get(series.from_parent_id, "the other parent")
        to = names.get(series.to_parent_id, "the other parent")
        summary = f"Handoff: {frm} → {to}"
        end = inst.scheduled_time + timedelta(minutes=series.duration_minutes or 30)
        lines += ["BEGIN:VEVENT", f"UID:handoff-{inst.id}@commonground", f"DTSTAMP:{stamp}",
                  f"DTSTART:{_ics_dt(inst.scheduled_time)}", f"DTEND:{_ics_dt(end)}",
                  f"SUMMARY:{_ics_escape(summary)}"]
        if series.location:
            lines.append(f"LOCATION:{_ics_escape(series.location)}")
        lines += ["BEGIN:VALARM", "TRIGGER:-PT1H", "ACTION:DISPLAY",
                  f"DESCRIPTION:{_ics_escape(summary)}", "END:VALARM", "END:VEVENT"]

    lines.append("END:VCALENDAR")
    return Response(
        "\r\n".join(lines) + "\r\n", media_type="text/calendar; charset=utf-8",
        headers={"Cache-Control": "private, max-age=900"},
    )
