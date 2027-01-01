"""Verdict guard flags and embedding coverage (AI review 2026-12, findings M2 and M5).

* verdicts.flags: why the quote check held a verdict back (quote_not_found, quote_too_short, quote_no_content,
  instruction_like). A passage that gives orders to a model never gets a verified badge.
* verdicts.chunks_embedded, verdicts.chunks_pending: evidence chunks with and without a vector for the provider's
  embedding model when the verdict was made. Pending chunks cannot be retrieved, so the reviewer is warned.

Additive, with defaults: existing rows read as "no flags, coverage unknown (0/0)".

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-31
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0026"
# Henrik's 0023+ are on another branch: re-point this at the newest of them when both are merged.
down_revision: str | None = "0025"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "verdicts",
        sa.Column("flags", postgresql.ARRAY(sa.String(40)), nullable=False, server_default=sa.text("'{}'")),
    )
    op.add_column("verdicts", sa.Column("chunks_embedded", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("verdicts", sa.Column("chunks_pending", sa.Integer(), nullable=False, server_default="0"))
    op.create_check_constraint(
        op.f("ck_verdicts_chunk_counts_nonnegative"), "verdicts", "chunks_embedded >= 0 AND chunks_pending >= 0"
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_verdicts_chunk_counts_nonnegative"), "verdicts", type_="check")
    op.drop_column("verdicts", "chunks_pending")
    op.drop_column("verdicts", "chunks_embedded")
    op.drop_column("verdicts", "flags")
