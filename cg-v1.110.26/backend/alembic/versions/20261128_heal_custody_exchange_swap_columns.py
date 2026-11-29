"""Heal custody_exchanges: add is_swap / swap_reason missing from the chain.

The CustodyExchange model gained `is_swap` and `swap_reason` (swap-request
work, commit e808ba1a) without a migration, so a database bootstrapped from
`alembic upgrade head` rejects every exchange INSERT ("column is_swap does
not exist"). Existing environments may already have the columns from manual
DDL, so this is idempotent (ADD COLUMN IF NOT EXISTS).

Downgrade is intentionally a no-op: on databases where the columns predate
this revision, dropping them would destroy real swap data.

Revision ID: exch_swap_cols_2811
Revises: retire_pro_starter_2807
"""
from alembic import op


# revision identifiers, used by Alembic.
revision = "exch_swap_cols_2811"
down_revision = "retire_pro_starter_2807"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE custody_exchanges
            ADD COLUMN IF NOT EXISTS is_swap BOOLEAN NOT NULL DEFAULT false,
            ADD COLUMN IF NOT EXISTS swap_reason TEXT
        """
    )


def downgrade() -> None:
    # See module docstring: never drop columns that may hold pre-existing data.
    pass
