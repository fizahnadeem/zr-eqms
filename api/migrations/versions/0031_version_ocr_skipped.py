"""Pages left without OCR (AI review 2026-12, round 3).

document_versions.ocr_skipped_pages: typed-on-picture pages (a short text layer over a page-size picture) that
kept their text layer alone because the worker's best-effort OCR budget was spent. The picture may hold text
nobody read, so the evidence view should warn when this is above zero.

Additive, with a default: existing rows read as 0.

Revision ID: 0031
Revises: 0030
Create Date: 2027-01-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0031"
down_revision: str | None = "0030"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("document_versions", sa.Column("ocr_skipped_pages", sa.Integer(), nullable=False, server_default="0"))
    op.create_check_constraint(
        op.f("ck_document_versions_ocr_skipped_pages_nonnegative"), "document_versions", "ocr_skipped_pages >= 0"
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_document_versions_ocr_skipped_pages_nonnegative"), "document_versions", type_="check")
    op.drop_column("document_versions", "ocr_skipped_pages")
