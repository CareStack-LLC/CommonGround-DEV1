"""Heal fresh-bootstrap drift: create objects the models have but no migration did.

Production already has these (added out of band); a fresh database built from
migrations did not, so seeds and new environments failed. Every operation is
idempotent (IF NOT EXISTS / checkfirst), so this is a no-op on production.

Revision ID: heal_model_drift_2811
Revises: family_flags_2811
"""
from alembic import op

import migration_guards as mg


revision = "heal_model_drift_2811"
down_revision = "family_flags_2811"
branch_labels = None
depends_on = None

_COLUMNS = [
    ("kidspace_movies", "playback_provider", "VARCHAR(20) NOT NULL DEFAULT 'direct'"),
    ("kidspace_movies", "mux_asset_id", "VARCHAR(100)"),
    ("kidspace_movies", "mux_playback_id", "VARCHAR(100)"),
    ("case_invitations", "scheduled_send_at", "TIMESTAMP WITHOUT TIME ZONE"),
    ("case_invitations", "send_delayed", "BOOLEAN NOT NULL DEFAULT false"),
    ("custody_exchanges", "is_swap", "BOOLEAN NOT NULL DEFAULT false"),
    ("custody_exchanges", "swap_reason", "TEXT"),
]

_TABLES = ["chatbot_config", "chatbot_visitors", "chatbot_sessions", "chatbot_messages"]


def upgrade() -> None:
    for table, column, ddl in _COLUMNS:
        if mg.has_table(table):
            op.execute(f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS "{column}" {ddl}')

    import app.models  # noqa: F401 — register tables
    from app.models.base import Base

    bind = op.get_bind()
    for name in _TABLES:
        Base.metadata.tables[name].create(bind=bind, checkfirst=True)


def downgrade() -> None:
    # Intentionally a no-op: these objects pre-date this migration in production.
    pass
