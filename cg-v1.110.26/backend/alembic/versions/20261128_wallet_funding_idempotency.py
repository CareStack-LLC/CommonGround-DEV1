"""Idempotency key on wallet fundings (no double charges on retry).

Revision ID: funding_idem_2811
Revises: change_requests_2811
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "funding_idem_2811"
down_revision = "change_requests_2811"
branch_labels = None
depends_on = None


def upgrade() -> None:
    mg.safe_add_column("wallet_fundings", sa.Column("idempotency_key", sa.String(80), nullable=True))
    if not mg.has_index("wallet_fundings", "uq_wallet_fundings_payer_idem"):
        op.create_index(
            "uq_wallet_fundings_payer_idem", "wallet_fundings", ["payer_id", "idempotency_key"],
            unique=True, postgresql_where=sa.text("idempotency_key IS NOT NULL"),
        )


def downgrade() -> None:
    mg.safe_drop_index("uq_wallet_fundings_payer_idem", "wallet_fundings")
    mg.safe_drop_column("wallet_fundings", "idempotency_key")
