"""Schedule change requests (swaps that actually change the schedule).

Revision ID: change_requests_2811
Revises: parent_order_uploads_2811
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "change_requests_2811"
down_revision = "parent_order_uploads_2811"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if mg.has_table("schedule_change_requests"):
        return
    op.create_table(
        "schedule_change_requests",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("family_file_id", sa.String(36),
                  sa.ForeignKey("family_files.id", ondelete="CASCADE"), nullable=False),
        sa.Column("requested_by", sa.String(36), nullable=False),
        sa.Column("custodial_parent_id", sa.String(36), nullable=False),
        sa.Column("start_at", sa.DateTime(), nullable=False),
        sa.Column("end_at", sa.DateTime(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("responded_by", sa.String(36), nullable=True),
        sa.Column("responded_at", sa.DateTime(), nullable=True),
        sa.Column("response_note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_schedule_change_requests_family_file_id", "schedule_change_requests", ["family_file_id"])
    op.create_index("ix_schedule_change_requests_status", "schedule_change_requests", ["status"])


def downgrade() -> None:
    mg.safe_drop_table("schedule_change_requests")
