"""Per-parent ARIA safety preferences for one family file.

One row per (family file, parent). Both parents can see each other's choices.
Where the two disagree on a safety setting, the stricter one applies to the
whole family (see ``services/aria_family_settings.effective``). The weekly
digest and notification channels are personal: each parent's own row decides
what that parent receives.

No child data is stored here.
"""

from __future__ import annotations

from typing import Optional

from sqlalchemy import Boolean, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UUIDMixin


class FamilyAriaSettings(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "family_aria_settings"
    __table_args__ = (
        UniqueConstraint("family_file_id", "user_id", name="uq_family_aria_settings_family_user"),
    )

    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True
    )

    # standard | strict
    strictness: Mapped[str] = mapped_column(String(20), default="standard", server_default="standard")
    # Topics ARIA watches for on parent <-> child calls.
    watch_court_talk: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    watch_disparaging: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    watch_adult_topics: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # On-device child wellbeing signal during calls.
    child_wellbeing_signal: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # Personal: this parent's weekly digest and how they are told.
    weekly_digest: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    notify_push: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    notify_email: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # ISO week ("2026-W49") of the last digest sent to this parent, so a week
    # is never sent twice.
    last_digest_week: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
