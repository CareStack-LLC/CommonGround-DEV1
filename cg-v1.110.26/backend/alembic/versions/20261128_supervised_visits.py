"""AI-supervised visits: profiles, sessions, hash-chained events.

Revision ID: supervised_visits_2811
Revises: funding_idem_2811
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "supervised_visits_2811"
down_revision = "funding_idem_2811"
branch_labels = None
depends_on = None


def upgrade() -> None:
    import app.models  # noqa: F401
    from app.models.base import Base

    bind = op.get_bind()
    for name in ("supervision_profiles", "supervised_sessions", "supervision_events"):
        Base.metadata.tables[name].create(bind=bind, checkfirst=True)


def downgrade() -> None:
    for name in ("supervision_events", "supervised_sessions", "supervision_profiles"):
        mg.safe_drop_table(name)
