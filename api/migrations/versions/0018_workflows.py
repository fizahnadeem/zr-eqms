"""Workflow completions (phase 11, slice 5).

* course_file_items.evidence_code: the evidence record (EV-001) that shows a checklist item was done. Optional.
* course_files.reopen_*: an approver reopened an approved file, with a note (audited as courseFileReopened).
* kpis.retired_at: a retired KPI keeps its history but takes no new values and leaves the lists and dashboards.
* corrective_actions.owner_id: the account that owns an action (the typed owner_name stays as the shown label).
  reminded_for: the due date the owner was last reminded about, so each reminder goes once.
* academic_terms: a university's terms with dates, so terms order by date (attainment trend, dashboard). Courses
  keep their term as text; a term without a row keeps the old order (after dated terms).

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-10
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0018"
down_revision: str | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
UUID = postgresql.UUID(as_uuid=True)


def upgrade() -> None:
    op.add_column("course_file_items", sa.Column("evidence_code", sa.String(20), nullable=True))
    op.add_column("course_files", sa.Column("reopened_by_label", sa.String(200), nullable=True))
    op.add_column("course_files", sa.Column("reopened_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("course_files", sa.Column("reopen_note", sa.String(1000), nullable=True))
    op.add_column("kpis", sa.Column("retired_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("corrective_actions", sa.Column("owner_id", UUID, nullable=True))
    op.add_column("corrective_actions", sa.Column("reminded_for", sa.Date(), nullable=True))
    op.create_index("ix_corrective_actions_owner_id", "corrective_actions", ["owner_id"])
    op.execute(
        "ALTER TABLE corrective_actions ADD CONSTRAINT fk_corrective_actions_owner_id_same_university "
        "FOREIGN KEY (university_id, owner_id) REFERENCES users (university_id, id) ON DELETE SET NULL (owner_id)"
    )
    op.create_table(
        "academic_terms",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False, index=True
        ),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("university_id", "name", name="uq_academic_terms_name"),
        sa.CheckConstraint("ends_on IS NULL OR ends_on > starts_on", name="ck_academic_terms_dates"),
    )
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON academic_terms TO eqms_app")
    op.execute("ALTER TABLE academic_terms ENABLE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY tenant_isolation ON academic_terms USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")


def downgrade() -> None:
    op.drop_table("academic_terms")
    op.execute("ALTER TABLE corrective_actions DROP CONSTRAINT fk_corrective_actions_owner_id_same_university")
    op.drop_index("ix_corrective_actions_owner_id", table_name="corrective_actions")
    op.drop_column("corrective_actions", "reminded_for")
    op.drop_column("corrective_actions", "owner_id")
    op.drop_column("kpis", "retired_at")
    op.drop_column("course_files", "reopen_note")
    op.drop_column("course_files", "reopened_at")
    op.drop_column("course_files", "reopened_by_label")
    op.drop_column("course_file_items", "evidence_code")
