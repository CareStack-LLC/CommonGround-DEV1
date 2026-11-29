"""Calendar feed keys (lets a parent reset their private calendar link).

Revision ID: calendar_feed_keys_2911
Revises: merge_heads_2911
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "calendar_feed_keys_2911"
down_revision = "merge_heads_2911"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if mg.has_table("calendar_feed_keys"):
        return
    op.create_table(
        "calendar_feed_keys",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("family_file_id", sa.String(36),
                  sa.ForeignKey("family_files.id", ondelete="CASCADE"), nullable=False),
        sa.Column("generation", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("rotated_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("user_id", "family_file_id", name="uq_calendar_feed_keys_user_family"),
    )
    op.create_index("ix_calendar_feed_keys_user_id", "calendar_feed_keys", ["user_id"])
    op.create_index("ix_calendar_feed_keys_family_file_id", "calendar_feed_keys", ["family_file_id"])


def downgrade() -> None:
    mg.safe_drop_table("calendar_feed_keys")
