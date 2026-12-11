"""Privacy and input quality (phase 11, slice 2).

* users.notification_prefs: the person's email choices (evidence expiry, actions due, early warnings, weekly
  digest), kept on the server so they follow the person. Empty means the defaults (services/preferences.py).
* eqms_auth may delete expired sign-in links and sessions, university and Super Admin, for the daily purge
  (``python -m app.cli purge-sign-ins``). It could already read and update them.

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0017"
down_revision: str | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

AUTH_TABLES = "login_tokens, user_sessions, platform_login_tokens, platform_sessions"


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("notification_prefs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.execute(f"GRANT DELETE ON {AUTH_TABLES} TO eqms_auth")


def downgrade() -> None:
    op.execute(f"REVOKE DELETE ON {AUTH_TABLES} FROM eqms_auth")
    op.drop_column("users", "notification_prefs")
