"""Rename SendGrid-specific columns now that Resend is the only email provider.

lead_lists.sendgrid_list_id          -> provider_list_id       (Resend segment id)
email_campaigns.sendgrid_singlesend_id -> provider_broadcast_id (Resend broadcast id)
case_invitations.sendgrid_message_id -> provider_message_id     (Resend email id)
email_outbox.sendgrid_message_id     -> provider_message_id     (Resend email id)

Idempotent: each rename runs only if the old column exists and the new one
does not. Existing values are SendGrid ids and stay as history.

Revision ID: resend_column_names_0414
Revises: leads_attribution_cols_0413
Create Date: 2026-12-05
"""

from alembic import op


revision = "resend_column_names_0414"
down_revision = "leads_attribution_cols_0413"
branch_labels = None
depends_on = None

RENAMES = [
    ("lead_lists", "sendgrid_list_id", "provider_list_id"),
    ("email_campaigns", "sendgrid_singlesend_id", "provider_broadcast_id"),
    ("case_invitations", "sendgrid_message_id", "provider_message_id"),
    ("email_outbox", "sendgrid_message_id", "provider_message_id"),
]


def _rename(table: str, old: str, new: str) -> None:
    op.execute(f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_name = '{table}' AND column_name = '{old}')
               AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_name = '{table}' AND column_name = '{new}') THEN
                ALTER TABLE {table} RENAME COLUMN {old} TO {new};
            END IF;
        END $$;
    """)


def upgrade() -> None:
    for table, old, new in RENAMES:
        _rename(table, old, new)


def downgrade() -> None:
    for table, old, new in RENAMES:
        _rename(table, new, old)
