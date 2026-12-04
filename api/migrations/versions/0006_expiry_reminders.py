"""Evidence expiry reminders (phase 6 email; settings: "Remind me 30 days before evidence expires").

documents.expiry_reminded_for holds the expiry date a reminder was sent for. A reminder is due when a document
expires within the window and that date differs from expires_on, so a new version with a new expiry date gets
its own reminder and nothing has to be reset.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-04
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("expiry_reminded_for", sa.Date()))
    op.create_index(
        "ix_documents_expires_on", "documents", ["expires_on"], postgresql_where=sa.text("expires_on IS NOT NULL")
    )


def downgrade() -> None:
    op.drop_index("ix_documents_expires_on", table_name="documents")
    op.drop_column("documents", "expiry_reminded_for")
