"""KidSpace connection: call windows, Goodnight calls, oversight posts, picture paths.

* kidspace_call_window_rules: when the away parent and the child may call
  (both parents approve).
* kidspace_call_settings: per-family Goodnight length.
* kidspace_goodnight_calls: the Goodnight preset of a call (deleted with it).
* circle_messages.thread_contact_id: a parent's post into a child <-> contact
  conversation, shown to the child and that contact.
* Circle chat pictures: keep the storage path only. Stored signed URLs in
  circle_message_uploads.url and circle_messages.attachment_url are replaced
  by the storage path (url_hash re-computed); a message whose picture can't be
  traced to a path loses the link (test data only, no live users).

Revision ID: kidspace_connection_k1
Revises: family_aria_settings_a1
"""
import hashlib
from urllib.parse import unquote, urlparse

import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "kidspace_connection_k1"
down_revision = "family_aria_settings_a1"
branch_labels = None
depends_on = None

_TABLES = ("kidspace_call_window_rules", "kidspace_call_settings", "kidspace_goodnight_calls")


def _path_from_url(url: str):
    parts = urlparse(url).path.split("/storage/v1/object/", 1)
    if len(parts) != 2:
        return None
    segs = parts[1].split("/")
    if len(segs) < 3 or segs[0] not in ("public", "sign", "authenticated"):
        return None
    return unquote("/".join(segs[2:]))


def _sha(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _migrate_picture_links(bind) -> None:
    if not (mg.has_table("circle_message_uploads") and mg.has_table("circle_messages")):
        return
    by_old_hash = {}
    uploads = bind.execute(sa.text(
        "SELECT id, url, url_hash, storage_path FROM circle_message_uploads"
    )).fetchall()
    for up in uploads:
        by_old_hash[up.url_hash] = up.storage_path
        if up.url and up.url.lower().startswith(("http://", "https://")):
            bind.execute(
                sa.text("UPDATE circle_message_uploads SET url = :p, url_hash = :h WHERE id = :id"),
                {"p": up.storage_path, "h": _sha(up.storage_path), "id": up.id},
            )
    msgs = bind.execute(sa.text(
        "SELECT id, attachment_url FROM circle_messages "
        "WHERE attachment_url LIKE 'http://%' OR attachment_url LIKE 'https://%'"
    )).fetchall()
    for m in msgs:
        path = by_old_hash.get(_sha(m.attachment_url)) or _path_from_url(m.attachment_url)
        if path:
            bind.execute(
                sa.text("UPDATE circle_messages SET attachment_url = :p WHERE id = :id"),
                {"p": path, "id": m.id},
            )
        else:
            bind.execute(
                sa.text(
                    "UPDATE circle_messages SET attachment_url = NULL, attachment_type = NULL, "
                    "attachment_name = NULL, attachment_size = NULL WHERE id = :id"
                ),
                {"id": m.id},
            )


def upgrade() -> None:
    import app.models  # noqa: F401
    import app.models.call_window  # noqa: F401 — registers the tables
    from app.models.base import Base

    bind = op.get_bind()
    for name in _TABLES:
        Base.metadata.tables[name].create(bind=bind, checkfirst=True)

    mg.safe_add_column("circle_messages", sa.Column("thread_contact_id", sa.String(36), nullable=True))
    mg.safe_create_index("ix_circle_messages_thread_contact_id", "circle_messages", ["thread_contact_id"])

    _migrate_picture_links(bind)


def downgrade() -> None:
    mg.safe_drop_index("ix_circle_messages_thread_contact_id", "circle_messages")
    mg.safe_drop_column("circle_messages", "thread_contact_id")
    for name in reversed(_TABLES):
        mg.safe_drop_table(name)
    # Picture links are not restored: the signed URLs had expired anyway.
