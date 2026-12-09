"""Legal-hold register: an admin-placed hold on a family file's data.

Retention (``app/services/retention.py``) skips anything covered by an active
hold, on top of the holds it already infers from per-record ``legal_hold`` /
``is_protected`` flags. ``record_type`` NULL holds the whole family file;
otherwise it names one retention policy (see ``retention.HOLDABLE_RECORD_TYPES``).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Optional

from sqlalchemy import Date, DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDMixin


class LegalHold(Base, UUIDMixin):
    __tablename__ = "legal_holds"

    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id"), index=True
    )
    record_type: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    reason: Mapped[str] = mapped_column(Text)
    placed_by: Mapped[str] = mapped_column(String(36))
    placed_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    review_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    released_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, index=True)
    released_by: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    release_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    @property
    def is_active(self) -> bool:
        return self.released_at is None
