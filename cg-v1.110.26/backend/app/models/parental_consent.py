"""Verifiable parental consent (COPPA) for a child's KidSpace use.

Before KidSpace collects anything from a child (a sign-in, messages, calls,
screen time...), a parent on the child's family file reads the direct notice
and proves they are an adult with a payment method: either a small card
charge that is refunded straight away, or an active paid subscription whose
payment went through.

One row per attempt. A row is ``pending`` while the card step is in flight,
``active`` once verified, and ``withdrawn`` when either parent takes consent
back. Only one row per child may be ``active`` at a time; the service layer
enforces that.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UUIDMixin

# Verification methods
METHOD_CARD_TRANSACTION = "card_transaction"
METHOD_PAID_SUBSCRIPTION = "paid_subscription"
CONSENT_METHODS = (METHOD_CARD_TRANSACTION, METHOD_PAID_SUBSCRIPTION)

# Lifecycle
STATUS_PENDING = "pending"
STATUS_ACTIVE = "active"
STATUS_WITHDRAWN = "withdrawn"
STATUS_FAILED = "failed"
CONSENT_STATUSES = (STATUS_PENDING, STATUS_ACTIVE, STATUS_WITHDRAWN, STATUS_FAILED)


class ParentalConsent(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "parental_consents"
    __table_args__ = (
        Index("ix_parental_consents_child_status", "child_id", "status"),
    )

    child_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("children.id", ondelete="CASCADE"), index=True
    )
    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )

    status: Mapped[str] = mapped_column(String(20), default=STATUS_PENDING)
    method: Mapped[str] = mapped_column(String(30))

    # The notice the parent read, stored verbatim so the record shows exactly
    # what was agreed to even after the wording changes.
    notice_version: Mapped[str] = mapped_column(String(40))
    notice_text: Mapped[str] = mapped_column(Text)

    # Who and from where (naive UTC timestamps)
    granted_by: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    granted_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    ip_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)

    # card_transaction evidence
    stripe_payment_intent_id: Mapped[Optional[str]] = mapped_column(
        String(100), nullable=True, index=True
    )
    amount_cents: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    stripe_refund_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    # succeeded | pending | failed — a failed refund still leaves consent
    # verified; it is flagged for a manual refund.
    refund_status: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)

    # paid_subscription evidence
    stripe_subscription_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)

    # Other parent told about the consent (direct notice to both parents)
    other_parent_notified_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    # Withdrawal (either parent)
    withdrawn_by: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    withdrawn_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    withdrawal_reason: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)

    def __repr__(self) -> str:
        return f"<ParentalConsent child={self.child_id} {self.method} {self.status}>"
