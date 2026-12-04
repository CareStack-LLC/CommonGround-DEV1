"""Chat safety events, checked circle uploads, unreviewed_by_ai marker.

Revision ID: chat_safety_events_0412
Revises: circle_call_consents_2911
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "chat_safety_events_0412"
down_revision = "circle_call_consents_2911"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if not mg.has_table("chat_safety_events"):
        op.create_table(
            "chat_safety_events",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("family_file_id", sa.String(36),
                      sa.ForeignKey("family_files.id", ondelete="CASCADE"), nullable=False),
            sa.Column("child_id", sa.String(36),
                      sa.ForeignKey("children.id", ondelete="CASCADE"), nullable=True),
            sa.Column("channel", sa.String(20), nullable=False),
            sa.Column("sender_type", sa.String(20), nullable=False),
            sa.Column("sender_id", sa.String(36), nullable=False),
            sa.Column("sender_name", sa.String(200), nullable=False),
            sa.Column("recipient_type", sa.String(20), nullable=True),
            sa.Column("recipient_id", sa.String(36), nullable=True),
            sa.Column("category", sa.String(50), nullable=True),
            sa.Column("all_categories", sa.JSON(), nullable=True),
            sa.Column("severity", sa.String(20), nullable=False),
            sa.Column("reason", sa.Text(), nullable=True),
            sa.Column("original_content", sa.Text(), nullable=True),
            sa.Column("suggested_rewrite", sa.Text(), nullable=True),
            sa.Column("attachment_name", sa.String(255), nullable=True),
            sa.Column("action_taken", sa.String(30), nullable=False),
            sa.Column("analysis_source", sa.String(20), nullable=True),
            sa.Column("ai_unavailable", sa.Boolean(), nullable=False,
                      server_default=sa.text("false")),
            sa.Column("parents_notified", sa.Boolean(), nullable=False,
                      server_default=sa.text("false")),
            sa.Column("message_id", sa.String(36), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_chat_safety_events_family_file_id",
                        "chat_safety_events", ["family_file_id"])
        op.create_index("ix_chat_safety_events_child_id",
                        "chat_safety_events", ["child_id"])
        op.create_index("ix_chat_safety_events_sender_id",
                        "chat_safety_events", ["sender_id"])
        op.create_index("ix_chat_safety_events_created_at",
                        "chat_safety_events", ["created_at"])
        op.create_index("ix_chat_safety_events_family_time",
                        "chat_safety_events", ["family_file_id", "created_at"])

    if not mg.has_table("circle_message_uploads"):
        op.create_table(
            "circle_message_uploads",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("uploader_type", sa.String(20), nullable=False),
            sa.Column("uploader_id", sa.String(36), nullable=False),
            sa.Column("family_file_id", sa.String(36), nullable=True),
            sa.Column("storage_path", sa.String(500), nullable=False),
            sa.Column("url", sa.Text(), nullable=False),
            sa.Column("url_hash", sa.String(64), nullable=False),
            sa.Column("file_name", sa.String(255), nullable=False),
            sa.Column("content_type", sa.String(100), nullable=False),
            sa.Column("file_size", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_circle_message_uploads_uploader_id",
                        "circle_message_uploads", ["uploader_id"])
        op.create_index("ix_circle_message_uploads_url_hash",
                        "circle_message_uploads", ["url_hash"])

    for table in ("circle_messages", "parent_child_messages"):
        mg.safe_add_column(
            table,
            sa.Column("unreviewed_by_ai", sa.Boolean(), nullable=False,
                      server_default=sa.text("false")),
        )


def downgrade() -> None:
    for table in ("circle_messages", "parent_child_messages"):
        mg.safe_drop_column(table, "unreviewed_by_ai")
    mg.safe_drop_table("circle_message_uploads")
    mg.safe_drop_table("chat_safety_events")
