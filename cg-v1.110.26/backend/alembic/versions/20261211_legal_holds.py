"""legal_holds: admin-placed hold register for retention.

Revision ID: legal_holds_1211
Revises: notif_categories_1211
Create Date: 2026-12-11
"""
import sqlalchemy as sa
from alembic import op


revision = "legal_holds_1211"
down_revision = "notif_categories_1211"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if "legal_holds" in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        "legal_holds",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("family_file_id", sa.String(36), sa.ForeignKey("family_files.id"), nullable=False),
        sa.Column("record_type", sa.String(50), nullable=True),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("placed_by", sa.String(36), nullable=False),
        sa.Column("placed_at", sa.DateTime(), nullable=False),
        sa.Column("review_date", sa.Date(), nullable=True),
        sa.Column("released_at", sa.DateTime(), nullable=True),
        sa.Column("released_by", sa.String(36), nullable=True),
        sa.Column("release_reason", sa.Text(), nullable=True),
    )
    op.create_index("ix_legal_holds_family_file_id", "legal_holds", ["family_file_id"])
    op.create_index("ix_legal_holds_released_at", "legal_holds", ["released_at"])


def downgrade() -> None:
    op.drop_table("legal_holds")
