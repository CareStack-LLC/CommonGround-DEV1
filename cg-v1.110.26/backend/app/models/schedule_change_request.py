"""A parent's request to change who has the children for a window of time.

Approved requests are overlaid on the generated schedule every time it is
regenerated (see schedule_engine.sync.materialize), so they move handoffs,
intervals and the custody tracker together.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDMixin


class ScheduleChangeRequest(Base, UUIDMixin):
    __tablename__ = "schedule_change_requests"

    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )
    requested_by: Mapped[str] = mapped_column(String(36))
    # Who will have the children during [start_at, end_at)
    custodial_parent_id: Mapped[str] = mapped_column(String(36))
    start_at: Mapped[datetime] = mapped_column(DateTime)  # naive UTC
    end_at: Mapped[datetime] = mapped_column(DateTime)  # naive UTC
    reason: Mapped[str] = mapped_column(Text)
    # pending | approved | declined | cancelled | expired
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    responded_by: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    responded_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    response_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
