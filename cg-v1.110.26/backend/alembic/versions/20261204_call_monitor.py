"""Live call monitoring: monitor sessions and their hash-chained event log.

Revision ID: call_monitor_0412
Revises: circle_call_consents_2911
"""
from alembic import op

import migration_guards as mg


revision = "call_monitor_0412"
down_revision = "circle_call_consents_2911"
branch_labels = None
depends_on = None


def upgrade() -> None:
    import app.models  # noqa: F401
    import app.models.call_monitor  # noqa: F401 — registers the two tables
    from app.models.base import Base

    bind = op.get_bind()
    for name in ("call_monitor_sessions", "call_monitor_events"):
        Base.metadata.tables[name].create(bind=bind, checkfirst=True)


def downgrade() -> None:
    for name in ("call_monitor_events", "call_monitor_sessions"):
        mg.safe_drop_table(name)
