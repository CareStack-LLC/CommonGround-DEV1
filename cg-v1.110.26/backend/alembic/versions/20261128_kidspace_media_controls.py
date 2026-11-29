"""KidSpace media controls: daily minutes, hidden titles, usage tracking.

Revision ID: kidspace_controls_2811
Revises: supervised_visits_2811
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "kidspace_controls_2811"
down_revision = "supervised_visits_2811"
branch_labels = None
depends_on = None


def upgrade() -> None:
    mg.safe_add_column("kidcoms_settings", sa.Column("media_daily_minutes", sa.Integer(), nullable=True))
    mg.safe_add_column(
        "kidcoms_settings",
        sa.Column("blocked_media_ids", sa.JSON(), nullable=False, server_default="[]"),
    )
    if not mg.has_table("kidspace_usage"):
        op.create_table(
            "kidspace_usage",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("child_id", sa.String(36), nullable=False, index=True),
            sa.Column("usage_date", sa.Date(), nullable=False),
            sa.Column("minutes", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("last_heartbeat_at", sa.DateTime(), nullable=True),
            sa.UniqueConstraint("child_id", "usage_date", name="uq_kidspace_usage_child_day"),
        )


def downgrade() -> None:
    mg.safe_drop_table("kidspace_usage")
    mg.safe_drop_column("kidcoms_settings", "blocked_media_ids")
    mg.safe_drop_column("kidcoms_settings", "media_daily_minutes")
