"""payment_ledger: self-reported payments wait for the other parent.

Adds confirmation_status (NULL = legacy row, still counted; "verified" =
Stripe-checked; "pending_confirmation" / "disputed" / "withdrawn" never count;
"confirmed" counts), who reported / confirmed / disputed it and when, the
dispute note, and the payment method the parent named. Additive only.

Revision ID: ledger_confirm_1211
Revises: kidspace_activity_1211
Create Date: 2026-12-11
"""
import sqlalchemy as sa
from alembic import op


revision = "ledger_confirm_1211"
down_revision = "kidspace_activity_1211"
branch_labels = None
depends_on = None

_COLUMNS = [
    ("confirmation_status", sa.String(25)),
    ("reported_by", sa.String(36)),
    ("confirmed_by", sa.String(36)),
    ("confirmed_at", sa.DateTime()),
    ("disputed_by", sa.String(36)),
    ("disputed_at", sa.DateTime()),
    ("dispute_note", sa.Text()),
    ("withdrawn_at", sa.DateTime()),
    ("payment_method", sa.String(50)),
]


def upgrade() -> None:
    existing = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("payment_ledger")}
    for name, type_ in _COLUMNS:
        if name not in existing:
            op.add_column("payment_ledger", sa.Column(name, type_, nullable=True))
    op.create_index(
        "ix_payment_ledger_confirmation_status", "payment_ledger", ["confirmation_status"],
        if_not_exists=True,
    )


def downgrade() -> None:
    op.drop_index("ix_payment_ledger_confirmation_status", table_name="payment_ledger", if_exists=True)
    for name, _ in reversed(_COLUMNS):
        op.drop_column("payment_ledger", name)
