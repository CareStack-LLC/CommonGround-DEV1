"""AI-supervised parent-child visits.

SupervisionProfile: the rules for one supervised parent in a family (who is
supervised, topics to avoid, limits). Active only once BOTH parents approve,
or when it comes from a court order.

SupervisedSession: one supervised call (a KidComs session). The supervised
parent's device relays their own microphone audio; the server transcribes and
checks it, escalates warn -> pause -> end, and fails closed if the relay stops.

SupervisionEvent: append-only, hash-chained log of transcript lines, flags and
actions. Each row's hash covers the previous row's hash, so any later edit or
deletion is detectable in the session report.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDMixin

DEFAULT_PROHIBITED_TOPICS = [
    "disparaging or blaming the other parent",
    "discussing the court case, custody dispute or adult conflicts",
    "questioning the child about the other parent's home or relationships",
    "asking the child to keep secrets or carry messages",
    "pressuring the child about where they want to live",
    "asking for the child's location, address or school details",
    "threats, intimidation, or frightening the child",
]


class SupervisionProfile(Base, UUIDMixin):
    __tablename__ = "supervision_profiles"

    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )
    supervised_parent_id: Mapped[str] = mapped_column(String(36), index=True)
    prohibited_topics: Mapped[list] = mapped_column(JSON, default=list)
    max_duration_minutes: Mapped[int] = mapped_column(Integer, default=60)
    # Optional allowed windows: [{"weekday": 0-6, "start": "17:00", "end": "19:00"}] (family tz)
    allowed_windows: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    # court_order | parents_agreed
    source: Mapped[str] = mapped_column(String(30), default="parents_agreed")
    court_order_upload_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    # pending | active | revoked
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)
    created_by: Mapped[str] = mapped_column(String(36))
    approved_by: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class SupervisedSession(Base, UUIDMixin):
    __tablename__ = "supervised_sessions"

    profile_id: Mapped[str] = mapped_column(String(36), ForeignKey("supervision_profiles.id"), index=True)
    family_file_id: Mapped[str] = mapped_column(String(36), index=True)
    kidcoms_session_id: Mapped[str] = mapped_column(String(36), index=True)
    room_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    supervised_parent_id: Mapped[str] = mapped_column(String(36))
    # active | paused | ended
    status: Mapped[str] = mapped_column(String(20), default="active", index=True)
    strikes: Mapped[int] = mapped_column(Integer, default=0)
    analysis_failures: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    last_heartbeat_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    paused_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    # completed | ended_for_violation | ended_no_monitoring | ended_time_limit
    outcome: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    last_hash: Mapped[str] = mapped_column(String(64), default="0" * 64)
    # Fallback mode: audio relayed from the supervised parent's own device.
    assurance: Mapped[str] = mapped_column(String(30), default="client_relay")
    report_sent: Mapped[bool] = mapped_column(Boolean, default=False)
    # Legal hold (retention and deletion jobs skip held rows). Migration *_c3.
    legal_hold: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")


class SupervisionEvent(Base, UUIDMixin):
    __tablename__ = "supervision_events"

    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("supervised_sessions.id", ondelete="CASCADE"), index=True
    )
    seq: Mapped[int] = mapped_column(Integer)
    at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    # transcript | flag | warning | pause | resume | end | consent | gap
    kind: Mapped[str] = mapped_column(String(20))
    text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    data: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    prev_hash: Mapped[str] = mapped_column(String(64))
    hash: Mapped[str] = mapped_column(String(64))
