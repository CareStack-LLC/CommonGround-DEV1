"""Child data rights: safety-only recordings and legal-hold flags.

* circle_call_sessions: daily_recording_id, safety_flagged, safety_flag_reason,
  safety_flagged_at, legal_hold (recordings start only on a safety flag).
* recordings: safety_flagged, safety_flag_reason (legal hold = is_protected).
* legal_hold on call_monitor_sessions, supervised_sessions, kidcoms_sessions,
  circle_messages, parent_child_messages, chat_safety_events: the nightly
  retention job and child-data deletion skip held rows.

Revision ID: child_data_rights_c3
Revises: coppa_hardening_c4
"""
import sqlalchemy as sa
from alembic import op  # noqa: F401

import migration_guards as mg


revision = "child_data_rights_c3"
down_revision = "coppa_hardening_c4"
branch_labels = None
depends_on = None

_HOLD_TABLES = (
    "circle_call_sessions",
    "call_monitor_sessions",
    "supervised_sessions",
    "kidcoms_sessions",
    "circle_messages",
    "parent_child_messages",
    "chat_safety_events",
)


def _flag(name: str) -> sa.Column:
    return sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.false())


def upgrade() -> None:
    mg.safe_add_column("circle_call_sessions", sa.Column("daily_recording_id", sa.String(100), nullable=True))
    mg.safe_add_column("circle_call_sessions", _flag("safety_flagged"))
    mg.safe_add_column("circle_call_sessions", sa.Column("safety_flag_reason", sa.Text(), nullable=True))
    mg.safe_add_column("circle_call_sessions", sa.Column("safety_flagged_at", sa.DateTime(), nullable=True))
    mg.safe_add_column("recordings", _flag("safety_flagged"))
    mg.safe_add_column("recordings", sa.Column("safety_flag_reason", sa.Text(), nullable=True))
    for table in _HOLD_TABLES:
        mg.safe_add_column(table, _flag("legal_hold"))


def downgrade() -> None:
    for table in _HOLD_TABLES:
        mg.safe_drop_column(table, "legal_hold")
    mg.safe_drop_column("recordings", "safety_flag_reason")
    mg.safe_drop_column("recordings", "safety_flagged")
    for col in ("safety_flagged_at", "safety_flag_reason", "safety_flagged", "daily_recording_id"):
        mg.safe_drop_column("circle_call_sessions", col)
