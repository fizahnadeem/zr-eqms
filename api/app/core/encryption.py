"""Secrets encrypted at rest (security review O-7; single sign-on, AUTH-3).

Client secrets of identity providers and the Super Admins' authenticator keys are stored as
``enc1:<key id>:<nonce>:<ciphertext>``: AES-256-GCM with a 32-byte key from SECRET_ENCRYPTION_KEY (the root-owned
.env, mode 600; never in the database, the logs or the backups). The associated data names the purpose and the row,
so a ciphertext copied to another row or column does not decrypt. The key id (first 8 hex digits of the key's
SHA-256) says which key encrypted a value, so SECRET_ENCRYPTION_KEY_PREVIOUS can still read values during a
rotation (``python -m app.cli rotate-encryption-key``). Nothing here logs a value or a key.
"""

import base64
import binascii
import hashlib
import os
from dataclasses import dataclass

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import Settings

PREFIX = "enc1"
KEY_BYTES = 32
NONCE_BYTES = 12


class EncryptionKeyMissing(RuntimeError):
    """SECRET_ENCRYPTION_KEY is not set, or is not 32 bytes of base64."""


class SecretUnreadable(RuntimeError):
    """Not an encrypted value, made with a key we do not have, or tampered with. Never carries the value."""


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def parse_key(value: str) -> bytes:
    """A key as written in .env: 32 random bytes in base64 (``openssl rand -base64 32``)."""
    try:
        key = base64.b64decode(value.strip(), validate=True)
    except (binascii.Error, ValueError):
        raise EncryptionKeyMissing("SECRET_ENCRYPTION_KEY is not base64") from None
    if len(key) != KEY_BYTES:
        raise EncryptionKeyMissing("SECRET_ENCRYPTION_KEY must be 32 bytes")
    return key


def key_id(key: bytes) -> str:
    return hashlib.sha256(key).hexdigest()[:8]


def is_encrypted(value: str | None) -> bool:
    return bool(value) and (value or "").startswith(PREFIX + ":")


def _aad(purpose: str, row_id: str) -> bytes:
    return f"eqms:{purpose}:{row_id}".encode()


@dataclass(frozen=True)
class Keyring:
    current: bytes
    previous: bytes | None = None

    @property
    def current_id(self) -> str:
        return key_id(self.current)

    def encrypt(self, plaintext: str, purpose: str, row_id: str) -> str:
        nonce = os.urandom(NONCE_BYTES)
        sealed = AESGCM(self.current).encrypt(nonce, plaintext.encode("utf-8"), _aad(purpose, row_id))
        return f"{PREFIX}:{self.current_id}:{_b64(nonce)}:{_b64(sealed)}"

    def decrypt(self, value: str, purpose: str, row_id: str) -> str:
        parts = value.split(":") if value else []
        if len(parts) != 4 or parts[0] != PREFIX:
            raise SecretUnreadable("not an encrypted value")
        keys = {key_id(key): key for key in (self.current, self.previous) if key is not None}
        key = keys.get(parts[1])
        if key is None:
            raise SecretUnreadable("encrypted with a key that is not configured")
        try:
            return AESGCM(key).decrypt(_unb64(parts[2]), _unb64(parts[3]), _aad(purpose, row_id)).decode("utf-8")
        except (InvalidTag, ValueError, binascii.Error):
            raise SecretUnreadable("does not decrypt") from None

    def needs_rotation(self, value: str) -> bool:
        parts = value.split(":")
        return len(parts) != 4 or parts[0] != PREFIX or parts[1] != self.current_id


def keyring(settings: Settings) -> Keyring:
    if settings.secret_encryption_key is None or not settings.secret_encryption_key.get_secret_value():
        raise EncryptionKeyMissing("SECRET_ENCRYPTION_KEY is not set")
    previous = settings.secret_encryption_key_previous
    return Keyring(
        current=parse_key(settings.secret_encryption_key.get_secret_value()),
        previous=parse_key(previous.get_secret_value()) if previous and previous.get_secret_value() else None,
    )
