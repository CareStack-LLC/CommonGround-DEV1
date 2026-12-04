"""Per-parent ARIA safety settings for a family file.

family_aria_settings: one row per (family file, parent) with strictness,
topics watched on parent-child calls, the on-device child wellbeing signal,
the weekly digest and notification channels. No child data.

Revision ID: family_aria_settings_a1
Revises: child_data_rights_c3
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "family_aria_settings_a1"
down_revision = "child_data_rights_c3"
branch_labels = None
depends_on = None


def _on(name: str) -> sa.Column:
    return sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.true())


def upgrade() -> None:
    if not mg.has_table("family_aria_settings"):
        op.create_table(
            "family_aria_settings",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("family_file_id", sa.String(36),
                      sa.ForeignKey("family_files.id", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", sa.String(36),
                      sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("strictness", sa.String(20), nullable=False, server_default="standard"),
            _on("watch_court_talk"),
            _on("watch_disparaging"),
            _on("watch_adult_topics"),
            _on("child_wellbeing_signal"),
            _on("weekly_digest"),
            _on("notify_push"),
            _on("notify_email"),
            sa.Column("last_digest_week", sa.String(10), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint("family_file_id", "user_id", name="uq_family_aria_settings_family_user"),
        )
    mg.safe_create_index("ix_family_aria_settings_family_file_id", "family_aria_settings", ["family_file_id"])
    mg.safe_create_index("ix_family_aria_settings_user_id", "family_aria_settings", ["user_id"])


def downgrade() -> None:
    mg.safe_drop_index("ix_family_aria_settings_user_id", "family_aria_settings")
    mg.safe_drop_index("ix_family_aria_settings_family_file_id", "family_aria_settings")
    mg.safe_drop_table("family_aria_settings")
