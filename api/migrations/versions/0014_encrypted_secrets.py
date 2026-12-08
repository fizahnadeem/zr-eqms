"""Encrypted secrets at rest (security review O-7).

platform_admins.totp_secret now holds ``enc1:<key id>:<nonce>:<ciphertext>`` (app/core/encryption.py), which is
longer than a plain authenticator key. The values themselves are encrypted by ``python -m app.cli
encrypt-secrets``, which the migrate service runs after this migration with SECRET_ENCRYPTION_KEY from .env: a
migration has no business holding the key.

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-08
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column("platform_admins", "totp_secret", type_=sa.String(200), existing_nullable=False)


def downgrade() -> None:
    # Encrypted values do not fit back; a downgrade needs the operator to reset the authenticator keys first.
    op.alter_column("platform_admins", "totp_secret", type_=sa.String(64), existing_nullable=False)
