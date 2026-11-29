"""Per-parent, per-family generation number for the private calendar feed.

The feed URL carries an HMAC over (user, family, generation). Resetting the
link bumps the generation, so every older URL stops working. No row means
generation 0, which signs exactly like the original links did, so links
handed out before this table existed keep working until a parent resets.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDMixin


class CalendarFeedKey(Base, UUIDMixin):
    __tablename__ = "calendar_feed_keys"
    __table_args__ = (
        UniqueConstraint("user_id", "family_file_id", name="uq_calendar_feed_keys_user_family"),
    )

    user_id: Mapped[str] = mapped_column(String(36), index=True)
    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )
    generation: Mapped[int] = mapped_column(Integer, default=0)
    rotated_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)  # naive UTC
