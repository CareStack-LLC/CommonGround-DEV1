"""CustodyInterval: who is scheduled to have the children, from when to when.

Written by the schedule engine (app.services.schedule_engine) from an active
agreement's ScheduleRules. Intervals tile time with no gaps; exchanges are the
boundaries. Actual custody (check-ins, missed exchanges) is tracked separately
in CustodyDayRecord — this table is the plan, not the evidence.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Index, JSON, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDMixin


class CustodyInterval(Base, UUIDMixin):
    __tablename__ = "custody_intervals"
    __table_args__ = (
        Index("ix_custody_intervals_family_start", "family_file_id", "start_at"),
    )

    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )
    agreement_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("agreements.id"), nullable=True, index=True
    )
    child_ids: Mapped[list] = mapped_column(JSON, default=list)
    custodial_parent_id: Mapped[str] = mapped_column(String(36), index=True)

    start_at: Mapped[datetime] = mapped_column(DateTime)  # naive UTC
    end_at: Mapped[datetime] = mapped_column(DateTime)  # naive UTC, exclusive

    # base | season:<name> | holiday:<name> | swap | override
    source: Mapped[str] = mapped_column(String(80), default="base")
    # active | superseded
    status: Mapped[str] = mapped_column(String(20), default="active", index=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
