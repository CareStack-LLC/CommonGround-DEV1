"""COPPA hardening: age attestation, chore-photo retention, encrypted child fields.

- users.age_attested_at, circle_users.age_attested_at: when the adult confirmed
  they are 18+ (date of birth is checked at sign-up, never stored).
- chores.completion_photo_expires_at: proof photos kept 30 days. Existing
  photos get completed_at (or updated_at) + 30 days.
- children: sensitive health/care columns become TEXT holding Fernet
  ciphertext (app/core/field_crypto.py). Existing plaintext is encrypted in
  place with the key the app is configured with (FIELD_ENCRYPTION_KEY, else
  derived from SECRET_KEY) — run this migration with the same env as the app.

Revision ID: coppa_hardening_c4
Revises: parental_consent_c2
"""
import sqlalchemy as sa
from alembic import op

import migration_guards as mg


revision = "coppa_hardening_c4"
down_revision = "parental_consent_c2"
branch_labels = None
depends_on = None


# Keep in step with the EncryptedText columns in app/models/child.py.
ENCRYPTED_CHILD_COLUMNS = (
    "special_needs_notes",
    "allergies",
    "medications",
    "medical_conditions",
    "blood_type",
    "pediatrician_name",
    "pediatrician_phone",
    "therapist_name",
    "therapist_phone",
    "insurance_policy_number",
    "fears_anxieties",
)

PHOTO_INDEX = "ix_chores_completion_photo_expires_at"


def _encrypt_children(encrypt: bool) -> None:
    from app.core import field_crypto

    if not mg.has_table("children"):
        return
    cols = [c for c in ENCRYPTED_CHILD_COLUMNS if mg.has_column("children", c)]
    if not cols:
        return
    bind = op.get_bind()
    cipher = field_crypto.get_cipher()
    select_sql = sa.text(f"SELECT id, {', '.join(cols)} FROM children")
    for row in bind.execute(select_sql).mappings().all():
        updates = {}
        for col in cols:
            value = row[col]
            if value is None:
                continue
            if encrypt and not field_crypto.looks_encrypted(value):
                updates[col] = field_crypto.encrypt_value(value, cipher)
            elif not encrypt and field_crypto.looks_encrypted(value):
                updates[col] = field_crypto.decrypt_value(value, cipher)
        if updates:
            assignments = ", ".join(f"{c} = :{c}" for c in updates)
            bind.execute(
                sa.text(f"UPDATE children SET {assignments} WHERE id = :id"),
                {**updates, "id": row["id"]},
            )


def upgrade() -> None:
    mg.safe_add_column("users", sa.Column("age_attested_at", sa.DateTime(), nullable=True))
    mg.safe_add_column("circle_users", sa.Column("age_attested_at", sa.DateTime(), nullable=True))

    mg.safe_add_column(
        "chores", sa.Column("completion_photo_expires_at", sa.DateTime(), nullable=True)
    )
    mg.safe_create_index(PHOTO_INDEX, "chores", ["completion_photo_expires_at"])
    if mg.has_column("chores", "completion_photo_expires_at"):
        op.execute(
            "UPDATE chores SET completion_photo_expires_at = "
            "COALESCE(completed_at, updated_at, NOW()) + INTERVAL '30 days' "
            "WHERE completion_photo_key IS NOT NULL AND completion_photo_expires_at IS NULL"
        )

    # Ciphertext is longer than the old VARCHAR limits (a phone number becomes
    # ~120 chars), so widen to TEXT before encrypting.
    for col in ENCRYPTED_CHILD_COLUMNS:
        mg.safe_alter_column("children", col, type_=sa.Text(), existing_nullable=True)
    _encrypt_children(encrypt=True)


def downgrade() -> None:
    # Decrypt back to plaintext; the columns stay TEXT (widening is harmless).
    _encrypt_children(encrypt=False)
    mg.safe_drop_index(PHOTO_INDEX, table_name="chores")
    mg.safe_drop_column("chores", "completion_photo_expires_at")
    mg.safe_drop_column("circle_users", "age_attested_at")
    mg.safe_drop_column("users", "age_attested_at")
