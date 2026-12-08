"""Pilot readiness (phase 9): access expiry reminders and the real-data approval record (requirements 1.6).

users.access_reminded_for holds the end of access a reminder was sent for, so a changed end date gets its own
reminder and nothing has to be reset (as documents.expiry_reminded_for, migration 0006).

real_data_approvals is the written approval for one university to hold real data: who approved, when, and the
references of the signed data-processing agreement, the legal and residency review, the security review and the
check of AI labels by an Arabic reader. Only the operator writes it (app.cli approve-real-data); the API may read
it, under row-level security. Rows are never deleted: a withdrawal sets revoked_at. universities.real_data_since
mirrors the current approval so sign-in, which reads universities only, knows the data mode.

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
UUID = postgresql.UUID(as_uuid=True)


def upgrade() -> None:
    op.add_column("users", sa.Column("access_reminded_for", sa.DateTime(timezone=True)))
    op.add_column("universities", sa.Column("real_data_since", sa.DateTime(timezone=True)))
    op.create_table(
        "real_data_approvals",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False, index=True
        ),
        sa.Column("approved_by", sa.String(200), nullable=False),
        sa.Column("approver_role", sa.String(200), nullable=False),
        sa.Column("approved_on", sa.Date(), nullable=False),
        sa.Column("agreement_ref", sa.String(200), nullable=False),
        sa.Column("legal_review_ref", sa.String(200), nullable=False),
        sa.Column("security_review_ref", sa.String(200), nullable=False),
        sa.Column("label_check_ref", sa.String(200), nullable=False),
        sa.Column("notes", sa.String(2000), nullable=False, server_default=""),
        sa.Column("recorded_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.Column("revoked_reason", sa.String(2000)),
    )
    # At most one approval in force per university.
    op.create_index(
        "uq_real_data_approvals_current",
        "real_data_approvals",
        ["university_id"],
        unique=True,
        postgresql_where=sa.text("revoked_at IS NULL"),
    )
    op.execute("GRANT SELECT ON real_data_approvals TO eqms_app")
    op.execute("ALTER TABLE real_data_approvals ENABLE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY tenant_isolation ON real_data_approvals USING ({TENANT_MATCH})")


def downgrade() -> None:
    op.drop_table("real_data_approvals")
    op.drop_column("universities", "real_data_since")
    op.drop_column("users", "access_reminded_for")
