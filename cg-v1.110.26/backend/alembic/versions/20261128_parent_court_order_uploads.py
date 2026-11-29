"""Parent court-order uploads: key agreement_uploads to a family file.

Revision ID: parent_order_uploads_2811
Revises: custody_intervals_2811
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "parent_order_uploads_2811"
down_revision = "custody_intervals_2811"
branch_labels = None
depends_on = None


def upgrade() -> None:
    mg.safe_add_column(
        "agreement_uploads",
        sa.Column("family_file_id", sa.String(36), sa.ForeignKey("family_files.id"), nullable=True),
    )
    if not mg.has_index("agreement_uploads", "ix_agreement_uploads_family_file_id"):
        op.create_index("ix_agreement_uploads_family_file_id", "agreement_uploads", ["family_file_id"])
    op.alter_column("agreement_uploads", "case_id", existing_type=sa.String(36), nullable=True)


def downgrade() -> None:
    mg.safe_drop_index("ix_agreement_uploads_family_file_id", "agreement_uploads")
    mg.safe_drop_column("agreement_uploads", "family_file_id")
    # case_id stays nullable: parent rows without a case may exist.
