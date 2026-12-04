"""Heal call_flags / circle_call_flags: add the acknowledgement columns.

`ar1av1de0m0n` (2026-03-16) created the video-monitoring tables and added
`violation_source`, `acknowledged` and `acknowledged_at` to both flag tables.
Production has the tables but not the columns, so every ORM read or write of
CallFlag / CircleCallFlag fails ("column ... does not exist"), which breaks
call monitoring the moment a call is flagged (Circle calls then end, as they
fail closed).

Idempotent (ADD COLUMN IF NOT EXISTS), so it is a no-op wherever the
columns already exist (fresh databases, local copies).

Downgrade is intentionally a no-op: on databases where the columns predate
this revision, dropping them would destroy acknowledgement history.

Revision ID: heal_call_flags_0412
Revises: kidspace_connection_k1
"""
from alembic import op


revision = "heal_call_flags_0412"
down_revision = "kidspace_connection_k1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("call_flags", "circle_call_flags"):
        op.execute(
            f"""
            ALTER TABLE {table}
                ADD COLUMN IF NOT EXISTS violation_source VARCHAR(20) DEFAULT 'audio',
                ADD COLUMN IF NOT EXISTS acknowledged BOOLEAN DEFAULT false,
                ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMP WITHOUT TIME ZONE
            """
        )


def downgrade() -> None:
    # See module docstring: never drop columns that may hold real data.
    pass
