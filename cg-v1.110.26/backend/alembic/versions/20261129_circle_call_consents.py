"""Circle call recording consent (one row per contact per notice version).

Revision ID: circle_call_consents_2911
Revises: calendar_feed_keys_2911
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "circle_call_consents_2911"
down_revision = "calendar_feed_keys_2911"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if mg.has_table("circle_call_consents"):
        return
    op.create_table(
        "circle_call_consents",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("circle_contact_id", sa.String(36),
                  sa.ForeignKey("circle_contacts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("circle_user_id", sa.String(36), nullable=True),
        sa.Column("text_version", sa.String(40), nullable=False),
        sa.Column("consented_at", sa.DateTime(), nullable=False),
        sa.Column("ip_address", sa.String(64), nullable=True),
        sa.Column("user_agent", sa.String(500), nullable=True),
        sa.UniqueConstraint("circle_contact_id", "text_version",
                            name="uq_circle_call_consents_contact_version"),
    )
    op.create_index("ix_circle_call_consents_circle_contact_id",
                    "circle_call_consents", ["circle_contact_id"])


def downgrade() -> None:
    mg.safe_drop_table("circle_call_consents")
