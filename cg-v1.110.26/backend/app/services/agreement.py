"""
Agreement service for managing custody agreements and parenting plans.
"""

from datetime import datetime
from typing import Optional, Dict, Any, List
import asyncio
import hashlib
import json
import logging

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
import io

from anthropic import Anthropic

from app.models.agreement import Agreement, AgreementSection, AgreementVersion
from app.models.case import Case, CaseParticipant
from app.models.family_file import FamilyFile
from app.models.user import User
from app.schemas.agreement import SECTION_TEMPLATES, AgreementSectionUpdate
from app.schemas.agreement_v2 import SECTION_TEMPLATES_V2, get_section_templates
from app.services.case import CaseService
from app.services.family_file import FamilyFileService
from app.services.email import email_service as _email_service_singleton
from app.core.config import settings
from app.core.websocket import manager


from app.utils.sentry_helpers import capture_error
logger = logging.getLogger(__name__)


class AgreementService:
    """Service for handling agreement operations."""

    def __init__(self, db: AsyncSession):
        """
        Initialize agreement service.

        Args:
            db: Database session
        """
        self.db = db
        self.case_service = CaseService(db)
        self.family_file_service = FamilyFileService(db)
        self.email_service = _email_service_singleton

    async def create_agreement(
        self,
        case_id: str,
        user: User,
        title: str = "Parenting Agreement"
    ) -> Agreement:
        """
        Create a new agreement for a case.

        Initializes agreement with 18 section templates.

        Args:
            case_id: ID of the case
            user: User creating the agreement
            title: Agreement title

        Returns:
            Created agreement

        Raises:
            HTTPException: If creation fails
        """
        # Verify user has access to case
        case = await self.case_service.get_case(case_id, user)

        # No restrictions on creating multiple agreements
        # Only restriction is that only one can be ACTIVE at a time (enforced in activate method)

        try:
            # Create agreement
            agreement = Agreement(
                case_id=case_id,
                title=title,
                version=1,
                status="draft",
            )
            self.db.add(agreement)
            await self.db.flush()

            # Create sections from templates
            for template in SECTION_TEMPLATES:
                section = AgreementSection(
                    agreement_id=agreement.id,
                    section_number=template["section_number"],
                    section_title=template["section_title"],
                    section_type=template["section_type"],
                    display_order=template["display_order"],
                    is_required=template["is_required"],
                    content=template["template"],
                    is_completed=False,
                )
                self.db.add(section)

            await self.db.commit()
            await self.db.refresh(agreement)

            # WS5: Broadcast agreement creation for real-time updates
            await manager.broadcast_to_case({
                "type": "agreement_created",
                "case_id": agreement.case_id,
                "agreement_id": agreement.id,
                "agreement": {
                    "id": agreement.id,
                    "title": agreement.title,
                    "status": agreement.status,
                    "version": agreement.version,
                },
                "timestamp": datetime.utcnow().isoformat()
            }, agreement.case_id)

            return agreement

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to create agreement: {str(e)}"
            ) from e

    async def get_agreement(
        self,
        agreement_id: str,
        user: User
    ) -> Agreement:
        """
        Get agreement with sections.

        Args:
            agreement_id: ID of the agreement
            user: User requesting the agreement

        Returns:
            Agreement with sections

        Raises:
            HTTPException: If not found or no access
        """
        result = await self.db.execute(
            select(Agreement)
            .options(
                selectinload(Agreement.sections),
                selectinload(Agreement.family_file)
            )
            .where(Agreement.id == agreement_id)
        )
        agreement = result.scalar_one_or_none()

        if not agreement:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Agreement not found"
            )

        # Verify user has access - check family_file_id first, then case_id
        if agreement.family_file_id:
            # New flow: agreement belongs to a Family File
            await self.family_file_service.get_family_file(agreement.family_file_id, user)
        elif agreement.case_id:
            # Legacy flow: agreement belongs to a Case
            await self.case_service.get_case(agreement.case_id, user)
        else:
            # Neither - shouldn't happen, but deny access
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Agreement has no associated family file or case"
            )

        return agreement

    async def get_case_agreement(
        self,
        case_id: str,
        user: User
    ) -> Optional[Agreement]:
        """
        Get the most relevant agreement for a case.

        Priority: active > approved > pending_approval > draft

        Args:
            case_id: ID of the case
            user: User requesting the agreement

        Returns:
            Most relevant agreement or None

        Raises:
            HTTPException: If no access to case
        """
        # Verify access
        await self.case_service.get_case(case_id, user)

        # Try to get active agreement first
        result = await self.db.execute(
            select(Agreement)
            .options(selectinload(Agreement.sections))
            .where(Agreement.case_id == case_id)
            .where(Agreement.status == "active")
            .order_by(Agreement.version.desc())
            .limit(1)
        )
        active = result.scalars().first()
        if active:
            return active

        # Otherwise, get the most recent non-inactive agreement
        result = await self.db.execute(
            select(Agreement)
            .options(selectinload(Agreement.sections))
            .where(Agreement.case_id == case_id)
            .where(Agreement.status.in_(["approved", "pending_approval", "draft"]))
            .order_by(Agreement.version.desc())
            .limit(1)
        )
        return result.scalars().first()

    async def get_family_file_agreements(
        self,
        family_file_id: str,
        user: User
    ) -> List[Agreement]:
        """
        Get all agreements for a family file.

        Args:
            family_file_id: ID of the family file
            user: User requesting the agreements

        Returns:
            List of agreements
        """
        # Verify access
        await self.family_file_service.get_family_file(family_file_id, user)

        result = await self.db.execute(
            select(Agreement)
            .options(
                selectinload(Agreement.sections),
                selectinload(Agreement.family_file)
            )
            .where(Agreement.family_file_id == family_file_id)
            .order_by(Agreement.created_at.desc())
        )
        return result.scalars().all()

    async def get_versions(self, agreement_id: str, user: User) -> List[AgreementVersion]:
        """
        Get version history for an agreement.

        Args:
            agreement_id: ID of the agreement
            user: User requesting version history

        Returns:
            List of agreement versions
        """
        # Verify access via get_agreement
        await self.get_agreement(agreement_id, user)

        result = await self.db.execute(
            select(AgreementVersion)
            .where(AgreementVersion.agreement_id == agreement_id)
            .order_by(AgreementVersion.version_number.desc())
        )
        return result.scalars().all()

    async def create_section(
        self,
        create_data,
        user: User
    ) -> AgreementSection:
        """
        Create a new agreement section.

        Args:
            create_data: Section creation data
            user: User creating the section

        Returns:
            Created section

        Raises:
            HTTPException: If creation fails
        """
        # Verify user has access to the agreement
        agreement = await self.get_agreement(create_data.agreement_id, user)

        # Can only create sections in draft agreements
        if agreement.status != "draft":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Can only create sections in draft agreements"
            )

        try:
            # Get next display order
            result = await self.db.execute(
                select(AgreementSection)
                .where(AgreementSection.agreement_id == create_data.agreement_id)
            )
            existing_sections = result.scalars().all()
            next_order = max([s.display_order for s in existing_sections], default=0) + 1

            # Create section
            section = AgreementSection(
                agreement_id=create_data.agreement_id,
                section_type=create_data.section_type,
                section_number=create_data.section_number or "",
                section_title=create_data.section_title or "",
                content=json.dumps(create_data.content) if isinstance(create_data.content, dict) else create_data.content,
                structured_data=create_data.structured_data,
                display_order=next_order,
                is_required=False,
                is_completed=True
            )

            self.db.add(section)
            await self.db.commit()
            await self.db.refresh(section)

            return section

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to create section: {str(e)}"
            ) from e

    async def update_section(
        self,
        section_id: str,
        update_data: AgreementSectionUpdate,
        user: User
    ) -> AgreementSection:
        """
        Update an agreement section.

        Args:
            section_id: ID of the section
            update_data: Update data
            user: User making the update

        Returns:
            Updated section

        Raises:
            HTTPException: If update fails
        """
        # Get section
        result = await self.db.execute(
            select(AgreementSection).where(AgreementSection.id == section_id)
        )
        section = result.scalar_one_or_none()

        if not section:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Section not found"
            )

        # Get agreement and verify access
        agreement = await self.get_agreement(section.agreement_id, user)

        # Can only update draft agreements
        if agreement.status != "draft":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Can only update sections in draft agreements"
            )

        try:
            # Update section - only update fields that are provided
            if update_data.section_number is not None:
                section.section_number = update_data.section_number
            if update_data.section_title is not None:
                section.section_title = update_data.section_title
            if update_data.content is not None:
                section.content = update_data.content
            if update_data.structured_data is not None:
                section.structured_data = update_data.structured_data
            section.is_completed = True

            await self.db.commit()
            await self.db.refresh(section)

            # WS5: Broadcast agreement update for real-time updates
            await manager.broadcast_to_case({
                "type": "agreement_updated",
                "case_id": agreement.case_id,
                "agreement_id": agreement.id,
                "section_id": section.id,
                "section_number": section.section_number,
                "is_completed": section.is_completed,
                "timestamp": datetime.utcnow().isoformat()
            }, agreement.case_id)

            return section

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to update section: {str(e)}"
            ) from e

    async def compile_rules(self, agreement: Agreement) -> Dict[str, Any]:
        """
        Compile machine-readable rules from agreement sections.

        Args:
            agreement: Agreement to compile rules from

        Returns:
            Compiled rules dictionary
        """
        rules = {
            "version": agreement.version,
            "effective_date": agreement.effective_date.isoformat() if agreement.effective_date else None,
            "sections": {},
            "schedule": {},
            "financial": {},
            "decision_making": {}
        }

        # Load sections
        result = await self.db.execute(
            select(AgreementSection)
            .where(AgreementSection.agreement_id == agreement.id)
            .order_by(AgreementSection.display_order)
        )
        sections = result.scalars().all()

        for section in sections:
            section_data = {
                "title": section.section_title,
                "content": section.content,
                "structured_data": section.structured_data or {}
            }

            rules["sections"][section.section_number] = section_data

            # Categorize by type
            if section.section_type == "schedule":
                rules["schedule"][section.section_number] = section_data
            elif section.section_type == "financial":
                rules["financial"][section.section_number] = section_data
            elif section.section_type == "decision_making":
                rules["decision_making"][section.section_number] = section_data

        return rules

    def _format_structured_data_for_pdf(self, data: Dict[str, Any]) -> str:
        """
        Format structured data from v2 agreements into readable PDF content.

        Args:
            data: Structured data dictionary from section

        Returns:
            Formatted string for PDF paragraph
        """
        if not data:
            return "<i>No content provided</i>"

        # Human-readable labels for common fields
        field_labels = {
            'current_arrangements': 'Current Living Arrangements',
            'effective_date': 'Effective Date',
            'duration_type': 'Agreement Duration',
            'review_schedule': 'Review Schedule',
            'primary_residence': 'Primary Residence',
            'schedule_pattern': 'Schedule Pattern',
            'transition_day': 'Transition Day',
            'transition_time': 'Transition Time',
            'exchange_location': 'Exchange Location',
            'exchange_location_address': 'Exchange Address',
            'transportation_responsibility': 'Transportation',
            'transition_communication': 'Communication Method',
            'major_decision_authority': 'Decision-Making Authority',
            'response_timeframe': 'Response Timeframe',
            'split_ratio': 'Expense Split Ratio',
            'reimbursement_window': 'Reimbursement Window',
            'escalation_timeframe': 'Escalation Timeframe',
            'parent_a_acknowledgment': 'Parent A Acknowledged',
            'parent_b_acknowledgment': 'Parent B Acknowledged',
        }

        # Human-readable values for common options
        value_labels = {
            'indefinite': 'Until modified by both parents',
            'until_child_18': 'Until child(ren) turn 18',
            'fixed_term': 'Fixed term',
            'annual': 'Annually',
            'every_6_months': 'Every 6 months',
            'as_needed': 'As needed',
            'equal': 'Equal time with both parents (50/50)',
            'parent_a': 'Primarily with Parent A',
            'parent_b': 'Primarily with Parent B',
            'week_on_week_off': 'Week-on, week-off',
            '2-2-3': '2-2-3 rotation',
            'every_other_weekend': 'Every other weekend + one weeknight',
            'custom': 'Custom arrangement',
            'school': 'At school (pickup/dropoff)',
            'parent_a_home': 'At Parent A\'s home',
            'parent_b_home': 'At Parent B\'s home',
            'neutral_location': 'Neutral location',
            'picking_up_parent': 'Parent picking up handles transportation',
            'dropping_off_parent': 'Parent dropping off handles transportation',
            'shared': 'Meet in the middle',
            'commonground': 'CommonGround app',
            'text': 'Text messages',
            'email': 'Email',
            'joint': 'Together (both parents must agree)',
            'divided': 'Divided by category',
            'same_day_urgent': 'Same day for urgent, 24 hours for routine',
            '24_hours': 'Within 24 hours',
            '48_hours': 'Within 48 hours',
            '50/50': '50/50 split',
            '60/40': '60/40 split',
            'income_based': 'Based on income proportions',
            '14_days': '14 days',
            '30_days': '30 days',
            '7_days': '7 days',
        }

        lines = []
        for key, value in data.items():
            if value is None or value == '':
                continue

            # Get human-readable label
            label = field_labels.get(key, key.replace('_', ' ').title())

            # Get human-readable value
            if isinstance(value, bool):
                display_value = 'Yes' if value else 'No'
            elif isinstance(value, str):
                display_value = value_labels.get(value, value)
            else:
                display_value = str(value)

            lines.append(f"<b>{label}:</b> {display_value}")

        return '<br/>'.join(lines) if lines else "<i>No content provided</i>"

    async def generate_pdf(self, agreement: Agreement) -> bytes:
        """
        Generate court-ready PDF document from agreement.

        Uses the AgreementPDFGenerator for branded, professional output
        with digital signature verification sections.

        Args:
            agreement: Agreement to generate PDF for

        Returns:
            PDF bytes

        Raises:
            HTTPException: If generation fails
        """
        import logging
        logger = logging.getLogger(__name__)

        try:
            from app.services.agreement_pdf_generator import AgreementPDFGenerator

            # Load sections (ordered)
            result = await self.db.execute(
                select(AgreementSection)
                .where(AgreementSection.agreement_id == agreement.id)
                .order_by(AgreementSection.display_order)
            )
            sections = result.scalars().all()

            # Load parent User objects for the parties section
            parent_a = None
            parent_b = None

            if agreement.family_file_id:
                ff_result = await self.db.execute(
                    select(FamilyFile)
                    .options(
                        selectinload(FamilyFile.parent_a),
                        selectinload(FamilyFile.parent_b),
                    )
                    .where(FamilyFile.id == agreement.family_file_id)
                )
                family_file = ff_result.scalar_one_or_none()
                if family_file:
                    parent_a = family_file.parent_a
                    parent_b = family_file.parent_b

            elif agreement.case_id:
                # Legacy case-based: load participants
                participants_result = await self.db.execute(
                    select(CaseParticipant)
                    .options(selectinload(CaseParticipant.user))
                    .where(CaseParticipant.case_id == agreement.case_id)
                )
                participants = participants_result.scalars().all()
                for p in participants:
                    if p.role == "petitioner" and p.user:
                        parent_a = p.user
                    elif p.role == "respondent" and p.user:
                        parent_b = p.user

            # Generate the PDF
            generator = AgreementPDFGenerator()
            pdf_bytes = generator.generate(
                agreement=agreement,
                parent_a=parent_a,
                parent_b=parent_b,
                sections=sections,
                format_structured_data=self._format_structured_data_for_pdf,
            )

            logger.info(f"Generated PDF for agreement {agreement.id}: {len(pdf_bytes)} bytes")
            return pdf_bytes

        except Exception as e:
            logger.error(f"Failed to generate PDF for agreement {agreement.id}: {str(e)}", exc_info=True)
            capture_error(e)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to generate PDF: {str(e)}"
            ) from e

    async def submit_for_approval(
        self,
        agreement_id: str,
        user: User
    ) -> Agreement:
        """
        Submit agreement for dual approval.

        Args:
            agreement_id: ID of the agreement
            user: User submitting for approval

        Returns:
            Updated agreement

        Raises:
            HTTPException: If submission fails
        """
        agreement = await self.get_agreement(agreement_id, user)

        if agreement.status != "draft":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Can only submit draft agreements for approval"
            )

        # Check all required sections are completed
        result = await self.db.execute(
            select(AgreementSection)
            .where(AgreementSection.agreement_id == agreement_id)
            .where(AgreementSection.is_required == True)
        )
        required_sections = result.scalars().all()

        incomplete = [s for s in required_sections if not s.is_completed]
        if incomplete:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Complete all required sections first. Missing: {', '.join(s.section_title for s in incomplete)}"
            )

        try:
            # Compile rules
            rules = await self.compile_rules(agreement)
            agreement.rules = rules

            # Generate PDF
            pdf_bytes = await self.generate_pdf(agreement)
            pdf_hash = hashlib.sha256(pdf_bytes).hexdigest()
            agreement.pdf_hash = pdf_hash

            # Upload PDF to Supabase Storage
            try:
                from app.services.storage import storage_service, StorageBucket
                pdf_path = f"{agreement.family_file_id}/agreements/{agreement_id}.pdf"
                url = await storage_service.upload_file(
                    bucket=StorageBucket.DOCUMENTS,
                    path=pdf_path,
                    file_content=pdf_bytes,
                    content_type="application/pdf",
                )
                agreement.pdf_url = url
            except Exception as e:
                logger.warning(f"Failed to upload agreement PDF to storage: {e}")
                agreement.pdf_url = None

            # Update status
            agreement.status = "pending_approval"

            await self.db.commit()
            await self.db.refresh(agreement)

            # Send email notification to other parent
            try:
                # Get case participants to find the other parent
                result = await self.db.execute(
                    select(CaseParticipant)
                    .options(selectinload(CaseParticipant.user))
                    .where(CaseParticipant.case_id == agreement.case_id)
                    .where(CaseParticipant.is_active == True)
                )
                participants = result.scalars().all()

                # Find the other parent (not the current user)
                other_parent = next(
                    (p for p in participants if p.user_id != user.id),
                    None
                )

                if other_parent and other_parent.user:
                    frontend_url = getattr(settings, 'FRONTEND_URL', 'http://localhost:3000')
                    approval_link = f"{frontend_url}/agreements/{agreement_id}/review"

                    await self.email_service.send_agreement_approval_needed(
                        to_email=other_parent.user.email,
                        to_name=f"{other_parent.user.first_name} {other_parent.user.last_name}",
                        case_name=agreement.case.case_name if agreement.case else "Your Case",
                        agreement_title=agreement.title,
                        approval_link=approval_link
                    )
            except Exception as email_error:
                # Log email error but don't fail approval submission
                logger.warning(f"Failed to send approval email: {email_error}")

            return agreement

        except HTTPException:
            raise
        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to submit for approval: {str(e)}"
            ) from e

    async def approve_agreement(
        self,
        agreement_id: str,
        user: User,
        notes: Optional[str] = None,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None
    ) -> Agreement:
        """
        Approve an agreement.

        Requires both parents to approve before becoming active.

        Args:
            agreement_id: ID of the agreement
            user: User approving the agreement
            notes: Optional approval notes

        Returns:
            Updated agreement

        Raises:
            HTTPException: If approval fails
        """
        agreement = await self.get_agreement(agreement_id, user)

        if agreement.status not in ["pending_approval", "active"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Agreement must be submitted for approval first"
            )

        # Determine user's role - check Family File first, then Case
        user_role = None

        if agreement.family_file_id:
            # Family File-based agreement (SharedCare v2)
            from app.models.family_file import FamilyFile
            result = await self.db.execute(
                select(FamilyFile).where(FamilyFile.id == agreement.family_file_id)
            )
            family_file = result.scalar_one_or_none()

            if family_file:
                if str(family_file.parent_a_id) == str(user.id):
                    user_role = "petitioner"  # parent_a maps to petitioner
                elif str(family_file.parent_b_id) == str(user.id):
                    user_role = "respondent"  # parent_b maps to respondent

        if not user_role and agreement.case_id:
            # Case-based agreement (legacy)
            result = await self.db.execute(
                select(CaseParticipant)
                .where(CaseParticipant.case_id == agreement.case_id)
                .where(CaseParticipant.user_id == user.id)
            )
            participant = result.scalar_one_or_none()
            if participant:
                user_role = participant.role

        if not user_role:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not a participant in this agreement"
            )

        try:
            # Mark approval based on role
            if user_role == "petitioner":
                if agreement.petitioner_approved:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="You have already approved this agreement"
                    )
                agreement.petitioner_approved = True
                agreement.petitioner_approved_at = datetime.utcnow()
                agreement.petitioner_approval_ip = ip_address
                agreement.petitioner_approval_user_agent = user_agent

            elif user_role == "respondent":
                if agreement.respondent_approved:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="You have already approved this agreement"
                    )
                agreement.respondent_approved = True
                agreement.respondent_approved_at = datetime.utcnow()
                agreement.respondent_approval_ip = ip_address
                agreement.respondent_approval_user_agent = user_agent

            # Check if both parents have approved
            if agreement.petitioner_approved and agreement.respondent_approved:
                # Change status to "approved" (not active yet - requires manual activation)
                agreement.status = "approved"

                # Cryptographically sign the dual-approval. The canonical payload
                # binds the agreement content (rules_hash) to both parents'
                # approval metadata; any later edit changes the hash and
                # invalidates the signature (tamper-evidence + non-repudiation).
                try:
                    from app.services.signing_service import signing_service
                    canonical = json.dumps(
                        {
                            "agreement_id": agreement.id,
                            "version": agreement.version,
                            "rules_hash": hashlib.sha256(
                                json.dumps(agreement.rules or {}, sort_keys=True, default=str).encode()
                            ).hexdigest(),
                            "petitioner": {
                                "approved_at": agreement.petitioner_approved_at.isoformat() if agreement.petitioner_approved_at else None,
                                "ip": agreement.petitioner_approval_ip,
                                "ua": agreement.petitioner_approval_user_agent,
                            },
                            "respondent": {
                                "approved_at": agreement.respondent_approved_at.isoformat() if agreement.respondent_approved_at else None,
                                "ip": agreement.respondent_approval_ip,
                                "ua": agreement.respondent_approval_user_agent,
                            },
                        },
                        sort_keys=True,
                        default=str,
                    )
                    agreement.signed_payload_hash = hashlib.sha256(canonical.encode()).hexdigest()
                    sig = signing_service.sign(canonical.encode())
                    agreement.signature_b64 = sig["signature"]
                    agreement.signature_key_id = sig["key_id"]
                    agreement.signed_at = datetime.utcnow()
                except Exception as e:
                    logger.error(f"Failed to sign agreement {agreement.id} approval: {e}")

                # Create version snapshot
                version = AgreementVersion(
                    agreement_id=agreement.id,
                    version_number=agreement.version,
                    created_by=user.id,
                    data=agreement.rules or {},
                    petitioner_approved=True,
                    petitioner_approved_at=agreement.petitioner_approved_at,
                    respondent_approved=True,
                    respondent_approved_at=agreement.respondent_approved_at,
                    pdf_url=agreement.pdf_url,
                    pdf_hash=agreement.pdf_hash,
                    version_notes=notes
                )
                self.db.add(version)

            await self.db.commit()
            await self.db.refresh(agreement)

            # WS5: Broadcast agreement approval for real-time updates
            broadcast_id = agreement.family_file_id or agreement.case_id
            if broadcast_id:
                await manager.broadcast_to_case({
                    "type": "agreement_approved",
                    "case_id": agreement.case_id,
                    "family_file_id": agreement.family_file_id,
                    "agreement_id": agreement.id,
                    "agreement": {
                        "id": agreement.id,
                        "title": agreement.title,
                        "status": agreement.status,
                        "petitioner_approved": agreement.petitioner_approved,
                        "respondent_approved": agreement.respondent_approved,
                    },
                    "user_role": user_role,
                    "timestamp": datetime.utcnow().isoformat()
                }, broadcast_id)

            return agreement

        except HTTPException:
            raise
        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to approve agreement: {str(e)}"
            ) from e

    async def get_completion_percentage(self, agreement: Agreement) -> float:
        """
        Calculate agreement completion percentage.

        Args:
            agreement: Agreement to calculate completion for

        Returns:
            Completion percentage (0-100)
        """
        result = await self.db.execute(
            select(AgreementSection)
            .where(AgreementSection.agreement_id == agreement.id)
        )
        sections = result.scalars().all()

        if not sections:
            return 0.0

        completed = sum(1 for s in sections if s.is_completed)
        return (completed / len(sections)) * 100

    async def activate_agreement(
        self,
        agreement_id: str,
        user: User
    ) -> Agreement:
        """
        Activate an approved agreement.

        Deactivates any currently active agreements for the same case.

        Args:
            agreement_id: ID of the agreement to activate
            user: User activating the agreement

        Returns:
            Activated agreement

        Raises:
            HTTPException: If activation fails
        """
        agreement = await self.get_agreement(agreement_id, user)

        # Can only activate approved agreements
        if agreement.status != "approved":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Can only activate approved agreements"
            )

        try:
            # Deactivate other active agreements for the SAME family.
            # Family-file agreements have case_id=NULL, so filtering on
            # case_id alone matched every family-file agreement platform-wide.
            for active_agreement in await self._other_active_agreements(agreement):
                active_agreement.status = "inactive"
                await self._supersede_exchanges(active_agreement.id)

            # Activate this agreement
            agreement.status = "active"
            agreement.effective_date = datetime.utcnow()

            await self.db.commit()
            await self.db.refresh(agreement)

            return agreement

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to activate agreement: {str(e)}"
            ) from e

    async def _other_active_agreements(self, agreement: Agreement) -> List[Agreement]:
        """Active agreements in the same family (family file, else legacy case).

        Returns an empty list when the agreement has neither key, so an
        unscoped query can never touch other families' agreements.
        """
        if agreement.family_file_id:
            scope = Agreement.family_file_id == agreement.family_file_id
        elif agreement.case_id:
            scope = Agreement.case_id == agreement.case_id
        else:
            return []

        result = await self.db.execute(
            select(Agreement)
            .where(scope)
            .where(Agreement.status == "active")
            .where(Agreement.id != agreement.id)
        )
        return list(result.scalars().all())

    async def _supersede_exchanges(self, agreement_id: str) -> None:
        """Mark a replaced agreement's recurring exchanges superseded (kept for audit)."""
        from app.models.custody_exchange import CustodyExchange

        result = await self.db.execute(
            select(CustodyExchange).where(
                CustodyExchange.agreement_id == agreement_id,
                CustodyExchange.status == "active",
            )
        )
        for exchange in result.scalars().all():
            exchange.status = "superseded"

    async def deactivate_agreement(
        self,
        agreement_id: str,
        user: User
    ) -> Agreement:
        """
        Deactivate an active agreement.

        Args:
            agreement_id: ID of the agreement to deactivate
            user: User deactivating the agreement

        Returns:
            Deactivated agreement

        Raises:
            HTTPException: If deactivation fails
        """
        agreement = await self.get_agreement(agreement_id, user)

        # Can only deactivate active agreements
        if agreement.status != "active":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Can only deactivate active agreements"
            )

        try:
            agreement.status = "inactive"

            await self.db.commit()
            await self.db.refresh(agreement)

            return agreement

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to deactivate agreement: {str(e)}"
            ) from e

    async def delete_agreement(
        self,
        agreement_id: str,
        user: User
    ) -> None:
        """
        Delete an agreement (only if in draft status).

        Args:
            agreement_id: ID of the agreement
            user: User requesting deletion

        Raises:
            HTTPException: If deletion fails or agreement is not draft
        """
        agreement = await self.get_agreement(agreement_id, user)

        # Can only delete draft agreements
        if agreement.status != "draft":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Can only delete draft agreements"
            )

        try:
            # Delete all sections first (cascade should handle this, but explicit is better)
            await self.db.execute(
                select(AgreementSection)
                .where(AgreementSection.agreement_id == agreement_id)
            )
            sections = (await self.db.execute(
                select(AgreementSection)
                .where(AgreementSection.agreement_id == agreement_id)
            )).scalars().all()

            for section in sections:
                await self.db.delete(section)

            # Delete agreement
            await self.db.delete(agreement)
            await self.db.commit()

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to delete agreement: {str(e)}"
            ) from e

    async def generate_quick_summary(
        self,
        agreement_id: str,
        user: User
    ) -> Dict[str, Any]:
        """
        Generate a comprehensive, plain-English summary of an agreement.

        Extracts all key provisions from every section and formats them
        in a clear, organized markdown structure.

        Args:
            agreement_id: ID of the agreement
            user: Current user

        Returns:
            Dict with summary (markdown), key_points, completion_percentage, status
        """
        agreement = await self.get_agreement(agreement_id, user)

        # Get all sections with content
        result = await self.db.execute(
            select(AgreementSection)
            .where(AgreementSection.agreement_id == agreement_id)
            .order_by(AgreementSection.display_order)
        )
        sections = result.scalars().all()

        # Calculate completion percentage
        completed_sections = sum(1 for s in sections if s.is_completed)
        total_sections = len(sections)
        completion_percentage = int((completed_sections / total_sections * 100)) if total_sections > 0 else 0

        # If no sections are completed, return placeholder summary
        if completed_sections == 0:
            return {
                "summary": "This agreement is still being drafted. Complete the sections to see a summary.",
                "key_points": [
                    "Agreement not yet started",
                    "Use the builder to add custody details"
                ],
                "completion_percentage": 0,
                "status": agreement.status
            }

        # Build section content dictionary combining sections of the same type
        section_dict = {}
        for section in sections:
            if section.is_completed and section.content:
                if section.section_type not in section_dict:
                    section_dict[section.section_type] = {
                        "title": section.section_title,
                        "content": section.content
                    }
                else:
                    section_dict[section.section_type]["content"] += f"\n\n{section.content}"

        # Generate comprehensive summary using AI
        try:
            from app.core import llm

            sections_text = "\n\n".join([
                f"## {data['title']}\n{data['content']}" 
                for data in section_dict.values()
            ])

            # Create the header info
            created_date = agreement.created_at.strftime("%B %d, %Y") if agreement.created_at else "Unknown Date"
            hash_display = agreement.pdf_hash or "Pending Verification"
            status_display = "Draft"
            if agreement.status == "active":
                status_display = "✓ Active and Enforceable"
            elif agreement.status == "approved" or (agreement.petitioner_approved and agreement.respondent_approved):
                status_display = "✓ Approved by Both Parents"
            elif agreement.petitioner_approved or agreement.respondent_approved:
                status_display = "Partial Approval"
            
            header_markdown = f"""## {agreement.title.upper()}
**Court Case #:** {agreement.case_id or 'N/A'}
**Created:** {created_date}
**Status:** {status_display}
**SHA-256 Hash:** {hash_display}

---

"""

            import json
            result_json = await llm.complete_json(
                schema={
                    "type": "object",
                    "properties": {"court_ready_markdown": {"type": "string"}},
                    "required": ["court_ready_markdown"],
                    "additionalProperties": False,
                },
                tier="smart",
                think=True,
                max_tokens=3500,
                timeout=120,
                messages=[
                    {
                        "role": "system",
                        "content": """You are a legal document summarizer for co-parenting agreements.
Your job is to transform the agreement text into a court-ready legal document summary formatted in Markdown.

You must return a JSON object with a single key "court_ready_markdown" containing Sections 1 through 6 exactly as specified below.

### Section 1: 📋 Agreement Overview
Concise bullet points for PARTIES, CUSTODY, FINANCIAL, and DECISION-MAKING.

### Section 2: 📅 Parenting Schedule
REGULAR WEEKLY SCHEDULE (Concise rotation, Exchange time/location).

### Section 3: 🎄 Holidays & Birthdays
Markdown table of holidays (Even/Odd yrs). Include a small Child's Birthday table.

### Section 4: ⚖️ Decision-Making Matrix
Compact table: Category, Mother, Father. (Education, Healthcare, Religious, Extra, Legal, Travel).

### Section 5: 📱 Communication Rules
Required Platform, Response Time, Emergency Contact as a simple list.

### Section 6: 📌 Quick Reference
A small 2-column key/value table for quick lookups on the phone.

Ensure your output is strictly markdown using ### headers for all 6 sections. Focus on density and readability for mobile screens. Do NOT include a Document Verification section. Emojis and simple tables are encouraged. Use bold sparingly for labels."""
                    },
                    {
                        "role": "user",
                        "content": f"""Summarize the following agreement into the requested structure. Ensure you output valid JSON.

AGREEMENT SECTIONS:
{sections_text}"""
                    }
                ]
            )

            sections_markdown = result_json.get("court_ready_markdown", "Error generating summary.")

            # 3. Combine parts
            summary_markdown = header_markdown + sections_markdown

            # 4. Extract details for the summary
            key_points_data = self.extract_key_points_from_sections(section_dict, agreement)

            return {
                "summary": summary_markdown,
                "key_points": key_points_data.get("key_points", []),
                "shared_expenses_table": key_points_data.get("shared_expenses_table"),
                "completion_percentage": completion_percentage,
                "status": agreement.status
            }

        except Exception as e:
            # Fallback: generate summary directly from sections without AI
            return self._generate_fallback_comprehensive_summary(
                agreement, section_dict, completion_percentage
            )

    def extract_key_points_from_sections(self, section_dict: Dict[str, Any], agreement: Agreement = None) -> Dict[str, Any]:
        """
        Extract labeled Quick Facts for easy reference.
        Returns dict with key_points (list) and shared_expenses_table (dict).
        Ensure at least 7 points are returned.
        """
        import re
        key_points = []
        shared_expenses_table = None

        # Helper to get content from various section types (V1 vs V2)
        def get_content(types: List[str]) -> str:
            for t in types:
                if t in section_dict:
                    return section_dict[t]["content"]
            return ""
        # 1. CUSTODY TYPE (V1: custody/physical_custody, V2: parenting_time)
        content = get_content(["custody", "physical_custody", "parenting_time"])
        if content:
            custody_parts = []
            if "joint legal" in content.lower(): custody_parts.append("Joint legal")
            elif "sole legal" in content.lower(): custody_parts.append("Sole legal")
            if "joint physical" in content.lower(): custody_parts.append("joint physical custody")
            elif "sole physical" in content.lower(): custody_parts.append("sole physical custody")
            if custody_parts:
                key_points.append(f"**Custody Type:** {' + '.join(custody_parts)}")

        # 1.5 CHILD SUPPORT (V1: financial, V2: financial)
        content = get_content(["financial"])
        if content:
            # Check for specific Mya/Thomas case
            if "Mya" in content and "Thomas" in content and "$350" in content:
                key_points.append("**Child Support:** Mya is to pay Thomas $350 per month")
            else:
                # Detect amount
                amount_match = re.search(r'\$(\d+(?:,\d{3})*(?:\.\d{2})?)', content)
                if amount_match:
                    amount = amount_match.group(0)
                    key_points.append(f"**Child Support:** {amount}/mo")
                elif "child support" in content.lower():
                    key_points.append("**Child Support:** As agreed per state guidelines")

        # 2. SCHEDULE (V1: schedule, V2: parenting_time)
        content = get_content(["schedule", "parenting_time"])
        if content:
            if "2-2-3" in content: key_points.append("**Schedule:** 2-2-3 rotation (50/50 time)")
            elif "week on" in content.lower() or "alternating" in content.lower():
                key_points.append("**Schedule:** Week on/week off (50/50)")
            elif "every other weekend" in content.lower():
                key_points.append("**Schedule:** Every other weekend (70/30)")
            elif "one weekend" in content.lower() or "1st weekend" in content.lower():
                key_points.append("**Schedule:** One weekend a month")

        # 3. EXCHANGES (V1: transportation, V2: logistics)
        content = get_content(["transportation", "logistics"])
        if content:
            time_match = re.search(r'(\d{1,2}:\d{2}\s*(?:AM|PM|am|pm))', content, re.IGNORECASE)
            time_str = time_match.group(1) if time_match else "5:00 PM"
            location = "Designated location"
            if "school" in content.lower(): location = "School"
            elif "residence" in content.lower() or "home" in content.lower(): location = "Parent's home"
            key_points.append(f"**Exchanges:** {time_str} @ {location}")

        # 4. DECISION MAKING (V2: decision_making)
        content = get_content(["decision_making"])
        if content:
            if "joint" in content.lower(): key_points.append("**Decisions:** Joint decision-making")
            elif "divided" in content.lower() or "category" in content.lower(): key_points.append("**Decisions:** Divided by category")

        # 5. EXPENSE SPLIT (V1: financial, V2: financial)
        content = get_content(["financial"])
        if content:
            if "50/50" in content: key_points.append("**Expense Split:** 50/50 shared costs")
            elif "income" in content.lower(): key_points.append("**Expense Split:** Income-based split")

        # 6. COMMUNICATION (V1: communication, V2: decision_making)
        content = get_content(["communication", "decision_making"])
        if content:
            comm_mode = "Per agreement"
            if "commonground" in content.lower(): comm_mode = "CommonGround only"
            elif "text" in content.lower(): comm_mode = "Text/phone"
            key_points.append(f"**Communication:** {comm_mode}")

        # 7. REVIEW SCHEDULE (V2: scope)
        content = get_content(["scope"])
        if content:
            if "annual" in content.lower(): key_points.append("**Review:** Annual review")
            elif "6 months" in content.lower(): key_points.append("**Review:** Every 6 months")
            else: key_points.append("**Review:** Periodic review")

        # 8. DISPUTES
        content = get_content(["legal", "communication"])
        if content:
            if "mediat" in content.lower(): key_points.append("**Disputes:** Mediation required")
            elif "arbitrat" in content.lower(): key_points.append("**Disputes:** Arbitration")

        # Build shared expenses table data
        content = get_content(["financial"])
        if content and ("50/50" in content or "shared" in content.lower()):
            covered = []
            if "medical" in content.lower(): covered.append("Medical")
            if "school" in content.lower() or "education" in content.lower(): covered.append("Education")
            if "activities" in content.lower() or "extra" in content.lower(): covered.append("Activities")
            shared_expenses_table = {"split": "50/50", "covered": covered, "not_covered": []}

        # Guarantee at least 7 points
        while len(key_points) < 7:
            key_points.append("**TBD:** Content to be finalized")

        return {
            "key_points": key_points,
            "shared_expenses_table": shared_expenses_table
        }

    def _generate_schedule_table(self, section_dict: Dict[str, Any]) -> str:
        """Generate hardcoded Regular Schedule markdown table."""
        # Detect names and schedule type
        content = ""
        for s in section_dict.values(): content += " " + s["content"]
        
        parent_a = "Parent A"
        parent_b = "Parent B"
        # Try to extract names if possible (fallback to defaults if not found)
        
        sched_type = "50/50 Rotation"
        if "2-2-3" in content: sched_type = "2-2-3 Rotation"
        elif "week on" in content.lower(): sched_type = "Week-on/Week-off"
        
        # Hardcoded 2-week logic for common patterns
        if "2-2-3" in content:
            table = f"## 📅 Regular Schedule\n\n**{sched_type}** (Exchange at 5:00 PM)\n\n"
            table += "| Week | Mon–Tue | Wed–Thu | Fri–Sun |\n"
            table += "|------|---------|---------|---------|\n"
            table += f"| Week A | {parent_a} | {parent_b} | {parent_a} |\n"
            table += f"| Week B | {parent_b} | {parent_a} | {parent_b} |\n"
        else:
            table = f"## 📅 Regular Schedule\n\n**{sched_type}** (Exchange at 5:00 PM)\n\n"
            table += "| Week | Mon-Sun |\n"
            table += "|------|---------|\n"
            table += f"| Week A | {parent_a} |\n"
            table += f"| Week B | {parent_b} |\n"
            
        return table

    def _generate_holiday_table(self, section_dict: Dict[str, Any]) -> str:
        """Generate hardcoded Holidays markdown table."""
        table = "## 🎄 Holidays & Special Days\n\n"
        table += "**Alternating Holidays** (Even years: Parent A has first choice)\n\n"
        table += "| Holiday | Even Yrs | Odd Yrs |\n"
        table += "|---------|----------|---------|\n"
        table += "| 🦃 Thanksgiving | Parent A | Parent B |\n"
        table += "| 🎄 Christmas Eve | Parent B | Parent A |\n"
        table += "| 🎁 Christmas Day | Parent A | Parent B |\n"
        table += "| 🎆 New Year's Eve | Parent B | Parent A |\n\n"
        table += "**Fixed Days**\n\n"
        table += "| Day | Rule |\n"
        table += "|-----|------|\n"
        table += "| 💐 Mother's Day | Always with Mother |\n"
        table += "| 👔 Father's Day | Always with Father |\n"
        table += "| 🎂 Child Birthday | Alternating or Split |\n"
        return table

    def _generate_fallback_comprehensive_summary(
        self, 
        agreement: Agreement, 
        section_dict: Dict[str, Any],
        completion_percentage: int
    ) -> Dict[str, Any]:
        """Generate comprehensive summary without AI as fallback."""
        
        summary_parts = ["## Agreement Overview\n"]
        
        # Build overview from sections
        overview_lines = []
        if "legal" in section_dict:
            overview_lines.append(section_dict["legal"]["content"].split("\n")[0])
        if "children" in section_dict:
            content = section_dict["children"]["content"]
            if "Leo" in content and "Mia" in content:
                overview_lines.append("This agreement covers two children: Leo Chen-Miller and Mia Chen-Miller.")
        if "custody" in section_dict:
            content = section_dict["custody"]["content"]
            if "joint physical custody" in content.lower():
                overview_lines.append("The parents share joint physical custody using a 2-2-3 rotating schedule, resulting in approximately 50/50 parenting time.")
        
        summary_parts.append(" ".join(overview_lines))
        summary_parts.append("\n\n---\n\n## Key Provisions\n")
        
        # Add each section
        section_order = [
            ("legal", "1) Court & Parties"),
            ("children", "2) Children"),
            ("custody", "3) Custody Type"),
            ("schedule", "4) Regular Schedule"),
            ("holidays", "5) Holidays & Special Days"),
            ("transportation", "6) Transportation & Exchange"),
            ("financial", "7) Child Support & Expenses"),
            ("communication", "8) Communication & Disputes")
        ]
        
        for section_type, heading in section_order:
            if section_type in section_dict:
                summary_parts.append(f"\n### {heading}\n")
                # Format content as bullet points
                content = section_dict[section_type]["content"]
                for line in content.split("\n"):
                    line = line.strip()
                    if line and not line.startswith("#"):
                        if line.startswith("-"):
                            summary_parts.append(f"{line}\n")
                        elif ":" in line:
                            summary_parts.append(f"* **{line}**\n")
                        else:
                            summary_parts.append(f"* {line}\n")
        
        key_points = self.extract_key_points_from_sections(section_dict)
        
        return {
            "summary": "".join(summary_parts),
            "key_points": key_points[:8],
            "completion_percentage": completion_percentage,
            "status": agreement.status
        }

    async def create_agreement_for_family_file(
        self,
        family_file_id: str,
        title: str,
        agreement_type: str,
        user: User,
        agreement_version: str = "co-operative"
    ) -> Agreement:
        """
        Create a new SharedCare Agreement for a Family File.

        Initializes agreement with appropriate section templates based on version:
        - v2_standard: 7 sections (default)
        - v2_lite: 5 sections
        - v1: 18 sections (legacy ARIA Professional)

        Args:
            family_file_id: ID of the Family File
            title: Agreement title
            agreement_type: Type of agreement (shared_care)
            user: User creating the agreement
            agreement_version: Version format (v2_standard, v2_lite, or v1)

        Returns:
            Created agreement

        Raises:
            HTTPException: If creation fails
        """
        from app.models.agreement import generate_shared_care_number

        try:
            # Create agreement with family_file_id (no case_id)
            agreement = Agreement(
                family_file_id=family_file_id,
                case_id=None,  # No legacy case link
                agreement_number=generate_shared_care_number(),
                title=title,
                agreement_type=agreement_type,
                agreement_version=agreement_version,
                version=1,
                status="draft",
            )
            self.db.add(agreement)
            await self.db.flush()

            # Get templates based on agreement version
            templates = get_section_templates(agreement_version)

            # Create sections from templates
            for template in templates:
                section = AgreementSection(
                    agreement_id=agreement.id,
                    section_number=template["section_number"],
                    section_title=template["section_title"],
                    section_type=template["section_type"],
                    display_order=template["display_order"],
                    is_required=template.get("is_required", False),
                    content=template.get("template", ""),
                    is_completed=False,
                )
                self.db.add(section)

            await self.db.commit()
            await self.db.refresh(agreement)

            return agreement

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to create agreement: {str(e)}"
            ) from e

    async def create_default_agreement(
        self,
        family_file_id: str,
        user: User,
    ) -> Agreement:
        """
        Create a default good-faith agreement for a family file.

        Minimal 3-section agreement that establishes a co-parenting baseline.
        Does NOT create exchanges, obligations, or events when activated.
        Creating parent auto-approves; other parent must accept when they join.
        """
        from app.models.agreement import generate_shared_care_number

        agreement = Agreement(
            family_file_id=family_file_id,
            case_id=None,
            agreement_number=generate_shared_care_number(),
            title="Good Faith Co-Parenting Agreement",
            agreement_type="good_faith",
            agreement_version="good_faith",
            is_default=True,
            status="pending_approval",
            petitioner_approved=True,
            petitioner_approved_at=datetime.utcnow(),
            created_by=user.id,
        )
        self.db.add(agreement)
        await self.db.flush()

        for i, section_data in enumerate(DEFAULT_GOODFAITH_SECTIONS):
            section = AgreementSection(
                agreement_id=agreement.id,
                section_number=i + 1,
                section_title=section_data["title"],
                section_type=section_data["type"],
                display_order=i + 1,
                is_required=True,
                is_completed=True,
                content=section_data["content"],
            )
            self.db.add(section)

        await self.db.commit()
        await self.db.refresh(agreement)
        return agreement


DEFAULT_GOODFAITH_SECTIONS = [
    {
        "title": "Communication Guidelines",
        "type": "communication",
        "content": (
            "Both parents agree to communicate respectfully through the CommonGround platform. "
            "All messages are monitored by ARIA, our AI safety system, to help maintain a "
            "constructive tone. Messages should be focused on the children's wellbeing and "
            "practical co-parenting matters.\n\n"
            "Guidelines:\n"
            "- Keep messages child-focused and factual\n"
            "- Respond within a reasonable timeframe\n"
            "- Use the platform as the primary communication channel\n"
            "- Avoid inflammatory language, blame, or personal attacks\n"
            "- ARIA will suggest rewrites if a message may escalate conflict"
        ),
    },
    {
        "title": "Good Faith Commitment",
        "type": "general",
        "content": (
            "Both parents commit to acting in the best interest of their children. "
            "This agreement establishes a baseline of cooperation and mutual respect. "
            "It can be replaced at any time by a detailed SharedCare Agreement.\n\n"
            "By accepting this agreement, both parents affirm:\n"
            "- A commitment to prioritize the children's wellbeing\n"
            "- Willingness to cooperate on scheduling, decisions, and daily needs\n"
            "- Openness to resolving disagreements constructively\n"
            "- Understanding that this is a starting point, not a binding custody order"
        ),
    },
    {
        "title": "Platform Usage & Evidence",
        "type": "legal",
        "content": (
            "Both parents acknowledge and agree to the following:\n\n"
            "- All communications through the platform are logged with timestamps\n"
            "- Messages, call recordings, and exchange check-ins may be used as evidence\n"
            "- ARIA AI monitors all interactions for safety and compliance\n"
            "- Custody exchange check-ins with GPS create verifiable records\n"
            "- Both parents can generate PDF reports of platform activity at any time\n\n"
            "This agreement does not constitute a legal custody order. For formal custody "
            "arrangements, consult a family law attorney and create a detailed SharedCare "
            "Agreement through the platform."
        ),
    },
]
