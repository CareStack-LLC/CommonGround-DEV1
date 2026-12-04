"""KidSpace call windows and Goodnight calls.

* ``CallWindowRule``: when the parent who doesn't have the children that day
  (the "away parent", read from the custody calendar) may call them, or be
  called by them. A family-level agreement between the co-parents: it only
  takes effect once both parents approve it, and ending one also needs both.
  No child data is held here (the rule applies to every child on the file).
* ``KidSpaceCallSettings``: per-family call preferences (Goodnight length).
* ``GoodnightCall``: the short bedtime preset attached to one KidSpace call.
  Deleted with its call (``ON DELETE CASCADE``) and with the child's data.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UUIDMixin

# Rule lifecycle
RULE_PENDING = "pending"    # proposed by one parent, waiting for the other
RULE_ACTIVE = "active"      # both parents approved: enforced
RULE_DECLINED = "declined"  # the other parent said no
RULE_RETIRED = "retired"    # both parents agreed to end it

# What the rule opens
OCCASION_DAILY = "daily"                  # a time range on chosen weekdays
OCCASION_CHILD_BIRTHDAY = "child_birthday"  # all day on the child's birthday

GOODNIGHT_MAX_MINUTES = 15
GOODNIGHT_DEFAULT_MINUTES = 10
# After the timer: the "Time for bed" screen stays up this long for goodbyes.
GOODNIGHT_GOODBYE_SECONDS = 60


class CallWindowRule(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "kidspace_call_window_rules"
    __table_args__ = (
        Index("ix_call_window_rules_family_status", "family_file_id", "status"),
    )

    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )
    # Who the rule restricts. Only the away parent today.
    applies_to: Mapped[str] = mapped_column(String(20), default="away_parent")
    occasion: Mapped[str] = mapped_column(String(30), default=OCCASION_DAILY)
    # 0 = Monday ... 6 = Sunday. Empty list = every day.
    days_of_week: Mapped[list] = mapped_column(JSON, default=list)
    # Local wall-clock times in the family's timezone, "HH:MM". An end at or
    # before the start crosses midnight. Unused for birthday rules.
    start_time: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)
    end_time: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)
    label: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)

    status: Mapped[str] = mapped_column(String(20), default=RULE_PENDING, index=True)
    proposed_by: Mapped[str] = mapped_column(String(36))
    approved_by_parent_a_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    approved_by_parent_b_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    declined_by: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    declined_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    retire_requested_by: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    retire_requested_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    retired_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    activated_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class KidSpaceCallSettings(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "kidspace_call_settings"

    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), unique=True, index=True
    )
    goodnight_minutes: Mapped[int] = mapped_column(Integer, default=GOODNIGHT_DEFAULT_MINUTES)
    updated_by: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)


class GoodnightCall(Base, UUIDMixin):
    __tablename__ = "kidspace_goodnight_calls"

    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("kidcoms_sessions.id", ondelete="CASCADE"), unique=True, index=True
    )
    family_file_id: Mapped[str] = mapped_column(String(36), index=True)
    child_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("children.id", ondelete="CASCADE"), index=True
    )
    parent_id: Mapped[str] = mapped_column(String(36), index=True)
    started_by_type: Mapped[str] = mapped_column(String(20))  # parent | child
    minutes: Mapped[int] = mapped_column(Integer)
    # story (library book via playback grants) | game (a calm arcade game)
    content_kind: Mapped[str] = mapped_column(String(10), default="story")
    content_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    content_title: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    # Server-side deadline: when the timer runs out the call is ended (the
    # Daily room is deleted, which removes everyone) after the goodbye minute.
    ends_at: Mapped[datetime] = mapped_column(DateTime)  # naive UTC
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    ended_reason: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    recording: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
