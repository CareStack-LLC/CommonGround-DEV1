"""circle_users.sessions_revoked_at: sign a Circle contact out everywhere.

A Circle contact's 1-hour session cookie whose `iat` is before this naive-UTC
boundary is rejected (set by a password reset, so someone who knew the old
password loses the session too). Mirrors users.sessions_revoked_at; does not
depend on Redis. Idempotent (ADD COLUMN IF NOT EXISTS).

Revision ID: circle_users_revoked_1211
Revises: aria_events_heal_1210
Create Date: 2026-12-11
"""
import sqlalchemy as sa

import migration_guards as mg


revision = "circle_users_revoked_1211"
down_revision = "aria_events_heal_1210"
branch_labels = None
depends_on = None


def upgrade() -> None:
    mg.safe_add_column("circle_users", sa.Column("sessions_revoked_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    mg.safe_drop_column("circle_users", "sessions_revoked_at")
