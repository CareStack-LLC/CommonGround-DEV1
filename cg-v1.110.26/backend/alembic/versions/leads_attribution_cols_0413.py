"""Add the lead attribution columns the Lead model already declares.

leads.utm_source / utm_medium / utm_campaign / converted_user_id /
converted_at are on the model but were never migrated, so any query that
loads a Lead (e.g. GET /admin/marketing/attribution) failed with a 500 on
production. Idempotent.

Revision ID: leads_attribution_cols_0413
Revises: schema_ix_fk_0412
Create Date: 2026-12-05
"""

from alembic import op


revision = "leads_attribution_cols_0413"
down_revision = "schema_ix_fk_0412"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE leads "
        "ADD COLUMN IF NOT EXISTS utm_source VARCHAR(100), "
        "ADD COLUMN IF NOT EXISTS utm_medium VARCHAR(100), "
        "ADD COLUMN IF NOT EXISTS utm_campaign VARCHAR(200), "
        "ADD COLUMN IF NOT EXISTS converted_user_id VARCHAR(36), "
        "ADD COLUMN IF NOT EXISTS converted_at TIMESTAMP"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_leads_converted_user_id "
        "ON leads (converted_user_id)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_leads_converted_user_id")
    op.execute(
        "ALTER TABLE leads "
        "DROP COLUMN IF EXISTS converted_at, "
        "DROP COLUMN IF EXISTS converted_user_id, "
        "DROP COLUMN IF EXISTS utm_campaign, "
        "DROP COLUMN IF EXISTS utm_medium, "
        "DROP COLUMN IF EXISTS utm_source"
    )
