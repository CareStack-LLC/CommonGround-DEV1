"""Add DB-backed PIN lockout columns to child_users.

The child PIN login (4-6 digits) had no attempt limit. Redis-only lockouts fail
open when the Upstash quota is exhausted, so the counter lives on the row.

Revision ID: child_pin_lockout_2811
Revises: retire_pro_starter_2807
"""
import sqlalchemy as sa

import migration_guards as mg


revision = "child_pin_lockout_2811"
down_revision = "retire_pro_starter_2807"
branch_labels = None
depends_on = None


def upgrade() -> None:
    mg.safe_add_column(
        "child_users",
        sa.Column(
            "failed_pin_attempts", sa.Integer(), nullable=False, server_default="0"
        ),
    )
    mg.safe_add_column(
        "child_users",
        sa.Column("pin_locked_until", sa.DateTime(), nullable=True),
    )


def downgrade() -> None:
    mg.safe_drop_column("child_users", "pin_locked_until")
    mg.safe_drop_column("child_users", "failed_pin_attempts")
