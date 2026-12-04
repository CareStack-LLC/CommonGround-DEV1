"""Align production indexes and foreign keys with the models.

A read-only comparison of production with the models (2026-12-04) found:

* 7 indexes the models declare that production lacks:
  four composite `circle_messages` indexes (conversation, family timeline,
  flagged, unread), two on `recording_access_requests`
  (`requested_by_user_id`, `session_id`) and `agreements.is_default`.
* 4 foreign keys the models declare that production lacks:
  `circle_messages.child_id` / `.family_file_id` (CASCADE),
  `children.coppa_consent_by` and `kidspace_authors.showcase_book_id`.
* 13 indexes that exist under a different name with the same columns; they
  are renamed to the model names so later schema comparisons are clean.

Everything is guarded, so it is a no-op wherever an object already exists
(fresh databases built from the chain, local copies):

* an index is created only if no index has that name AND no index on the
  same table has exactly the same column list;
* a rename happens only if the old name exists and the new one does not;
* a foreign key is added only if no foreign key already covers that column.
  It is added NOT VALID and then validated; if old rows would violate it,
  validation is skipped with a warning (the constraint still guards new
  rows) instead of failing the deploy.

Production had 0 orphan rows for all four keys and the affected tables are
empty or tiny, so the locks are brief.

Downgrade is a no-op: the same names can predate this revision on
databases built from the chain.

Revision ID: schema_ix_fk_0412
Revises: heal_call_flags_0412
"""
from alembic import op


revision = "schema_ix_fk_0412"
down_revision = "heal_call_flags_0412"
branch_labels = None
depends_on = None


NEW_INDEXES = [
    ("ix_circle_messages_conversation", "circle_messages", ["child_id", "sender_id", "recipient_id", "sent_at"]),
    ("ix_circle_messages_family_time", "circle_messages", ["family_file_id", "child_id", "sent_at"]),
    ("ix_circle_messages_flagged", "circle_messages", ["family_file_id", "aria_flagged"]),
    ("ix_circle_messages_unread", "circle_messages", ["recipient_id", "is_read", "is_hidden"]),
    ("ix_recording_access_requests_requested_by_user_id", "recording_access_requests", ["requested_by_user_id"]),
    ("ix_recording_access_requests_session_id", "recording_access_requests", ["session_id"]),
    ("ix_agreements_is_default", "agreements", ["is_default"]),
]

# (existing name in production, model name) -- same table, same columns.
RENAMES = [
    ("ix_cs_payment_logs_family_file_id", "ix_child_support_payment_logs_family_file_id"),
    ("ix_cs_payment_logs_obligation_id", "ix_child_support_payment_logs_obligation_id"),
    ("ix_cs_payment_logs_logged_by", "ix_child_support_payment_logs_logged_by"),
    ("ix_cs_payment_logs_payment_date", "ix_child_support_payment_logs_payment_date"),
    ("ix_cs_payment_logs_confirmation_number", "ix_child_support_payment_logs_confirmation_number"),
    ("ix_cs_payment_logs_status", "ix_child_support_payment_logs_status"),
    ("idx_circle_messages_child_id", "ix_circle_messages_child_id"),
    ("idx_circle_messages_sender_id", "ix_circle_messages_sender_id"),
    ("idx_circle_messages_recipient_id", "ix_circle_messages_recipient_id"),
    ("idx_circle_messages_family_file_id", "ix_circle_messages_family_file_id"),
    ("ix_recording_access_requests_family", "ix_recording_access_requests_family_file_id"),
    ("ix_recording_access_requests_professional", "ix_recording_access_requests_professional_id"),
    ("ix_blog_marketing_blog_post_id", "ix_blog_marketing_content_blog_post_id"),
]

# (constraint name, table, column, referenced table, on delete)
NEW_FKS = [
    ("circle_messages_child_id_fkey", "circle_messages", "child_id", "children", "CASCADE"),
    ("circle_messages_family_file_id_fkey", "circle_messages", "family_file_id", "family_files", "CASCADE"),
    ("children_coppa_consent_by_fkey", "children", "coppa_consent_by", "users", None),
    ("kidspace_authors_showcase_book_id_fkey", "kidspace_authors", "showcase_book_id", "kidspace_books", None),
]


def upgrade() -> None:
    for old, new in RENAMES:
        op.execute(
            f"""
            DO $$
            BEGIN
                IF to_regclass('public.{old}') IS NOT NULL
                   AND to_regclass('public.{new}') IS NULL THEN
                    ALTER INDEX public.{old} RENAME TO {new};
                END IF;
            END $$;
            """
        )

    for name, table, cols in NEW_INDEXES:
        col_list = ", ".join(cols)
        # Same column list, compared by attribute names in index order.
        wanted = "{" + ",".join(cols) + "}"
        op.execute(
            f"""
            DO $$
            BEGIN
                IF to_regclass('public.{name}') IS NULL AND NOT EXISTS (
                    SELECT 1
                    FROM pg_index i
                    WHERE i.indrelid = 'public.{table}'::regclass
                      AND i.indpred IS NULL
                      AND ARRAY(
                            SELECT a.attname::text
                            FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
                            JOIN pg_attribute a
                              ON a.attrelid = i.indrelid AND a.attnum = k.attnum
                            ORDER BY k.ord
                          ) = '{wanted}'::text[]
                ) THEN
                    CREATE INDEX {name} ON public.{table} ({col_list});
                END IF;
            END $$;
            """
        )

    for name, table, col, ref, ondelete in NEW_FKS:
        on_delete = f" ON DELETE {ondelete}" if ondelete else ""
        op.execute(
            f"""
            DO $$
            BEGIN
                IF NOT EXISTS (
                    SELECT 1
                    FROM pg_constraint c
                    JOIN pg_attribute a
                      ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
                    WHERE c.contype = 'f'
                      AND c.conrelid = 'public.{table}'::regclass
                      AND array_length(c.conkey, 1) = 1
                      AND a.attname = '{col}'
                ) THEN
                    ALTER TABLE public.{table}
                        ADD CONSTRAINT {name} FOREIGN KEY ({col})
                        REFERENCES public.{ref} (id){on_delete} NOT VALID;
                    BEGIN
                        ALTER TABLE public.{table} VALIDATE CONSTRAINT {name};
                    EXCEPTION WHEN foreign_key_violation THEN
                        RAISE WARNING '{name}: existing rows violate the key; left NOT VALID (new rows are still checked)';
                    END;
                END IF;
            END $$;
            """
        )


def downgrade() -> None:
    # No-op on purpose: on databases built from the chain these indexes and
    # keys may predate this revision under the same names, and dropping them
    # would remove objects this revision did not create.
    pass
