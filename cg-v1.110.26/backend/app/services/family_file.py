"""
Family File service for managing family containers.

A Family File is the root container for a family's CommonGround data,
housing parents, children, agreements, and optionally a Court Custody Case.
"""

import logging
from datetime import datetime
from typing import List, Optional, Tuple
import uuid

logger = logging.getLogger(__name__)

from fastapi import HTTPException, status
from sqlalchemy import select, or_, and_, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.family_file import (
    FamilyFile,
    CourtCustodyCase,
    QuickAccord,
    FamilyFileStatus,
    ConflictLevel,
    ParentRole,
    generate_family_file_number,
    generate_quick_accord_number,
)
from app.models.case import Case
from app.models.child import Child, ChildProfileStatus
from app.models.user import User
from app.schemas.family_file import (
    FamilyFileCreate,
    FamilyFileUpdate,
    InviteParentB,
    ChildBasic,
    CourtCustodyCaseCreate,
)
from app.services.email import email_service as _email_service_singleton
from app.core.config import settings
from app.utils.sentry_helpers import capture_error


class FamilyFileService:
    """Service for handling Family File operations."""

    def __init__(self, db: AsyncSession):
        """
        Initialize Family File service.

        Args:
            db: Database session
        """
        self.db = db
        self.email_service = _email_service_singleton

    async def create_family_file(
        self,
        data: FamilyFileCreate,
        creator: User
    ) -> FamilyFile:
        """
        Create a new Family File.

        A single parent can create a Family File. The other parent can be
        invited later.

        Args:
            data: Family File creation data
            creator: User creating the file

        Returns:
            Created FamilyFile

        Raises:
            HTTPException: If creation fails
        """
        try:
            # Create the Family File
            family_file = FamilyFile(
                id=str(uuid.uuid4()),
                family_file_number=generate_family_file_number(),
                title=data.title,
                created_by=creator.id,
                parent_a_id=creator.id,
                parent_a_role=data.parent_a_role,
                state=data.state,
                county=data.county,
                status=FamilyFileStatus.ACTIVE.value,
                conflict_level=ConflictLevel.LOW.value,
            )

            # If Parent B email is provided, set up invitation
            if data.parent_b_email:
                family_file.parent_b_email = data.parent_b_email
                family_file.parent_b_role = data.parent_b_role
                family_file.parent_b_invited_at = datetime.utcnow()

                # Check if Parent B already has an account
                result = await self.db.execute(
                    select(User).where(User.email == data.parent_b_email)
                )
                existing_parent_b = result.scalar_one_or_none()
                if existing_parent_b:
                    # Don't auto-add them, but we could send notification
                    pass

            self.db.add(family_file)
            await self.db.flush()

            # Add children if provided
            if data.children:
                for child_data in data.children:
                    child = Child(
                        id=str(uuid.uuid4()),
                        family_file_id=family_file.id,
                        first_name=child_data.first_name,
                        middle_name=child_data.middle_name,
                        last_name=child_data.last_name,
                        date_of_birth=datetime.fromisoformat(child_data.date_of_birth).date(),
                        gender=child_data.gender,
                        created_by=creator.id,
                        status=ChildProfileStatus.PENDING_APPROVAL.value,
                    )
                    self.db.add(child)

            await self.db.commit()
            await self.db.refresh(family_file)

            # Create default good-faith agreement if opted in
            if getattr(data, 'create_default_agreement', False):
                try:
                    from app.services.agreement import AgreementService
                    agreement_service = AgreementService(self.db)
                    await agreement_service.create_default_agreement(
                        family_file_id=str(family_file.id),
                        user=creator,
                    )
                    logger.info(f"Default good-faith agreement created for family file {family_file.id}")
                except Exception as e:
                    logger.warning(f"Failed to create default agreement (non-blocking): {e}")

            # Send invitation email if Parent B email provided
            if data.parent_b_email:
                await self._send_parent_b_invitation(family_file, creator)

            return family_file

        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to create Family File: {str(e)}"
            )

    async def get_family_file(
        self,
        family_file_id: str,
        user: User
    ) -> FamilyFile:
        """
        Get a Family File by ID.

        Args:
            family_file_id: ID of the Family File
            user: User requesting access

        Returns:
            FamilyFile

        Raises:
            HTTPException: If not found or access denied
        """
        result = await self.db.execute(
            select(FamilyFile)
            .options(
                selectinload(FamilyFile.children),
                selectinload(FamilyFile.agreements),
                selectinload(FamilyFile.quick_accords),
                selectinload(FamilyFile.court_custody_case),
                selectinload(FamilyFile.cases).selectinload(Case.agreements),  # Load linked cases with their agreements
                selectinload(FamilyFile.cases).selectinload(Case.children),  # Load linked cases with their children
                selectinload(FamilyFile.parent_a),  # Load parent A user info
                selectinload(FamilyFile.parent_b),  # Load parent B user info (if joined)
            )
            .where(FamilyFile.id == family_file_id)
        )
        family_file = result.scalar_one_or_none()

        if not family_file:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Family File not found"
            )

        # Check access
        # Check access
        if not self._has_access(family_file, user):
            # Check for professional access
            has_professional_access = False
            try:
                # Import here to avoid circular imports
                from app.models.professional import ProfessionalProfile, CaseAssignment, AssignmentStatus

                # Check if user has a professional profile
                prof_result = await self.db.execute(
                    select(ProfessionalProfile).where(ProfessionalProfile.user_id == user.id)
                )
                professional = prof_result.scalar_one_or_none()

                if professional:
                    # Check active assignment for this family file
                    assign_result = await self.db.execute(
                        select(CaseAssignment)
                        .where(
                            CaseAssignment.professional_id == professional.id,
                            CaseAssignment.family_file_id == family_file_id,
                            CaseAssignment.status == AssignmentStatus.ACTIVE.value
                        )
                    )
                    assignment = assign_result.scalar_one_or_none()
                    if assignment:
                        has_professional_access = True
            except Exception:
                # If any error in checking professional access (e.g. table doesn't exist yet), fail safe
                pass

            if not has_professional_access:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You don't have access to this Family File"
                )

        return family_file

    async def get_user_family_files(self, user: User) -> List[FamilyFile]:
        """
        Get all Family Files for a user.

        Args:
            user: User to get files for

        Returns:
            List of FamilyFiles
        """
        result = await self.db.execute(
            select(FamilyFile)
            .options(
                selectinload(FamilyFile.children),
                selectinload(FamilyFile.quick_accords),
                selectinload(FamilyFile.parent_a),  # Load parent A user info
                selectinload(FamilyFile.parent_b),  # Load parent B user info
            )
            .where(
                or_(
                    FamilyFile.parent_a_id == user.id,
                    FamilyFile.parent_b_id == user.id,
                )
            )
            .order_by(FamilyFile.updated_at.desc())
        )
        return list(result.scalars().all())

    async def update_family_file(
        self,
        family_file_id: str,
        data: FamilyFileUpdate,
        user: User
    ) -> FamilyFile:
        """
        Update a Family File.

        Args:
            family_file_id: ID of the Family File
            data: Update data
            user: User making the update

        Returns:
            Updated FamilyFile
        """
        family_file = await self.get_family_file(family_file_id, user)

        # Apply updates
        if data.title is not None:
            family_file.title = data.title
        if data.state is not None:
            family_file.state = data.state
        if data.county is not None:
            family_file.county = data.county
        if data.aria_enabled is not None:
            old_aria = family_file.aria_enabled
            family_file.aria_enabled = data.aria_enabled
            if not data.aria_enabled and old_aria:
                family_file.aria_disabled_at = datetime.utcnow()
                family_file.aria_disabled_by = user.id
            elif data.aria_enabled and not old_aria:
                family_file.aria_disabled_at = None
                family_file.aria_disabled_by = None
        if data.aria_provider is not None:
            family_file.aria_provider = data.aria_provider

        family_file.updated_at = datetime.utcnow()
        await self.db.commit()
        await self.db.refresh(family_file)

        return family_file

    async def invite_parent_b(
        self,
        family_file_id: str,
        data: InviteParentB,
        user: User
    ) -> FamilyFile:
        """
        Invite Parent B to join a Family File.

        Args:
            family_file_id: ID of the Family File
            data: Invitation data
            user: User sending the invitation

        Returns:
            Updated FamilyFile
        """
        family_file = await self.get_family_file(family_file_id, user)

        # Only Parent A can invite
        if family_file.parent_a_id != user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the initiating parent can send invitations"
            )

        # Check if Parent B already joined
        if family_file.parent_b_id and family_file.parent_b_joined_at:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Parent B has already joined this Family File"
            )

        # Update invitation
        family_file.parent_b_email = data.email
        family_file.parent_b_role = data.role
        family_file.parent_b_invited_at = datetime.utcnow()

        await self.db.commit()
        await self.db.refresh(family_file)

        # Send invitation email
        await self._send_parent_b_invitation(family_file, user)

        return family_file

    async def accept_invitation(
        self,
        family_file_id: str,
        user: User
    ) -> FamilyFile:
        """
        Accept an invitation to join a Family File.

        Args:
            family_file_id: ID of the Family File
            user: User accepting the invitation

        Returns:
            Updated FamilyFile
        """
        result = await self.db.execute(
            select(FamilyFile).where(FamilyFile.id == family_file_id)
        )
        family_file = result.scalar_one_or_none()

        if not family_file:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Family File not found"
            )

        # Check if already joined
        if family_file.parent_b_id == user.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You have already joined this Family File"
            )

        # Only the invited email may join, and only into an open seat. With
        # no invitation on file (or the seat already taken) nobody may join —
        # otherwise anyone holding the id could take parent B's place.
        if (
            not family_file.parent_b_email
            or family_file.parent_b_email.lower() != (user.email or "").lower()
            or family_file.parent_b_id is not None
            or family_file.parent_a_id == user.id
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You were not invited to this Family File"
            )

        # Join the Family File
        family_file.parent_b_id = user.id
        family_file.parent_b_joined_at = datetime.utcnow()

        await self.db.commit()
        await self.db.refresh(family_file)

        return family_file

    async def get_pending_invitations(self, user: User) -> List[FamilyFile]:
        """
        Get pending Family File invitations for a user.

        Args:
            user: User to check invitations for

        Returns:
            List of FamilyFiles with pending invitations
        """
        result = await self.db.execute(
            select(FamilyFile)
            .where(
                and_(
                    func.lower(FamilyFile.parent_b_email) == (user.email or "").lower(),
                    FamilyFile.parent_b_id.is_(None),
                )
            )
        )
        return list(result.scalars().all())

    async def add_child(
        self,
        family_file_id: str,
        child_data: ChildBasic,
        user: User
    ) -> Child:
        """
        Add a child to a Family File.

        Dual-parent approval rules:
          - The creating parent's approval is auto-set on creation (approved_by_a
            if they are parent_a, approved_by_b if parent_b).
          - If the co-parent hasn't joined the family file yet (invite pending),
            the child goes straight to ACTIVE so the creating parent can keep
            working; the other parent can mark it pending-review when they
            accept the invite.
          - If both parents are on the family file, the child stays at
            PENDING_APPROVAL until the other parent calls the approve endpoint.
        """
        family_file = await self.get_family_file(family_file_id, user)

        # Which side (A or B) is the creator?
        is_parent_a = user.id == family_file.parent_a_id
        is_parent_b = user.id == family_file.parent_b_id
        has_coparent = bool(family_file.parent_b_id) and bool(family_file.parent_a_id)

        approved_by_a = user.id if is_parent_a else None
        approved_at_a = datetime.utcnow() if is_parent_a else None
        approved_by_b = user.id if is_parent_b else None
        approved_at_b = datetime.utcnow() if is_parent_b else None

        # If only one parent is on the family file, auto-activate — there's
        # no other parent whose approval we're waiting on.
        if has_coparent:
            initial_status = ChildProfileStatus.PENDING_APPROVAL.value
        else:
            initial_status = ChildProfileStatus.ACTIVE.value

        child = Child(
            id=str(uuid.uuid4()),
            family_file_id=family_file.id,
            first_name=child_data.first_name,
            middle_name=child_data.middle_name,
            last_name=child_data.last_name,
            date_of_birth=datetime.fromisoformat(child_data.date_of_birth).date(),
            gender=child_data.gender,
            created_by=user.id,
            approved_by_a=approved_by_a,
            approved_at_a=approved_at_a,
            approved_by_b=approved_by_b,
            approved_at_b=approved_at_b,
            status=initial_status,
        )
        self.db.add(child)
        await self.db.commit()
        await self.db.refresh(child)

        return child

    async def approve_child(
        self,
        family_file_id: str,
        child_id: str,
        user: User,
    ) -> Child:
        """
        Approve a pending child profile from the co-parent's side.

        Only the "other" parent (the one whose approval slot is still empty)
        can call this. Sets approved_by_{a|b} + approved_at_{a|b}, and flips
        status to ACTIVE once both slots are filled.
        """
        family_file = await self.get_family_file(family_file_id, user)

        result = await self.db.execute(
            select(Child).where(
                Child.id == child_id,
                Child.family_file_id == family_file_id,
            )
        )
        child = result.scalar_one_or_none()
        if not child:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Child not found",
            )

        is_parent_a = user.id == family_file.parent_a_id
        is_parent_b = user.id == family_file.parent_b_id
        if not (is_parent_a or is_parent_b):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only parents on this family file can approve children",
            )

        now = datetime.utcnow()
        if is_parent_a and not child.approved_by_a:
            child.approved_by_a = user.id
            child.approved_at_a = now
        elif is_parent_b and not child.approved_by_b:
            child.approved_by_b = user.id
            child.approved_at_b = now
        else:
            # Already approved from this side — idempotent, just return.
            return child

        # Flip to ACTIVE if both sides have approved.
        if child.approved_by_a and child.approved_by_b:
            child.status = ChildProfileStatus.ACTIVE.value

        await self.db.commit()
        await self.db.refresh(child)
        return child

    async def create_court_custody_case(
        self,
        family_file_id: str,
        data: CourtCustodyCaseCreate,
        user: User
    ) -> CourtCustodyCase:
        """
        Link a Court Custody Case to a Family File.

        When a Court Custody Case exists, parents can only create QuickAccords,
        not new SharedCare Agreements.

        Args:
            family_file_id: ID of the Family File
            data: Court case data
            user: User creating the link

        Returns:
            Created CourtCustodyCase
        """
        family_file = await self.get_family_file(family_file_id, user)

        # Check if court case already exists
        if family_file.court_custody_case:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A Court Custody Case is already linked to this Family File"
            )

        # Create the court custody case
        court_case = CourtCustodyCase(
            id=str(uuid.uuid4()),
            family_file_id=family_file.id,
            case_number=data.case_number,
            case_type=data.case_type,
            jurisdiction_state=data.jurisdiction_state,
            jurisdiction_county=data.jurisdiction_county,
            court_name=data.court_name,
            petitioner_id=user.id,
            filing_date=data.filing_date,
        )
        self.db.add(court_case)

        # Update Family File status
        family_file.status = FamilyFileStatus.COURT_LINKED.value

        await self.db.commit()
        await self.db.refresh(court_case)

        return court_case

    def _has_access(self, family_file: FamilyFile, user: User) -> bool:
        """Check if user has access to a Family File."""
        return (
            family_file.parent_a_id == user.id or
            family_file.parent_b_id == user.id or
            (family_file.parent_b_email and family_file.parent_b_email.lower() == user.email.lower())
        )

    async def delete_family_file(
        self,
        family_file_id: str,
        user: User
    ) -> None:
        """
        Delete a Family File.

        Only the creator (Parent A) can delete a Family File.
        The Family File must not have active court cases.

        Args:
            family_file_id: ID of the Family File
            user: User requesting deletion

        Raises:
            HTTPException: If deletion not allowed or fails
        """
        family_file = await self.get_family_file(family_file_id, user)

        # Only Parent A (creator) can delete
        if family_file.parent_a_id != user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the creator of this Family File can delete it"
            )

        # Don't allow deletion if court case is linked
        if family_file.status == FamilyFileStatus.COURT_LINKED.value:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot delete a Family File with an active Court Case"
            )

        try:
            # Delete associated records (cascading should handle most)
            await self.db.delete(family_file)
            await self.db.commit()
        except Exception as e:
            await self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to delete Family File: {str(e)}"
            )

    async def remove_parent_b(
        self,
        family_file_id: str,
        user: User
    ) -> FamilyFile:
        """
        Remove Parent B from a Family File.

        Only the creator (Parent A) can remove Parent B.
        This revokes Parent B's access and clears their invitation.

        Args:
            family_file_id: ID of the Family File
            user: User requesting removal

        Returns:
            Updated FamilyFile

        Raises:
            HTTPException: If removal not allowed
        """
        family_file = await self.get_family_file(family_file_id, user)

        # Only Parent A can remove Parent B
        if family_file.parent_a_id != user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the creator of this Family File can remove the co-parent"
            )

        # Check if there's a Parent B to remove
        if not family_file.parent_b_id and not family_file.parent_b_email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No co-parent to remove from this Family File"
            )

        # Don't allow removal if court case is linked
        if family_file.status == FamilyFileStatus.COURT_LINKED.value:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot remove co-parent when a Court Case is active"
            )

        # Clear Parent B fields
        family_file.parent_b_id = None
        family_file.parent_b_email = None
        family_file.parent_b_role = None
        family_file.parent_b_invited_at = None
        family_file.parent_b_joined_at = None
        family_file.updated_at = datetime.utcnow()

        await self.db.commit()
        await self.db.refresh(family_file)

        return family_file

    async def _send_parent_b_invitation(
        self,
        family_file: FamilyFile,
        inviter: User
    ) -> None:
        """Send invitation email to Parent B."""
        try:
            # Build invitation link
            invite_link = f"{settings.FRONTEND_URL}/family-files/{family_file.id}/accept"

            inviter_name = f"{inviter.first_name} {inviter.last_name}"

            # Get children names if loaded
            children_names = []
            try:
                if family_file.children:
                    children_names = [
                        f"{c.first_name} {c.last_name}".strip()
                        for c in family_file.children
                        if c.first_name
                    ]
            except Exception:
                pass  # Children may not be loaded

            logger.info(
                f"Sending co-parent invitation: to={family_file.parent_b_email}, "
                f"from={inviter_name}, file={family_file.title}, "
                f"email_enabled={self.email_service.enabled}"
            )

            result = await self.email_service.send_case_invitation(
                to_email=family_file.parent_b_email,
                to_name="Co-Parent",
                inviter_name=inviter_name,
                case_name=family_file.title,
                invitation_link=invite_link,
                children_names=children_names,
            )
            logger.info(f"Co-parent invitation email result: {result}")
        except Exception as e:
            # Log but don't fail the operation if email fails
            logger.error(f"Failed to send co-parent invitation email: {type(e).__name__}: {e}")
            capture_error(e)


# Standalone helper function for accessing family files
async def get_user_family_file(
    db: AsyncSession,
    user_id: str,
    family_file_id: str
) -> FamilyFile:
    """
    Get a family file for a user, verifying access.

    Args:
        db: Database session
        user_id: ID of the user requesting access
        family_file_id: ID of the family file

    Returns:
        FamilyFile if user has access

    Raises:
        HTTPException: If not found or access denied
    """
    result = await db.execute(
        select(FamilyFile)
        .options(selectinload(FamilyFile.children))
        .where(
            FamilyFile.id == family_file_id,
            or_(
                FamilyFile.parent_a_id == user_id,
                FamilyFile.parent_b_id == user_id
            )
        )
    )
    family_file = result.scalar_one_or_none()

    if not family_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family file not found or access denied"
        )

    return family_file
