"""Field-level encryption for sensitive columns (children's health and care data).

``EncryptedText`` is a SQLAlchemy ``TypeDecorator`` that stores a Fernet token
(AES-128-CBC + HMAC-SHA256, from the ``cryptography`` package) in a TEXT column
and hands plaintext ``str`` back to Python. Database dumps, replicas and
anyone with SQL access see only ciphertext.

Key
---
* ``FIELD_ENCRYPTION_KEY`` (setting or environment variable): a Fernet key
  (``Fernet.generate_key()``), or several separated by commas. The FIRST key
  encrypts; every key is tried to decrypt (``MultiFernet``).
* If it is not set, a key is HKDF-derived from ``SECRET_KEY`` with the fixed
  info string below. This keeps dev/test working with no extra setup, but it
  ties the data to SECRET_KEY: set a dedicated key in production.

Rotation
--------
1. Generate a new key and set ``FIELD_ENCRYPTION_KEY="<new>,<old>"`` (when no
   key was set before, ``<old>`` is the value ``derived_key_for_rotation()``
   returns). Deploy: new writes use the new key, old rows still decrypt.
2. Run ``reencrypt_value`` over every encrypted column (a one-off script that
   loads and re-saves each row works, because writes use the first key).
3. Drop the old key from the list.

Rotating SECRET_KEY without step 1 makes the derived-key data unreadable.
"""

from __future__ import annotations

import base64
import os
from functools import lru_cache
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy.types import Text, TypeDecorator

# Fixed HKDF parameters. Changing either makes existing data unreadable.
_HKDF_INFO = b"commonground/field-encryption/v1"
_HKDF_SALT = b"commonground-field-crypto"

# Every Fernet token starts with version byte 0x80, which base64url-encodes to
# "gAAAAA". Used to tell ciphertext from legacy plaintext during migration.
TOKEN_PREFIX = "gAAAAA"


class FieldDecryptionError(Exception):
    """A stored value could not be decrypted with any configured key."""


def _configured_keys() -> list[str]:
    raw: Optional[str] = None
    try:
        from app.core.config import settings

        raw = getattr(settings, "FIELD_ENCRYPTION_KEY", None)
    except Exception:  # settings unavailable (e.g. bare migration context)
        raw = None
    raw = raw or os.environ.get("FIELD_ENCRYPTION_KEY")
    if not raw:
        return []
    return [k.strip() for k in raw.split(",") if k.strip()]


def _secret_key() -> str:
    try:
        from app.core.config import settings

        secret = settings.SECRET_KEY
    except Exception:
        secret = os.environ.get("SECRET_KEY", "")
    if not secret:
        raise RuntimeError("Field encryption needs FIELD_ENCRYPTION_KEY or SECRET_KEY")
    return secret


def derive_key(secret: str) -> bytes:
    """HKDF-SHA256 a Fernet key from an application secret."""
    raw = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=_HKDF_SALT,
        info=_HKDF_INFO,
    ).derive(secret.encode("utf-8"))
    return base64.urlsafe_b64encode(raw)


def derived_key_for_rotation() -> str:
    """The SECRET_KEY-derived key, to list as the old key when moving to a
    dedicated FIELD_ENCRYPTION_KEY."""
    return derive_key(_secret_key()).decode("ascii")


@lru_cache(maxsize=8)
def _build(keys: tuple[str, ...]) -> MultiFernet:
    return MultiFernet([Fernet(k.encode("ascii") if isinstance(k, str) else k) for k in keys])


def get_cipher() -> MultiFernet:
    keys = _configured_keys()
    if not keys:
        keys = [derive_key(_secret_key()).decode("ascii")]
    return _build(tuple(keys))


def reset_cipher_cache() -> None:
    """For tests that change the key."""
    _build.cache_clear()


def looks_encrypted(value: Optional[str]) -> bool:
    return bool(value) and value.startswith(TOKEN_PREFIX)


def encrypt_value(value: Optional[str], cipher: Optional[MultiFernet] = None) -> Optional[str]:
    if value is None:
        return None
    cipher = cipher or get_cipher()
    return cipher.encrypt(str(value).encode("utf-8")).decode("ascii")


def decrypt_value(token: Optional[str], cipher: Optional[MultiFernet] = None) -> Optional[str]:
    if token is None:
        return None
    cipher = cipher or get_cipher()
    try:
        return cipher.decrypt(token.encode("ascii")).decode("utf-8")
    except (InvalidToken, UnicodeEncodeError, ValueError) as e:
        # Fail closed: never return ciphertext or guess. The caller sees an
        # error rather than a child's record silently missing its allergies.
        raise FieldDecryptionError("Encrypted field could not be decrypted") from e


def reencrypt_value(token: Optional[str]) -> Optional[str]:
    """Re-encrypt under the current first key (key rotation step 2)."""
    if token is None:
        return None
    return get_cipher().rotate(token.encode("ascii")).decode("ascii")


class EncryptedText(TypeDecorator):
    """TEXT column holding a Fernet token; Python sees plaintext ``str``.

    Encrypted columns cannot be searched or filtered in SQL (each write uses a
    fresh IV), so only use this for fields that are read, never queried.
    """

    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        return encrypt_value(value)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return decrypt_value(value)
