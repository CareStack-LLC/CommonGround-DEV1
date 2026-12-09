"""aria_events: make ARIA's event log writable.

The table was only ever created by migrations/create_aria_events.sql, never by
Alembic. That script made `user_id` a foreign key to Supabase's `auth.users`
(our users.id is not a Supabase auth id) and `message_id` NOT NULL (a blocked
message has no message row), so every ARIA log insert could fail. This
creates the table if it's missing and, if it exists, drops any foreign key on
it and lets message_id be empty. Idempotent; no data is removed.

Revision ID: aria_events_heal_1210
Revises: users_sessions_revoked_0912
Create Date: 2026-12-10
"""
from alembic import op


revision = "aria_events_heal_1210"
down_revision = "users_sessions_revoked_0912"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS aria_events (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            message_id UUID,
            user_id UUID NOT NULL,
            family_file_id UUID,
            content_type TEXT NOT NULL,
            classification_source TEXT,
            model_version TEXT,
            toxicity_score FLOAT,
            severity_level TEXT,
            labels JSONB,
            action_taken TEXT,
            intervention_text TEXT,
            explanation TEXT,
            context_data JSONB,
            original_content TEXT,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        )
        """
    )
    op.execute(
        """
        DO $$
        DECLARE c record;
        BEGIN
            FOR c IN
                SELECT conname FROM pg_constraint
                WHERE conrelid = 'aria_events'::regclass AND contype = 'f'
            LOOP
                EXECUTE format('ALTER TABLE aria_events DROP CONSTRAINT %I', c.conname);
            END LOOP;
        END $$;
        """
    )
    op.execute("ALTER TABLE aria_events ALTER COLUMN message_id DROP NOT NULL")
    op.execute("CREATE INDEX IF NOT EXISTS idx_aria_events_user_id ON aria_events(user_id)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_aria_events_family_file_id ON aria_events(family_file_id)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_aria_events_created_at ON aria_events(created_at)")


def downgrade() -> None:
    # Leaves the table: it holds the safety log, and the old constraints were wrong.
    pass
