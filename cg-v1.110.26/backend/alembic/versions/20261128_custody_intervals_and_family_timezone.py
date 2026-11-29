"""Custody intervals table and family timezone.

Revision ID: custody_intervals_2811
Revises: heal_model_drift_2811
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "custody_intervals_2811"
down_revision = "heal_model_drift_2811"
branch_labels = None
depends_on = None


def upgrade() -> None:
    mg.safe_add_column("family_files", sa.Column("timezone", sa.String(50), nullable=True))

    if not mg.has_table("custody_intervals"):
        op.create_table(
            "custody_intervals",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column(
                "family_file_id", sa.String(36),
                sa.ForeignKey("family_files.id", ondelete="CASCADE"), nullable=False,
            ),
            sa.Column("agreement_id", sa.String(36), sa.ForeignKey("agreements.id"), nullable=True),
            sa.Column("child_ids", sa.JSON(), nullable=False, server_default="[]"),
            sa.Column("custodial_parent_id", sa.String(36), nullable=False),
            sa.Column("start_at", sa.DateTime(), nullable=False),
            sa.Column("end_at", sa.DateTime(), nullable=False),
            sa.Column("source", sa.String(80), nullable=False, server_default="base"),
            sa.Column("status", sa.String(20), nullable=False, server_default="active"),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_custody_intervals_family_file_id", "custody_intervals", ["family_file_id"])
        op.create_index("ix_custody_intervals_agreement_id", "custody_intervals", ["agreement_id"])
        op.create_index("ix_custody_intervals_custodial_parent_id", "custody_intervals", ["custodial_parent_id"])
        op.create_index("ix_custody_intervals_status", "custody_intervals", ["status"])
        op.create_index("ix_custody_intervals_family_start", "custody_intervals", ["family_file_id", "start_at"])


def downgrade() -> None:
    mg.safe_drop_table("custody_intervals")
    mg.safe_drop_column("family_files", "timezone")
