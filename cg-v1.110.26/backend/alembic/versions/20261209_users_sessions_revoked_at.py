"""users.sessions_revoked_at: DB-backed session revocation.

Every access/refresh token whose `iat` is before this naive-UTC boundary is
rejected (POST /auth/logout-all, password reset). Unlike the Redis blacklist it
cannot fail open when Redis is unavailable. Idempotent (ADD COLUMN IF NOT EXISTS).

Revision ID: users_sessions_revoked_0912
Revises: resend_column_names_0414
Create Date: 2026-12-09
"""
import sqlalchemy as sa

import migration_guards as mg


revision = "users_sessions_revoked_0912"
down_revision = "resend_column_names_0414"
branch_labels = None
depends_on = None


def upgrade() -> None:
    mg.safe_add_column("users", sa.Column("sessions_revoked_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    mg.safe_drop_column("users", "sessions_revoked_at")
