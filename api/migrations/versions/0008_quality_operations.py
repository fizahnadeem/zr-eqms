"""Quality operations (phase 8: ACC-3, SUR-1, KPI-1, AUD-1).

self_study_sections (one per criterion), surveys and survey_responses (anonymous), kpis and kpi_values,
quality_audits, findings (raised from an audit, a KPI or a survey), corrective_actions and finding_events (the
closing-the-loop history). Every table is a tenant table with row-level security; children reference parents by
(university_id, id).

survey_university(token) is the one way to find a survey across universities: the public response page has no
session, so it learns the university from the survey's unguessable token and then works under row-level security
like any other request. It returns nothing for a draft survey.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-04
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
TABLES = (
    "self_study_sections",
    "surveys",
    "survey_responses",
    "kpis",
    "kpi_values",
    "quality_audits",
    "findings",
    "corrective_actions",
    "finding_events",
)
UUID = postgresql.UUID(as_uuid=True)


def _pk() -> sa.Column[object]:
    return sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()"))


def _university() -> sa.Column[object]:
    return sa.Column(
        "university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False, index=True
    )


def _ref(column: str, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(column, UUID, nullable=nullable, index=True)


def _same_university(column: str, parent: str, cascade: bool = True) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["university_id", column],
        [f"{parent}.university_id", f"{parent}.id"],
        ondelete="CASCADE" if cascade else None,
        name=f"fk_{column}_same_university",
    )


def _tenant_id(table: str) -> sa.UniqueConstraint:
    return sa.UniqueConstraint("university_id", "id", name=f"uq_{table}_tenant_id")


def _user(column: str) -> sa.Column[object]:
    return sa.Column(column, UUID, sa.ForeignKey("users.id", ondelete="SET NULL"))


def _created() -> sa.Column[object]:
    return sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def _jsonb(column: str, default: str) -> sa.Column[object]:
    return sa.Column(column, postgresql.JSONB(), nullable=False, server_default=sa.text(f"'{default}'::jsonb"))


def _one_of(column: str, values: tuple[str, ...]) -> sa.CheckConstraint:
    allowed = ", ".join(f"'{value}'" for value in values)
    return sa.CheckConstraint(f"{column} IN ({allowed})", name=column)


def upgrade() -> None:
    op.create_table(
        "self_study_sections",
        _pk(),
        _university(),
        _ref("criterion_id"),
        sa.Column("content", sa.Text(), nullable=False, server_default=""),
        _jsonb("citations", "[]"),
        sa.Column("status", sa.String(10), nullable=False, server_default="draft"),
        _user("updated_by"),
        sa.Column("updated_by_label", sa.String(200), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _user("approved_by"),
        sa.Column("approved_by_label", sa.String(200)),
        sa.Column("approved_at", sa.DateTime(timezone=True)),
        _same_university("criterion_id", "criteria"),
        sa.UniqueConstraint("criterion_id", name="uq_self_study_sections_criterion"),
        _one_of("status", ("draft", "approved")),
        sa.CheckConstraint("length(content) <= 20000", name="content_length"),
    )
    op.create_table(
        "surveys",
        _pk(),
        _university(),
        sa.Column("token", sa.String(40), nullable=False),
        _jsonb("title", "{}"),
        sa.Column("audience", sa.String(20), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="draft"),
        sa.Column("closes_on", sa.Date()),
        _jsonb("questions", "[]"),
        _user("created_by"),
        _created(),
        sa.UniqueConstraint("token", name="uq_surveys_token"),
        _tenant_id("surveys"),
        _one_of("status", ("draft", "open", "closed")),
        _one_of("audience", ("students", "alumni", "employers", "faculty")),
    )
    op.create_table(
        "survey_responses",
        _pk(),
        _university(),
        _ref("survey_id"),
        sa.Column("language", sa.String(5), nullable=False),
        _jsonb("answers", "{}"),
        sa.Column("submitted_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        _same_university("survey_id", "surveys"),
        _one_of("language", ("en", "ar", "ur")),
    )
    op.create_table(
        "kpis",
        _pk(),
        _university(),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("category", sa.String(20), nullable=False),
        sa.Column("unit", sa.String(10), nullable=False),
        sa.Column("direction", sa.String(10), nullable=False),
        sa.Column("target", sa.Numeric(12, 2), nullable=False),
        sa.Column("frequency", sa.String(10), nullable=False),
        sa.Column("owner_role", sa.String(40), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        _created(),
        sa.UniqueConstraint("university_id", "code", name="uq_kpis_code"),
        _tenant_id("kpis"),
        _one_of("category", ("teaching", "research", "students", "governance")),
        _one_of("unit", ("percent", "number", "ratio")),
        _one_of("direction", ("higher", "lower")),
        _one_of("frequency", ("monthly", "termly", "annual")),
    )
    op.create_table(
        "kpi_values",
        _pk(),
        _university(),
        _ref("kpi_id"),
        sa.Column("period", sa.String(40), nullable=False),
        sa.Column("value", sa.Numeric(12, 2), nullable=False),
        sa.Column("note", sa.String(500), nullable=False, server_default=""),
        _user("recorded_by"),
        sa.Column("recorded_by_label", sa.String(200), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        _same_university("kpi_id", "kpis"),
        sa.UniqueConstraint("kpi_id", "period", name="uq_kpi_values_period"),
    )
    op.create_table(
        "quality_audits",
        _pk(),
        _university(),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("scope", sa.String(1000), nullable=False, server_default=""),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("planned_on", sa.Date(), nullable=False),
        sa.Column("lead_name", sa.String(200), nullable=False),
        sa.Column("status", sa.String(12), nullable=False, server_default="planned"),
        _user("created_by"),
        _created(),
        _tenant_id("quality_audits"),
        _one_of("kind", ("internal", "external")),
        _one_of("status", ("planned", "inProgress", "completed")),
    )
    op.create_table(
        "findings",
        _pk(),
        _university(),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("source", sa.String(10), nullable=False),
        _ref("audit_id", nullable=True),
        _ref("kpi_id", nullable=True),
        _ref("survey_id", nullable=True),
        sa.Column("severity", sa.String(12), nullable=False),
        sa.Column("statement", sa.String(2000), nullable=False),
        sa.Column("root_cause", sa.String(2000), nullable=False, server_default=""),
        sa.Column("status", sa.String(14), nullable=False, server_default="open"),
        sa.Column("verification_note", sa.String(2000), nullable=False, server_default=""),
        _user("raised_by"),
        sa.Column("raised_by_label", sa.String(200), nullable=False),
        _user("closed_by"),
        sa.Column("closed_by_label", sa.String(200)),
        sa.Column("closed_at", sa.DateTime(timezone=True)),
        _created(),
        # Audits, KPIs and surveys are not deleted from the app; a university's deletion removes all together.
        _same_university("audit_id", "quality_audits", cascade=False),
        _same_university("kpi_id", "kpis", cascade=False),
        _same_university("survey_id", "surveys", cascade=False),
        sa.UniqueConstraint("university_id", "code", name="uq_findings_code"),
        _tenant_id("findings"),
        _one_of("source", ("audit", "kpi", "survey")),
        _one_of("severity", ("major", "minor", "observation")),
        _one_of("status", ("open", "actionPlanned", "verifying", "closed")),
        sa.CheckConstraint(
            "(source = 'audit' AND audit_id IS NOT NULL) OR (source = 'kpi' AND kpi_id IS NOT NULL)"
            " OR (source = 'survey' AND survey_id IS NOT NULL)",
            name="source_reference",
        ),
    )
    op.create_table(
        "corrective_actions",
        _pk(),
        _university(),
        _ref("finding_id"),
        sa.Column("title", sa.String(500), nullable=False),
        sa.Column("owner_name", sa.String(200), nullable=False),
        sa.Column("due_on", sa.Date(), nullable=False),
        sa.Column("status", sa.String(12), nullable=False, server_default="todo"),
        sa.Column("evidence_code", sa.String(20)),
        sa.Column("completion_note", sa.String(1000), nullable=False, server_default=""),
        _user("completed_by"),
        sa.Column("completed_by_label", sa.String(200)),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        _created(),
        _same_university("finding_id", "findings"),
        _one_of("status", ("todo", "inProgress", "done")),
    )
    op.create_table(
        "finding_events",
        _pk(),
        _university(),
        _ref("finding_id"),
        # Strict order of the history, even for events recorded in the same instant.
        sa.Column("seq", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        _jsonb("detail", "{}"),
        _user("actor_id"),
        sa.Column("actor_label", sa.String(200), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        _same_university("finding_id", "findings"),
    )

    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {', '.join(TABLES)} TO eqms_app")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")

    op.execute(
        """
        CREATE FUNCTION survey_university(survey_token text)
        RETURNS uuid
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
            SELECT university_id FROM surveys WHERE token = survey_token AND status <> 'draft'
        $$
        """
    )
    op.execute("REVOKE ALL ON FUNCTION survey_university(text) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION survey_university(text) TO eqms_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION survey_university(text)")
    for table in reversed(TABLES):
        op.drop_table(table)
