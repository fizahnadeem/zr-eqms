"""Academics (phase 10, ACD-1).

curriculum_versions (one per programme and version) with curriculum_steps (the approval chain, done in order);
bank_questions (exam questions tied to a course CLO, draft -> reviewed -> approved); rubrics (criteria with
weights summing to 100, each optionally tied to a CLO of the course); faculty_profiles (one per user account,
written by its owner; the workload limit by administrators). Early warnings are computed from marks and have no
table. Every table is a tenant table with row-level security; children reference parents by (university_id, id).

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
TABLES = ("curriculum_versions", "curriculum_steps", "bank_questions", "rubrics", "faculty_profiles")
UUID = postgresql.UUID(as_uuid=True)
BLOOM = ("remember", "understand", "apply", "analyze", "evaluate", "create")


def _pk() -> sa.Column[object]:
    return sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()"))


def _university() -> sa.Column[object]:
    return sa.Column(
        "university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False, index=True
    )


def _ref(column: str, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(column, UUID, nullable=nullable, index=True)


def _same_university(column: str, parent: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["university_id", column],
        [f"{parent}.university_id", f"{parent}.id"],
        ondelete="CASCADE",
        name=f"fk_{column}_same_university",
    )


def _tenant_id(table: str) -> sa.UniqueConstraint:
    return sa.UniqueConstraint("university_id", "id", name=f"uq_{table}_tenant_id")


def _user(column: str) -> sa.Column[object]:
    return sa.Column(column, UUID, sa.ForeignKey("users.id", ondelete="SET NULL"))


def _at(column: str, nullable: bool = True) -> sa.Column[object]:
    return sa.Column(column, sa.DateTime(timezone=True), nullable=nullable)


def _created() -> sa.Column[object]:
    return sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def _one_of(column: str, values: tuple[str, ...]) -> sa.CheckConstraint:
    allowed = ", ".join(f"'{value}'" for value in values)
    return sa.CheckConstraint(f"{column} IN ({allowed})", name=column)


def upgrade() -> None:
    op.create_table(
        "curriculum_versions",
        _pk(),
        _university(),
        _ref("program_id"),
        sa.Column("version", sa.String(40), nullable=False),
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("changes", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(10), nullable=False, server_default="draft"),
        sa.Column("return_note", sa.String(1000)),
        _user("created_by"),
        sa.Column("created_by_label", sa.String(200), nullable=False),
        _created(),
        _at("submitted_at"),
        _at("approved_at"),
        _same_university("program_id", "programs"),
        sa.UniqueConstraint("program_id", "version", name="uq_curriculum_versions_version"),
        _tenant_id("curriculum_versions"),
        _one_of("status", ("draft", "submitted", "approved")),
        sa.CheckConstraint("length(changes) <= 4000", name="changes_length"),
    )
    op.create_table(
        "curriculum_steps",
        _pk(),
        _university(),
        _ref("version_id"),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        _user("done_by"),
        sa.Column("done_by_label", sa.String(200)),
        _at("done_at"),
        _same_university("version_id", "curriculum_versions"),
        sa.UniqueConstraint("version_id", "position", name="uq_curriculum_steps_position"),
    )
    op.create_table(
        "bank_questions",
        _pk(),
        _university(),
        _ref("course_id"),
        _ref("clo_id"),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("bloom", sa.String(12), nullable=False),
        sa.Column("marks", sa.SmallInteger(), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="draft"),
        _user("author_id"),
        sa.Column("author_label", sa.String(200), nullable=False),
        _user("reviewed_by"),
        sa.Column("reviewed_by_label", sa.String(200)),
        _user("approved_by"),
        sa.Column("approved_by_label", sa.String(200)),
        _created(),
        _at("updated_at", nullable=False),
        _same_university("course_id", "courses"),
        _same_university("clo_id", "clos"),
        _one_of("status", ("draft", "reviewed", "approved")),
        _one_of("bloom", BLOOM),
        sa.CheckConstraint("length(text) BETWEEN 1 AND 4000", name="text_length"),
        sa.CheckConstraint("marks BETWEEN 1 AND 100", name="marks_range"),
    )
    op.create_table(
        "rubrics",
        _pk(),
        _university(),
        _ref("course_id"),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("criteria", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        _user("updated_by"),
        sa.Column("updated_by_label", sa.String(200), nullable=False),
        _at("updated_at", nullable=False),
        _same_university("course_id", "courses"),
    )
    op.create_table(
        "faculty_profiles",
        _pk(),
        _university(),
        sa.Column("user_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rank", sa.String(100), nullable=False, server_default=""),
        sa.Column("qualification", sa.String(200), nullable=False, server_default=""),
        sa.Column("specialisation", sa.String(200), nullable=False, server_default=""),
        sa.Column("teaching_hours", sa.Numeric(4, 1), nullable=False, server_default="0"),
        sa.Column("workload_limit", sa.Numeric(4, 1), nullable=False, server_default="12"),
        sa.Column("advisees", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("research", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        _at("updated_at", nullable=False),
        sa.UniqueConstraint("user_id", name="uq_faculty_profiles_user"),
        sa.CheckConstraint("teaching_hours BETWEEN 0 AND 80", name="teaching_hours_range"),
        sa.CheckConstraint("workload_limit BETWEEN 1 AND 80", name="workload_limit_range"),
        sa.CheckConstraint("advisees BETWEEN 0 AND 1000", name="advisees_range"),
    )

    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {', '.join(TABLES)} TO eqms_app")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
