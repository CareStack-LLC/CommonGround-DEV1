"""Per-family feature flags table.

Revision ID: family_flags_2811
Revises: child_pin_lockout_2811
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "family_flags_2811"
down_revision = "child_pin_lockout_2811"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if mg.has_table("family_feature_flags"):
        return
    op.create_table(
        "family_feature_flags",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "family_file_id",
            sa.String(36),
            sa.ForeignKey("family_files.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("flag", sa.String(64), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("updated_by", sa.String(36), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("family_file_id", "flag", name="uq_family_feature_flag"),
    )
    op.create_index(
        "ix_family_feature_flags_family_file_id", "family_feature_flags", ["family_file_id"]
    )


def downgrade() -> None:
    mg.safe_drop_index("ix_family_feature_flags_family_file_id", "family_feature_flags")
    mg.safe_drop_table("family_feature_flags")
