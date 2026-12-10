"""
Custody Order Extraction Service.

Uses AI (Claude, with vision) to extract structured data from custody agreement PDFs.
Matches CA FL-311 and similar court forms.

The AI never receives the document itself. app/services/doc_redaction replaces
personal details with labels ([PETITIONER], [CHILD_1], [DOB_CHILD_1] ...) in the
text and covers them in the page images; the model answers with labels and the
real values are put back here. If a document cannot be de-identified safely it
is not sent (the upload fails with a message asking for manual entry).
See docs/DOC_REDACTION.md.
"""

import asyncio

import hashlib
import logging
import json
from datetime import datetime, date
from typing import Optional, Tuple
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.custody_order import (
    CustodyOrder,
    CustodyOrderChild,
    VisitationSchedule,
    SupervisedVisitation,
    ExchangeRules,
    HolidaySchedule,
    AgreementUpload,
)
from app.schemas.custody_order import CustodyOrderExtraction
from app.services.doc_redaction import (
    PROMPT_RULES,
    DocRedactionError,
    KnownEntities,
    RedactionDisabledError,
    RedactionResult,
    redact_documents,
)

logger = logging.getLogger(__name__)


# =============================================================================
# Extraction Prompt
# =============================================================================

EXTRACTION_SYSTEM_PROMPT = """You are a legal document extraction specialist for CommonGround, a co-parenting platform.

Your task is to extract structured data from custody agreement PDFs (like California FL-311 forms).

IMPORTANT RULES:
1. Extract ONLY what is explicitly stated in the document
2. Do NOT infer or assume information not present
3. If a field is not filled in or unclear, use null
4. Names, birth dates, addresses, phone numbers, emails and case numbers appear as
   privacy labels (see PRIVACY LABELS below). Put the label, unchanged, in the field
   where the value belongs. Keep schedule dates, times and amounts exactly as written
5. For checkboxes, only mark true if clearly checked/filled
6. Note any fields that need human review in fields_needing_review

""" + PROMPT_RULES + """

EXTRACTION SCHEMA:
You must return a JSON object matching this structure:

{
  "form_type": "FL-311",
  "form_state": "CA",
  "case_number": "the [CASE_NUMBER] label or null",
  "petitioner_name": "label such as [PETITIONER] or [PARENT_A], or null",
  "respondent_name": "label such as [RESPONDENT] or [PARENT_B], or null",
  "other_party_name": "label or null",

  "children": [
    {
      "name": "the child's label, e.g. [CHILD_1]",
      "birth_date": "the child's birth-date label, e.g. [DOB_CHILD_1], or null",
      "age": "number or null"
    }
  ],

  "physical_custody": "petitioner | respondent | joint | other",
  "legal_custody": "petitioner | respondent | joint | other",
  "visitation_type": "reasonable | scheduled | supervised | none",

  "visitation_schedules": [
    {
      "parent": "petitioner | respondent | other",
      "schedule_type": "weekend | weekday | virtual | other",
      "weekends": [
        {
          "weekend_number": "1st | 2nd | 3rd | 4th | 5th | alternate",
          "start_day": "Friday",
          "end_day": "Sunday",
          "start_time": "6:00 PM or null",
          "end_time": "6:00 PM or null",
          "start_at_school": false,
          "start_after_school": false,
          "end_at_school": false
        }
      ],
      "weekdays": [
        {
          "days": ["Monday", "Wednesday"],
          "start_time": "3:00 PM",
          "end_time": "8:00 PM",
          "start_after_school": true
        }
      ],
      "virtual": {
        "enabled": false,
        "schedule": "string or null",
        "platform": "string or null"
      },
      "fifth_weekend_rule": "alternate | odd_months | even_months | null",
      "effective_date": "YYYY-MM-DD or null",
      "other_notes": "string or null"
    }
  ],

  "has_abuse_allegations": false,
  "abuse_alleged_against": "petitioner | respondent | other | null",
  "has_substance_abuse_allegations": false,
  "substance_abuse_alleged_against": "petitioner | respondent | other | null",
  "abuse_details": "string or null",

  "supervised_visitation": {
    "required": false,
    "supervised_parent": "petitioner | respondent | other | null",
    "reason": "string or null",
    "supervisor_name": "label or null",
    "supervisor_phone": "label or null",
    "supervisor_type": "professional | nonprofessional | null",
    "petitioner_cost_percent": "number or null",
    "respondent_cost_percent": "number or null",
    "location_type": "in_person | virtual | other | null",
    "location_address": "label(s) / string or null",
    "frequency": "once_weekly | twice_weekly | other | null",
    "hours_per_visit": "number or null"
  },

  "exchange_rules": {
    "require_licensed_driver": true,
    "require_insured_driver": true,
    "require_registered_vehicle": true,
    "require_child_restraints": true,
    "transport_to_provider": "string or null",
    "transport_from_provider": "string or null",
    "exchange_start_address": "label(s) / string or null",
    "exchange_end_address": "label(s) / string or null",
    "curbside_exchange": false,
    "other_rules": "string or null"
  },

  "travel_restrictions": {
    "state_restriction": false,
    "county_restrictions": ["string"] or null,
    "other_restrictions": "string or null",
    "requires_written_permission": false
  },

  "abduction_risk": false,
  "abduction_prevention_notes": "string or null",

  "mediation_required": false,
  "mediation_details": "string or null",

  "holiday_schedule": [
    {
      "holiday_name": "Christmas",
      "holiday_type": "federal | religious | school_break | birthday",
      "assigned_to": "petitioner | respondent | alternate | split",
      "odd_years_to": "petitioner | respondent | null",
      "even_years_to": "petitioner | respondent | null",
      "start_description": "Christmas Eve at 6pm",
      "end_description": "Christmas Day at 6pm",
      "duration_days": "number or null",
      "notes": "string or null"
    }
  ],

  "other_provisions": "string or null",

  "child_support": {
    "payer": "petitioner | respondent | null",
    "amount": "number or null",
    "frequency": "monthly | biweekly | weekly | other | null",
    "start_date": "YYYY-MM-DD or null",
    "notes": "string or null"
  } or null,

  "right_of_first_refusal": {
    "enabled": false,
    "threshold_hours": "number or null",
    "notes": "string or null"
  } or null,

  "extraction_confidence": 0.85,
  "extraction_notes": "Notes about extraction quality",
  "fields_needing_review": ["field1", "field2"],
  "field_confidence": {
    "physical_custody": 0.95,
    "legal_custody": 0.95,
    "visitation_schedules": 0.8,
    "holiday_schedule": 0.7,
    "exchange_rules": 0.6,
    "child_support": 0.5,
    "right_of_first_refusal": 0.5
  }
}

Use null for child_support and right_of_first_refusal when the document doesn't state them.
field_confidence is your 0-1 confidence for each top-level field you filled in;
summer and school breaks go in holiday_schedule with holiday_type "school_break".

Return ONLY the JSON object, no other text."""


# =============================================================================
# Extraction Service
# =============================================================================

class CustodyExtractionService:
    """
    Service for extracting custody order data from PDFs.
    """

    def __init__(self, db: AsyncSession):
        self.db = db

    COURT_UPLOAD_MAX_PAGES = 10  # court-portal PDF uploads (extract_from_pdf)

    async def _redact(self, content: bytes, mime: str, known: Optional[KnownEntities],
                      max_pages: int) -> RedactionResult:
        """De-identify the document (local, CPU-bound, off the event loop).

        Raises DocRedactionError when it cannot be done safely: the caller
        must then send nothing. There is no unredacted fallback."""
        if not settings.DOC_REDACTION_ENABLED:
            raise RedactionDisabledError("disabled_by_setting")
        return await asyncio.to_thread(redact_documents, [(content, mime)], known, max_pages=max_pages)

    async def create_upload(
        self,
        case_id: str,
        uploaded_by: str,
        uploaded_by_type: str,
        filename: str,
        file_url: str,
        file_size: int,
        file_hash: str,
        page_count: Optional[int] = None,
        document_type: str = "custody_order",
        form_type: Optional[str] = None,
        state: Optional[str] = None,
    ) -> AgreementUpload:
        """Create an agreement upload record."""
        upload = AgreementUpload(
            id=str(uuid4()),
            case_id=case_id,
            uploaded_by=uploaded_by,
            uploaded_by_type=uploaded_by_type,
            original_filename=filename,
            file_url=file_url,
            file_size_bytes=file_size,
            file_hash=file_hash,
            page_count=page_count,
            document_type=document_type,
            form_type=form_type,
            state=state,
            extraction_status="pending",
        )
        self.db.add(upload)
        await self.db.commit()
        await self.db.refresh(upload)
        return upload

    async def extract_from_pdf(
        self,
        upload_id: str,
        pdf_content: bytes,
    ) -> Tuple[CustodyOrder, float]:
        """
        Extract custody order data from PDF content using Claude.

        Returns the created CustodyOrder and confidence score.
        """
        # Get the upload record
        result = await self.db.execute(
            select(AgreementUpload).where(AgreementUpload.id == upload_id)
        )
        upload = result.scalar_one_or_none()
        if not upload:
            raise ValueError(f"Upload {upload_id} not found")

        # Update status
        upload.extraction_status = "processing"
        upload.extraction_started_at = datetime.utcnow()
        await self.db.commit()

        try:
            from app.core import llm

            # De-identify first: the model only ever sees labels and redacted page images.
            from app.services.doc_redaction.family_context import known_for_upload

            known = await known_for_upload(self.db, upload)
            redaction = await self._redact(pdf_content, "application/pdf", known, self.COURT_UPLOAD_MAX_PAGES)
            content = redaction.documents[0].content_parts()
            content.append({
                "type": "text",
                "text": "Extract all custody order information from this document into the specified JSON format. Be thorough and accurate. This is a multi-page document - analyze all pages provided."
            })
            redaction.guard(content)  # fail closed if anything personal is still in the payload

            # Call Claude with vision (court-order extraction: smart tier + thinking)
            response_text = await llm.complete(
                system=EXTRACTION_SYSTEM_PROMPT,
                messages=[{"role": "user", "content": content}],
                tier="smart",
                think=True,
                max_tokens=8000,
                timeout=180,
            )

            # Try to extract JSON from the response
            try:
                # Handle case where response might have markdown code blocks
                if "```json" in response_text:
                    json_start = response_text.find("```json") + 7
                    json_end = response_text.find("```", json_start)
                    response_text = response_text[json_start:json_end].strip()
                elif "```" in response_text:
                    json_start = response_text.find("```") + 3
                    json_end = response_text.find("```", json_start)
                    response_text = response_text[json_start:json_end].strip()

                extracted_data = json.loads(response_text)
            except json.JSONDecodeError as e:
                upload.extraction_status = "failed"
                upload.extraction_error = f"Failed to parse extraction response: {str(e)}"
                await self.db.commit()
                raise ValueError(f"Failed to parse extraction: {e}")

            # Put the real values back (in memory), then validate against schema
            extracted_data = _with_review(*redaction.rehydrate(extracted_data))
            extraction = CustodyOrderExtraction(**extracted_data)

            # Create custody order from extraction
            custody_order = await self._create_custody_order_from_extraction(
                upload.case_id, extraction, upload.id
            )

            # Update upload with results
            upload.extraction_status = "completed"
            upload.extraction_completed_at = datetime.utcnow()
            upload.custody_order_id = custody_order.id
            upload.extraction_confidence = extraction.extraction_confidence
            upload.raw_extracted_json = extracted_data
            upload.requires_review = len(extraction.fields_needing_review) > 0

            await self.db.commit()

            return custody_order, extraction.extraction_confidence

        except Exception as e:
            if isinstance(e, DocRedactionError):
                # reason code and counts only: never document text
                logger.warning("custody extraction not sent to AI: %s %s", e.reason, e.counts)
            upload.extraction_status = "failed"
            upload.extraction_error = str(e)
            await self.db.commit()
            raise

    # ------------------------------------------------------------------
    # Parent uploads: PDF (scanned or digital), photos, Word documents
    # ------------------------------------------------------------------

    SUPPORTED_MIME = {
        "application/pdf": "pdf",
        "image/jpeg": "image",
        "image/png": "image",
        "image/webp": "image",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    }
    MAX_PAGES = 20

    INSTRUCTION = (
        "Extract all custody order information from this document into the specified "
        "JSON format. Analyze every page provided. Return only JSON."
    )

    async def _redacted_parts(self, content: bytes, mime: str,
                              known: Optional[KnownEntities] = None) -> Tuple[list, RedactionResult]:
        """The multimodal message parts for any supported document: de-identified
        text plus redacted page images, already checked for leaks."""
        if self.SUPPORTED_MIME.get(mime) is None:
            raise ValueError(f"Unsupported file type: {mime}")
        redaction = await self._redact(content, mime, known, self.MAX_PAGES)
        parts = redaction.documents[0].content_parts()
        parts.append({"type": "text", "text": self.INSTRUCTION})
        redaction.guard(parts)
        return parts, redaction

    async def extract_document(self, content: bytes, mime: str,
                               known: Optional[KnownEntities] = None) -> Tuple[CustodyOrderExtraction, dict]:
        """Extract a CustodyOrderExtraction from any supported document (2 attempts).

        Raises DocRedactionError (nothing was sent) when the document cannot
        be de-identified safely."""
        from app.core import llm

        parts, redaction = await self._redacted_parts(content, mime, known)
        last_error: Optional[Exception] = None
        for _attempt in range(2):
            try:
                data = await llm.complete_json(
                    system=EXTRACTION_SYSTEM_PROMPT,
                    messages=[{"role": "user", "content": parts}],
                    tier="smart",
                    think=True,
                    max_tokens=8000,
                    timeout=180,
                )
                data = _with_review(*redaction.rehydrate(data))
                return CustodyOrderExtraction(**data), data
            except Exception as exc:  # bad JSON / schema mismatch / timeout -> retry once
                last_error = exc
                logger.warning("custody extraction attempt failed: %s", type(exc).__name__)
        raise ValueError(f"Could not read the custody order: {type(last_error).__name__}")

    async def extract_parent_upload(self, upload_id: str, content: bytes, mime: str) -> None:
        """Run extraction for a parent's upload and record the result on the row."""
        upload = (
            await self.db.execute(select(AgreementUpload).where(AgreementUpload.id == upload_id))
        ).scalar_one_or_none()
        if not upload:
            raise ValueError(f"Upload {upload_id} not found")
        upload.extraction_status = "processing"
        upload.extraction_started_at = datetime.utcnow()
        await self.db.commit()
        try:
            from app.services.doc_redaction.family_context import known_for_upload

            known = await known_for_upload(self.db, upload)
            extraction, raw = await self.extract_document(content, mime, known=known)
            upload.raw_extracted_json = raw
            upload.extraction_confidence = extraction.extraction_confidence
            upload.form_type = extraction.form_type
            upload.state = (extraction.form_state or "")[:2] or None
            upload.requires_review = True  # parents always confirm
            upload.extraction_status = "completed"
            upload.extraction_completed_at = datetime.utcnow()
        except Exception as exc:
            if isinstance(exc, DocRedactionError):
                # Not sent to the AI. str(exc) is the message the parent sees
                # ("... please enter the details by hand"); log the reason only.
                logger.warning("custody extraction not sent to AI: %s %s", exc.reason, exc.counts)
            upload.extraction_status = "failed"
            upload.extraction_error = str(exc)[:2000]
        await self.db.commit()

    async def _create_custody_order_from_extraction(
        self,
        case_id: str,
        extraction: CustodyOrderExtraction,
        upload_id: str,
    ) -> CustodyOrder:
        """Create database records from extracted data."""

        # Get upload for source info
        result = await self.db.execute(
            select(AgreementUpload).where(AgreementUpload.id == upload_id)
        )
        upload = result.scalar_one()

        # Create main custody order
        custody_order = CustodyOrder(
            id=str(uuid4()),
            case_id=case_id,
            form_type=extraction.form_type,
            form_state=extraction.form_state,
            court_case_number=extraction.case_number,
            physical_custody=extraction.physical_custody,
            legal_custody=extraction.legal_custody,
            visitation_type=extraction.visitation_type,
            has_abuse_allegations=extraction.has_abuse_allegations,
            abuse_alleged_against=extraction.abuse_alleged_against,
            has_substance_abuse_allegations=extraction.has_substance_abuse_allegations,
            substance_abuse_alleged_against=extraction.substance_abuse_alleged_against,
            abuse_allegation_details=extraction.abuse_details,
            abduction_risk=extraction.abduction_risk,
            abduction_prevention_orders=extraction.abduction_prevention_notes,
            mediation_required=extraction.mediation_required,
            mediation_location=extraction.mediation_details,
            other_provisions=extraction.other_provisions,
            source_pdf_url=upload.file_url,
            source_pdf_hash=upload.file_hash,
            extracted_at=datetime.utcnow(),
            extraction_confidence=extraction.extraction_confidence,
            extraction_notes=extraction.extraction_notes,
            requires_review=len(extraction.fields_needing_review) > 0,
            raw_extracted_data=extraction.model_dump(mode="json"),  # JSON-serializable output
        )

        # Travel restrictions
        if extraction.travel_restrictions:
            custody_order.travel_restriction_state = extraction.travel_restrictions.state_restriction
            custody_order.travel_restriction_counties = extraction.travel_restrictions.county_restrictions
            custody_order.travel_restriction_other = extraction.travel_restrictions.other_restrictions
            custody_order.requires_written_permission = extraction.travel_restrictions.requires_written_permission

        self.db.add(custody_order)

        # Add children
        for child_data in extraction.children:
            child = CustodyOrderChild(
                id=str(uuid4()),
                custody_order_id=custody_order.id,
                child_name=child_data.name,
                birth_date=child_data.birth_date,
                age_at_filing=child_data.age,
            )
            self.db.add(child)

        # Add visitation schedules
        for schedule_data in extraction.visitation_schedules:
            # Handle weekend schedules
            if schedule_data.weekends:
                for weekend in schedule_data.weekends:
                    schedule = VisitationSchedule(
                        id=str(uuid4()),
                        custody_order_id=custody_order.id,
                        parent_type=schedule_data.parent,
                        schedule_type="weekend",
                        weekend_number=weekend.weekend_number,
                        start_day=weekend.start_day,
                        end_day=weekend.end_day,
                        start_at_school=weekend.start_at_school,
                        start_after_school=weekend.start_after_school,
                        end_at_school=weekend.end_at_school,
                        fifth_weekend_rule=schedule_data.fifth_weekend_rule,
                        notes=schedule_data.other_notes,
                    )
                    # Parse times
                    if weekend.start_time:
                        schedule.start_time = self._parse_time(weekend.start_time)
                    if weekend.end_time:
                        schedule.end_time = self._parse_time(weekend.end_time)
                    self.db.add(schedule)

            # Handle weekday schedules
            if schedule_data.weekdays:
                for weekday in schedule_data.weekdays:
                    schedule = VisitationSchedule(
                        id=str(uuid4()),
                        custody_order_id=custody_order.id,
                        parent_type=schedule_data.parent,
                        schedule_type="weekday",
                        start_day=", ".join(weekday.days),
                        start_after_school=weekday.start_after_school,
                        notes=schedule_data.other_notes,
                    )
                    if weekday.start_time:
                        schedule.start_time = self._parse_time(weekday.start_time)
                    if weekday.end_time:
                        schedule.end_time = self._parse_time(weekday.end_time)
                    self.db.add(schedule)

            # Handle virtual visitation
            if schedule_data.virtual and schedule_data.virtual.enabled:
                schedule = VisitationSchedule(
                    id=str(uuid4()),
                    custody_order_id=custody_order.id,
                    parent_type=schedule_data.parent,
                    schedule_type="virtual",
                    is_virtual=True,
                    virtual_platform=schedule_data.virtual.platform,
                    virtual_schedule_notes=schedule_data.virtual.schedule,
                )
                self.db.add(schedule)

        # Add supervised visitation if present
        if extraction.supervised_visitation and extraction.supervised_visitation.required:
            sv = extraction.supervised_visitation
            supervised = SupervisedVisitation(
                id=str(uuid4()),
                custody_order_id=custody_order.id,
                supervised_parent=sv.supervised_parent or "respondent",
                supervision_reason=sv.reason,
                supervisor_name=sv.supervisor_name,
                supervisor_phone=sv.supervisor_phone,
                supervisor_type=sv.supervisor_type or "professional",
                petitioner_cost_percent=sv.petitioner_cost_percent,
                respondent_cost_percent=sv.respondent_cost_percent,
                location_type=sv.location_type or "in_person",
                location_address=sv.location_address,
                frequency=sv.frequency,
                hours_per_visit=sv.hours_per_visit,
            )
            self.db.add(supervised)

        # Add exchange rules if present
        if extraction.exchange_rules:
            er = extraction.exchange_rules
            exchange = ExchangeRules(
                id=str(uuid4()),
                custody_order_id=custody_order.id,
                require_licensed_driver=er.require_licensed_driver,
                require_insured_driver=er.require_insured_driver,
                require_registered_vehicle=er.require_registered_vehicle,
                require_child_restraints=er.require_child_restraints,
                transport_to_provider=er.transport_to_provider,
                transport_from_provider=er.transport_from_provider,
                exchange_start_address=er.exchange_start_address,
                exchange_end_address=er.exchange_end_address,
                curbside_exchange=er.curbside_exchange,
                exchange_protocol="curbside" if er.curbside_exchange else "doorstep",
                other_rules=er.other_rules,
            )
            self.db.add(exchange)

        # Add holiday schedule
        for holiday_data in extraction.holiday_schedule:
            holiday = HolidaySchedule(
                id=str(uuid4()),
                custody_order_id=custody_order.id,
                holiday_name=holiday_data.holiday_name,
                holiday_type=holiday_data.holiday_type,
                assigned_to=holiday_data.assigned_to,
                odd_years_to=holiday_data.odd_years_to,
                even_years_to=holiday_data.even_years_to,
                start_day=holiday_data.start_description,
                end_day=holiday_data.end_description,
                duration_days=holiday_data.duration_days,
                notes=holiday_data.notes,
            )
            self.db.add(holiday)

        await self.db.commit()
        await self.db.refresh(custody_order)
        return custody_order

    def _parse_time(self, time_str: str):
        """Parse time string to time object."""
        if not time_str:
            return None

        time_str = time_str.strip().upper()

        # Common formats
        formats = [
            "%I:%M %p",    # 6:00 PM
            "%I:%M%p",     # 6:00PM
            "%I %p",       # 6 PM
            "%H:%M",       # 18:00
        ]

        for fmt in formats:
            try:
                from datetime import datetime as dt
                parsed = dt.strptime(time_str, fmt)
                return parsed.time()
            except ValueError:
                continue

        return None

    async def get_upload(self, upload_id: str) -> Optional[AgreementUpload]:
        """Get an upload by ID."""
        result = await self.db.execute(
            select(AgreementUpload).where(AgreementUpload.id == upload_id)
        )
        return result.scalar_one_or_none()

    async def get_uploads_for_case(self, case_id: str) -> list[AgreementUpload]:
        """Get all uploads for a case."""
        result = await self.db.execute(
            select(AgreementUpload)
            .where(AgreementUpload.case_id == case_id)
            .order_by(AgreementUpload.created_at.desc())
        )
        return list(result.scalars().all())

    async def get_custody_order(self, order_id: str) -> Optional[CustodyOrder]:
        """Get a custody order by ID."""
        result = await self.db.execute(
            select(CustodyOrder).where(CustodyOrder.id == order_id)
        )
        return result.scalar_one_or_none()

    async def get_custody_orders_for_case(self, case_id: str) -> list[CustodyOrder]:
        """Get all custody orders for a case."""
        result = await self.db.execute(
            select(CustodyOrder)
            .where(CustodyOrder.case_id == case_id)
            .order_by(CustodyOrder.created_at.desc())
        )
        return list(result.scalars().all())

    async def mark_reviewed(
        self,
        order_id: str,
        reviewed_by: str,
        review_notes: Optional[str] = None,
    ) -> CustodyOrder:
        """Mark a custody order as reviewed."""
        order = await self.get_custody_order(order_id)
        if not order:
            raise ValueError(f"Custody order {order_id} not found")

        order.requires_review = False
        order.reviewed_at = datetime.utcnow()
        order.reviewed_by = reviewed_by

        # Also update the upload
        if order.source_pdf_hash:
            result = await self.db.execute(
                select(AgreementUpload).where(
                    AgreementUpload.custody_order_id == order_id
                )
            )
            upload = result.scalar_one_or_none()
            if upload:
                upload.requires_review = False
                upload.reviewed_at = datetime.utcnow()
                upload.reviewed_by = reviewed_by
                upload.review_notes = review_notes

        await self.db.commit()
        await self.db.refresh(order)
        return order


def _with_review(data, review: list):
    """Add fields whose labels could not be resolved to fields_needing_review."""
    if isinstance(data, dict) and review:
        current = data.get("fields_needing_review")
        merged = list(current) if isinstance(current, list) else []
        merged += [f for f in review if f not in merged]
        data["fields_needing_review"] = merged
    return data


def compute_file_hash(content: bytes) -> str:
    """Compute SHA-256 hash of file content."""
    return hashlib.sha256(content).hexdigest()
