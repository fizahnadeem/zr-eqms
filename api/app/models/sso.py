"""Single sign-on with the university's identity provider (AUTH-3, migration 0015).

eqms_app (console and university sessions) may not read client_secret_enc: the column is deferred here and never
loaded on those paths. Only the sign-in role (eqms_auth) reads it, to exchange a code for tokens.
"""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, SmallInteger, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, deferred, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin


class SsoConfig(IdMixin, CreatedAtMixin, Base):
    __tablename__ = "sso_configs"
    __table_args__ = (
        CheckConstraint("provider IN ('entra', 'google', 'oidc')", name="provider"),
        CheckConstraint("mode IN ('off', 'optional', 'required')", name="mode"),
    )

    university_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("universities.id", ondelete="CASCADE"), unique=True)
    provider: Mapped[str] = mapped_column(String(10))
    tenant: Mapped[str | None] = mapped_column(String(36))
    hosted_domain: Mapped[str | None] = mapped_column(String(253))
    issuer: Mapped[str] = mapped_column(String(500))
    client_id: Mapped[str] = mapped_column(String(255))
    # enc1:<key id>:<nonce>:<ciphertext> (app/core/encryption.py), bound to the university id.
    client_secret_enc: Mapped[str | None] = deferred(mapped_column(String(1000)))
    secret_set_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    secret_expires_on: Mapped[date | None] = mapped_column(Date)
    secret_reminded_days: Mapped[int | None] = mapped_column(SmallInteger)
    # Frozen at save time: authorization, token and keys endpoints from the issuer's discovery document.
    endpoints: Mapped[dict[str, Any]] = mapped_column(JSONB)
    mode: Mapped[str] = mapped_column(String(10), server_default="off")
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SsoDomain(Base):
    __tablename__ = "sso_domains"

    domain: Mapped[str] = mapped_column(String(253), primary_key=True)
    university_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("universities.id", ondelete="CASCADE"), index=True)


class SsoLogin(CreatedAtMixin, Base):
    """A started sign-in: used once, within 10 minutes, from the browser that started it."""

    __tablename__ = "sso_logins"

    state_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    browser_hash: Mapped[str] = mapped_column(String(64))
    nonce_hash: Mapped[str] = mapped_column(String(64))
    verifier: Mapped[str] = mapped_column(String(128))
    university_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("universities.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
