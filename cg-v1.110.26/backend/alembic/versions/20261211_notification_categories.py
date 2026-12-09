"""user_profiles.notification_categories: per-category notification toggles.

JSON {"email": {category: bool}, "push": {category: bool}}; NULL / missing
key = on. Read by app/services/notification_prefs.py. Additive only.

Revision ID: notif_categories_1211
Revises: ledger_confirm_1211
Create Date: 2026-12-11
"""
import sqlalchemy as sa
from alembic import op


revision = "notif_categories_1211"
down_revision = "ledger_confirm_1211"
branch_labels = None
depends_on = None


def upgrade() -> None:
    existing = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("user_profiles")}
    if "notification_categories" not in existing:
        op.add_column("user_profiles", sa.Column("notification_categories", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("user_profiles", "notification_categories")
