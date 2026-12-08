"""The zircomium Super Admin's accounts, sign-in links and sessions (REG-1, COM-1). Outside every university.

Only the eqms_auth role reads these tables. Admins are added by the operator (app.cli add-platform-admin).
Tokens and session ids are stored only as SHA-256 hashes; the TOTP secret, the second factor's shared key, is
encrypted with SECRET_ENCRYPTION_KEY.
"""

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin


class PlatformAdmin(IdMixin, CreatedAtMixin, Base):
    __tablename__ = "platform_admins"

    email: Mapped[str] = mapped_column(String(320), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    # Encrypted at rest (O-7): enc1:<key id>:<nonce>:<ciphertext>, bound to this row (app/core/encryption.py).
    totp_secret: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(20), server_default="active")
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_totp_step: Mapped[int | None] = mapped_column(BigInteger)


class PlatformLoginToken(CreatedAtMixin, Base):
    __tablename__ = "platform_login_tokens"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    admin_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("platform_admins.id", ondelete="CASCADE")
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PlatformSession(IdMixin, CreatedAtMixin, Base):
    __tablename__ = "platform_sessions"

    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    csrf_hash: Mapped[str] = mapped_column(String(64))
    admin_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("platform_admins.id", ondelete="CASCADE")
    )
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
