"""Track 24h / 2h handoff reminders on each instance.

Revision ID: reminder_tracking_2811
Revises: kidspace_controls_2811
"""
import sqlalchemy as sa

import migration_guards as mg


revision = "reminder_tracking_2811"
down_revision = "kidspace_controls_2811"
branch_labels = None
depends_on = None


def upgrade() -> None:
    mg.safe_add_column("custody_exchange_instances", sa.Column("reminder_24h_sent_at", sa.DateTime(), nullable=True))
    mg.safe_add_column("custody_exchange_instances", sa.Column("reminder_2h_sent_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    mg.safe_drop_column("custody_exchange_instances", "reminder_2h_sent_at")
    mg.safe_drop_column("custody_exchange_instances", "reminder_24h_sent_at")
