"""Per-family feature flags.

Lets new behaviour (schedule generator v2, enforced check-in windows,
supervised visits, ...) roll out family by family instead of all at once.
A row overrides the global default from `app.services.feature_flags`.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDMixin


class FamilyFeatureFlag(Base, UUIDMixin):
    __tablename__ = "family_feature_flags"
    __table_args__ = (
        UniqueConstraint("family_file_id", "flag", name="uq_family_feature_flag"),
    )

    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )
    flag: Mapped[str] = mapped_column(String(64))
    enabled: Mapped[bool] = mapped_column(Boolean)
    updated_by: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
