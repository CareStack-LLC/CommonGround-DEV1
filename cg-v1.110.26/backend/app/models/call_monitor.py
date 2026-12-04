"""Live speech monitoring for calls with a child (outside supervised visits).

CallMonitorSession: one monitored adult on one call. The adult's own device
relays its microphone in short clips; the server transcribes each clip, checks
it against the policy for that kind of call, and acts through Daily.

  policy "circle"        child <-> approved Circle contact. Always on, fails
                         closed: no checks means the contact is paused, then
                         the call ends.
  policy "parent_child"  ordinary parent <-> child call. On when the family's
                         `call_monitoring` flag is on, fails soft: a gap is
                         recorded and the call continues.

CallMonitorEvent: append-only, hash-chained log of what the monitor did
(flags, warnings, pauses, gaps, the end). Clean speech is not stored; only the
words that were flagged are kept, for the parents' record.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDMixin


class CallMonitorSession(Base, UUIDMixin):
    __tablename__ = "call_monitor_sessions"

    family_file_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("family_files.id", ondelete="CASCADE"), index=True
    )
    # circle | parent_child
    policy: Mapped[str] = mapped_column(String(20))
    # Exactly one of these is set: which call this monitor belongs to.
    circle_call_session_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    kidcoms_session_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    room_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True, index=True)
    child_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)

    # The adult whose microphone is checked.
    # circle_contact (id = circle_contacts.id) | parent (id = users.id)
    monitored_party_type: Mapped[str] = mapped_column(String(20))
    monitored_party_id: Mapped[str] = mapped_column(String(36), index=True)
    # The user_id on that adult's Daily token (used to find them in the room).
    daily_user_id: Mapped[str] = mapped_column(String(36))

    # active | paused | ended
    status: Mapped[str] = mapped_column(String(20), default="active", index=True)
    # violation (the adult must acknowledge) | monitoring (uploads stopped; lifts when
    # they return) | unchecked (clips can't be checked; lifts when one is)
    pause_kind: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    # pending (nothing checked yet) | ok | gap (checks are not running right now)
    coverage: Mapped[str] = mapped_column(String(20), default="pending")
    strikes: Mapped[int] = mapped_column(Integer, default=0)
    # Consecutive transcription / policy-check failures, and when they began.
    failures: Mapped[int] = mapped_column(Integer, default=0)
    failing_since: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    started_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    # Last upload of any kind (clip or heartbeat) from the adult's device.
    last_heartbeat_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    # Last time a clip was actually checked (or a heartbeat said there was nothing to check).
    last_ok_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    paused_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    # completed | ended_for_violation | ended_no_monitoring | ended_no_enforcement | contact_left
    outcome: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)

    last_hash: Mapped[str] = mapped_column(String(64), default="0" * 64)
    # Counters for the record: clips, silent/muted heartbeats, failures, gaps.
    stats: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    # started | failed | None (not attempted). Set when the call's recording starts.
    recording_status: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    # Highest strike the other parent has already been told about (parent_child).
    notified_strikes: Mapped[int] = mapped_column(Integer, default=0)
    assurance: Mapped[str] = mapped_column(String(30), default="client_relay")
    report_sent: Mapped[bool] = mapped_column(Boolean, default=False)
    # Legal hold (retention and deletion jobs skip held rows). Migration *_c3.
    legal_hold: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")


class CallMonitorEvent(Base, UUIDMixin):
    __tablename__ = "call_monitor_events"

    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("call_monitor_sessions.id", ondelete="CASCADE"), index=True
    )
    seq: Mapped[int] = mapped_column(Integer)
    at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    # start | flag | warning | pause | resume | gap | gap_end | self_reported_mute
    # | recording | notify | end
    kind: Mapped[str] = mapped_column(String(24))
    text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    data: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    prev_hash: Mapped[str] = mapped_column(String(64))
    hash: Mapped[str] = mapped_column(String(64))
