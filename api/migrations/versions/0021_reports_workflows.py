"""Report builder and configurable workflows (GOV-1, the last parts; phase 11, slice 9).

* saved_reports: a named report definition (dataset, columns, filters, grouping) shared within the university. The
  rows are never stored: a report is run on request against the live modules.
* workflow_templates: an approval chain a University Admin or QA Director defines: a record type and up to six
  steps, each decided by one role. Templates are deactivated, never deleted (runs refer to them).
* workflow_runs: a template started on one record (its code, e.g. EV-004), code WF-001 per university, with its
  status and the current step.
* workflow_run_steps: the steps copied from the template when the run starts (a later template edit does not change
  a running chain), each with its decision, who decided, a note and when.

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-12
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0021"
down_revision: str | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
UUID = postgresql.UUID(as_uuid=True)
JSONB = postgresql.JSONB
TABLES = ("saved_reports", "workflow_templates", "workflow_runs", "workflow_run_steps")
TARGETS = "'evidence', 'policy', 'risk', 'finding', 'course', 'other'"


def _university() -> sa.Column[object]:
    return sa.Column(
        "university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False, index=True
    )


def _created_by() -> list[sa.Column[object]]:
    return [
        sa.Column("created_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_by_label", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "saved_reports",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        _university(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("dataset", sa.String(20), nullable=False),
        sa.Column("definition", JSONB, nullable=False),
        *_created_by(),
        sa.UniqueConstraint("university_id", "name", name="uq_saved_reports_name"),
    )
    op.create_table(
        "workflow_templates",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        _university(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("target_type", sa.String(10), nullable=False),
        sa.Column("steps", JSONB, nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        *_created_by(),
        sa.UniqueConstraint("university_id", "name", name="uq_workflow_templates_name"),
        sa.UniqueConstraint("university_id", "id", name="uq_workflow_templates_tenant_id"),
        sa.CheckConstraint(f"target_type IN ({TARGETS})", name="ck_workflow_templates_target"),
    )
    op.create_table(
        "workflow_runs",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        _university(),
        sa.Column("code", sa.String(10), nullable=False),
        sa.Column("template_id", UUID, nullable=False, index=True),
        sa.Column("template_name", sa.String(120), nullable=False),
        sa.Column("target_type", sa.String(10), nullable=False),
        sa.Column("target_code", sa.String(40), nullable=False, server_default=""),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="running"),
        sa.Column("current_step", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("started_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("started_by_label", sa.String(200), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("university_id", "code", name="uq_workflow_runs_code"),
        sa.UniqueConstraint("university_id", "id", name="uq_workflow_runs_tenant_id"),
        sa.ForeignKeyConstraint(
            ["university_id", "template_id"],
            ["workflow_templates.university_id", "workflow_templates.id"],
            name="fk_template_id_same_university",
        ),
        sa.CheckConstraint(
            "status IN ('running', 'approved', 'returned', 'cancelled')", name="ck_workflow_runs_status"
        ),
    )
    op.create_table(
        "workflow_run_steps",
        _university(),
        sa.Column("run_id", UUID, nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("role", sa.String(40), nullable=False),
        sa.Column("decision", sa.String(10), nullable=True),
        sa.Column("decided_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("decided_by_label", sa.String(200), nullable=True),
        sa.Column("note", sa.String(1000), nullable=False, server_default=""),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("run_id", "position", name="pk_workflow_run_steps"),
        sa.ForeignKeyConstraint(
            ["university_id", "run_id"],
            ["workflow_runs.university_id", "workflow_runs.id"],
            ondelete="CASCADE",
            name="fk_run_id_same_university",
        ),
        sa.CheckConstraint(
            "decision IS NULL OR decision IN ('approved', 'returned')", name="ck_workflow_run_steps_decision"
        ),
    )
    # Saved reports can be removed. Templates are deactivated, runs end (approved, returned, cancelled) and decided
    # steps stay: the app has no DELETE on them.
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON saved_reports TO eqms_app")
    op.execute("GRANT SELECT, INSERT, UPDATE ON workflow_templates, workflow_runs, workflow_run_steps TO eqms_app")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")


def downgrade() -> None:
    op.drop_table("workflow_run_steps")
    op.drop_table("workflow_runs")
    op.drop_table("workflow_templates")
    op.drop_table("saved_reports")
