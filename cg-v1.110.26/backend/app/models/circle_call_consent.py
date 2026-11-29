"""A Circle contact's agreement to have calls with the children recorded.

Calls between a child and a Circle contact (grandparent, aunt, coach...) are
recorded and transcribed for safety. Before a contact can join their first
call they must read the notice and tick "I agree". One row per contact per
notice version: when the wording changes (new version), the contact is asked
again.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDMixin


class CircleCallConsent(Base, UUIDMixin):
    __tablename__ = "circle_call_consents"
    __table_args__ = (
        UniqueConstraint(
            "circle_contact_id", "text_version", name="uq_circle_call_consents_contact_version"
        ),
    )

    circle_contact_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("circle_contacts.id", ondelete="CASCADE"), index=True
    )
    # The CircleUser login that ticked the box (audit only).
    circle_user_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    text_version: Mapped[str] = mapped_column(String(40))
    consented_at: Mapped[datetime] = mapped_column(DateTime)  # naive UTC
    ip_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)

    def __repr__(self) -> str:
        return f"<CircleCallConsent contact={self.circle_contact_id} v={self.text_version}>"
