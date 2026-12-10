"""kidspace_activity: per-child watching and reading history (PAR-04).

Title id, kind, start and last-renewed time only; kept 90 days.

Revision ID: kidspace_activity_1211
Revises: circle_users_revoked_1211
Create Date: 2026-12-11
"""
import sqlalchemy as sa
from alembic import op


revision = "kidspace_activity_1211"
down_revision = "circle_users_revoked_1211"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "kidspace_activity",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("child_id", sa.String(36), nullable=False),
        sa.Column("family_file_id", sa.String(36), nullable=True),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("title_id", sa.String(64), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_kidspace_activity_child_id", "kidspace_activity", ["child_id"])
    op.create_index(
        "ix_kidspace_activity_child_started", "kidspace_activity", ["child_id", "started_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_kidspace_activity_child_started", table_name="kidspace_activity")
    op.drop_index("ix_kidspace_activity_child_id", table_name="kidspace_activity")
    op.drop_table("kidspace_activity")
