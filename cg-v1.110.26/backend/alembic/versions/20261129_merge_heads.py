"""Merge the CI heal branch (exch_swap_cols_2811) with the feature stack.

Both branches add custody_exchanges.is_swap / swap_reason idempotently
(ADD COLUMN IF NOT EXISTS), so the order they run in doesn't matter.
Without this merge, `alembic upgrade head` fails with "multiple heads" and
the production container starts on the old schema.

Revision ID: merge_heads_2911
Revises: reminder_tracking_2811, exch_swap_cols_2811
"""

revision = "merge_heads_2911"
down_revision = ("reminder_tracking_2811", "exch_swap_cols_2811")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
