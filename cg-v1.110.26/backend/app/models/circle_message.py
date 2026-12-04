"""
CircleMessage model for standalone text messaging between children, parents, and circle contacts.

All messages are analyzed by ARIA child-safety monitoring before delivery.
Messages form a unified communication system independent of video/voice call sessions.
"""

from datetime import datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, String, Text, Integer, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, UUIDMixin


class SenderType:
    """Valid sender/recipient types for circle messages."""
    CHILD = "child"
    PARENT_A = "parent_a"
    PARENT_B = "parent_b"
    CIRCLE_CONTACT = "circle_contact"


class CircleMessage(Base, UUIDMixin, TimestampMixin):
    """
    CircleMessage - Standalone text messages between children and their circle.

    Supports child ↔ circle contacts, child ↔ parents communication.
    All messages are analyzed by ARIA for child safety before display.
    Flagged messages are stored for parent review; severe messages are hidden.
    """

    __tablename__ = "circle_messages"

    # Family context
    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )
    child_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("children.id", ondelete="CASCADE"), index=True
    )

    # Sender info
    sender_id: Mapped[str] = mapped_column(String(36), index=True)
    sender_type: Mapped[str] = mapped_column(String(20))  # child, parent_a, parent_b, circle_contact
    sender_name: Mapped[str] = mapped_column(String(100))

    # Recipient info
    recipient_id: Mapped[str] = mapped_column(String(36), index=True)
    recipient_type: Mapped[str] = mapped_column(String(20))  # child, parent_a, parent_b, circle_contact

    # Message content
    content: Mapped[str] = mapped_column(Text)
    original_content: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Stored if ARIA modifies

    # Attachment (optional media/file). Holds the storage path only (bucket
    # MESSAGE_ATTACHMENTS); a short-lived signed URL is made on every read.
    attachment_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    attachment_type: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)  # image, video, file
    attachment_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    attachment_size: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)  # bytes

    # Set when a parent posts into a child <-> contact conversation from the
    # oversight view: the message (recipient = the child) is shown to the
    # child AND to this contact, labelled as from the parent. Migration *_k1.
    thread_contact_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)

    # ARIA child-safety analysis
    aria_analyzed: Mapped[bool] = mapped_column(Boolean, default=False)
    aria_flagged: Mapped[bool] = mapped_column(Boolean, default=False)
    aria_category: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    aria_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    aria_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    # ARIA intervention tracking (v2)
    user_action: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)  # accepted/modified/sent_anyway/cancelled/blocked
    aria_intervention_level: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)  # 1=mild, 2=moderate, 3=severe, 4=blocked
    aria_all_categories: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # JSON array of all detected categories
    aria_suggested_rewrite: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # What ARIA suggested
    aria_response_time_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)  # Analysis latency

    # Delivery status
    is_delivered: Mapped[bool] = mapped_column(Boolean, default=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)
    is_hidden: Mapped[bool] = mapped_column(Boolean, default=False)  # Hidden due to severe ARIA flag
    # True when the AI layer could not run and the message was delivered on the
    # regex check alone. Shown to parents in the oversight view.
    unreviewed_by_ai: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false", nullable=False
    )

    # Timestamps
    sent_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    read_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    # Legal hold (retention and deletion jobs skip held rows). Migration *_c3.
    legal_hold: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    # Relationships
    family_file = relationship("FamilyFile")
    child = relationship("Child")

    # Indexes for efficient queries
    __table_args__ = (
        Index("ix_circle_messages_conversation", "child_id", "sender_id", "recipient_id", "sent_at"),
        Index("ix_circle_messages_family_time", "family_file_id", "child_id", "sent_at"),
        Index("ix_circle_messages_flagged", "family_file_id", "aria_flagged"),
        Index("ix_circle_messages_unread", "recipient_id", "is_read", "is_hidden"),
    )

    def __repr__(self) -> str:
        flag_status = " [FLAGGED]" if self.aria_flagged else ""
        hidden_status = " [HIDDEN]" if self.is_hidden else ""
        return f"<CircleMessage from {self.sender_name} ({self.sender_type}){flag_status}{hidden_status}>"

    def mark_read(self) -> None:
        """Mark message as read."""
        if not self.is_read:
            self.is_read = True
            self.read_at = datetime.utcnow()


class ChatSafetyAction:
    """What the server did with a flagged attempt."""
    BLOCKED = "blocked"                      # refused outright, nothing saved to the conversation
    REWRITE_OFFERED = "rewrite_offered"      # not delivered; sender was asked to reword
    DELIVERED_FLAGGED = "delivered_flagged"  # delivered and flagged (a child's distress message)
    IMAGE_REFUSED = "image_refused"          # picture failed the image check, not stored


class ChatSafetyEvent(Base, UUIDMixin):
    """
    One row per flagged or blocked attempt in any chat a child takes part in
    (My Circle chat and the parent-child inbox).

    A blocked message never becomes a CircleMessage / ParentChildMessage row, so
    this table is the only trace of it. Parents (and professionals with access to
    the family file) audit it; the original text is never returned to a child.
    """

    __tablename__ = "chat_safety_events"

    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )
    child_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("children.id", ondelete="CASCADE"), index=True, nullable=True
    )
    channel: Mapped[str] = mapped_column(String(20))  # circle | parent_child

    sender_type: Mapped[str] = mapped_column(String(20))  # child, parent_a, parent_b, parent, circle_contact
    sender_id: Mapped[str] = mapped_column(String(36), index=True)
    sender_name: Mapped[str] = mapped_column(String(200))
    recipient_type: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    recipient_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)

    category: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    all_categories: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    severity: Mapped[str] = mapped_column(String(20))  # mild, moderate, severe
    reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    original_content: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    suggested_rewrite: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    attachment_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)

    action_taken: Mapped[str] = mapped_column(String(30))  # see ChatSafetyAction
    analysis_source: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    ai_unavailable: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    parents_notified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    message_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    # Legal hold (retention and deletion jobs skip held rows). Migration *_c3.
    legal_hold: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, nullable=False, index=True
    )

    __table_args__ = (
        Index("ix_chat_safety_events_family_time", "family_file_id", "created_at"),
    )

    def __repr__(self) -> str:
        return f"<ChatSafetyEvent {self.action_taken} {self.severity} from {self.sender_type}>"


class CircleMessageUpload(Base, UUIDMixin):
    """
    A picture the server stored for a circle message after it passed the image
    check. A send request may only reference an attachment URL that has a row
    here for the same sender.
    """

    __tablename__ = "circle_message_uploads"

    uploader_type: Mapped[str] = mapped_column(String(20))  # child | circle_contact | parent
    uploader_id: Mapped[str] = mapped_column(String(36), index=True)
    family_file_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)

    storage_path: Mapped[str] = mapped_column(String(500))
    url: Mapped[str] = mapped_column(Text)
    url_hash: Mapped[str] = mapped_column(String(64), index=True)  # sha256(url), for lookup
    file_name: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(100))
    file_size: Mapped[int] = mapped_column(Integer)

    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, nullable=False
    )
