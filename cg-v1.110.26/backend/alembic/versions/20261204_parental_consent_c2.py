"""Verifiable parental consent (COPPA) records for KidSpace.

Creates ``parental_consents``. The legacy ``children.coppa_consent_*`` columns
are kept for compatibility (the new service keeps the flag in step) but no
longer gate anything. Any legacy flag set by the old checkbox endpoint is
cleared: a checkbox was never verifiable consent, so those parents are asked
again through the new flow.

Revision ID: parental_consent_c2
Revises: call_monitor_0412
"""
from alembic import op

import migration_guards as mg


revision = "parental_consent_c2"
down_revision = "call_monitor_0412"
branch_labels = None
depends_on = None


def upgrade() -> None:
    import app.models  # noqa: F401
    import app.models.parental_consent  # noqa: F401 — registers the table
    from app.models.base import Base

    bind = op.get_bind()
    Base.metadata.tables["parental_consents"].create(bind=bind, checkfirst=True)

    if mg.has_column("children", "coppa_consent_given"):
        op.execute(
            "UPDATE children SET coppa_consent_given = FALSE, "
            "coppa_consent_at = NULL, coppa_consent_by = NULL "
            "WHERE coppa_consent_given IS TRUE"
        )


def downgrade() -> None:
    mg.safe_drop_table("parental_consents")
