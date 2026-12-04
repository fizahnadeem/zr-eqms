"""Outcomes and course files (phase 7: OBE-1, OBE-2, CRS-1).

programs, peos, plos, courses (one row per offering: code and term), clos, clo_plo_links (level 1-3),
mark_imports and marks (pseudonymous student reference, never the student id), course_files and their checklist
items. Every table is a tenant table with row-level security; children reference parents by (university_id, id).

A user's name copied into imported_by_label, done_by_label and approved_by_label is replaced by "Deleted user"
when they delete their data (app/services/privacy.py, in the same transaction as erase_user()).

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-04
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
TABLES = (
    "programs",
    "peos",
    "plos",
    "courses",
    "clos",
    "clo_plo_links",
    "mark_imports",
    "marks",
    "course_files",
    "course_file_items",
)


def _pk() -> sa.Column[object]:
    return sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()"))


def _university() -> sa.Column[object]:
    return sa.Column(
        "university_id",
        postgresql.UUID(as_uuid=True),
        sa.ForeignKey("universities.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )


def _ref(column: str) -> sa.Column[object]:
    return sa.Column(column, postgresql.UUID(as_uuid=True), nullable=False, index=True)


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
    return sa.Column(column, postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"))


def _percent(column: str, default: int) -> sa.Column[object]:
    return sa.Column(column, sa.SmallInteger(), nullable=False, server_default=sa.text(str(default)))


def upgrade() -> None:
    op.create_table(
        "programs",
        _pk(),
        _university(),
        sa.Column("code", sa.String(40), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        _percent("pass_threshold", 50),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("university_id", "code", name="uq_programs_code"),
        _tenant_id("programs"),
        sa.CheckConstraint("pass_threshold BETWEEN 1 AND 100", name="pass_threshold"),
    )
    op.create_table(
        "peos",
        _pk(),
        _university(),
        _ref("program_id"),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("statement", sa.String(1000), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        _same_university("program_id", "programs"),
        sa.UniqueConstraint("program_id", "code", name="uq_peos_code"),
    )
    op.create_table(
        "plos",
        _pk(),
        _university(),
        _ref("program_id"),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("statement", sa.String(1000), nullable=False),
        sa.Column("bloom", sa.String(20), nullable=False),
        _percent("target", 70),
        sa.Column("peo_codes", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("position", sa.Integer(), nullable=False),
        _same_university("program_id", "programs"),
        sa.UniqueConstraint("program_id", "code", name="uq_plos_code"),
        _tenant_id("plos"),
        sa.CheckConstraint("target BETWEEN 0 AND 100", name="target"),
    )
    op.create_table(
        "courses",
        _pk(),
        _university(),
        _ref("program_id"),
        sa.Column("code", sa.String(30), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("term", sa.String(40), nullable=False),
        sa.Column("instructor", sa.String(200), nullable=False, server_default=""),
        sa.Column("position", sa.Integer(), nullable=False),
        _same_university("program_id", "programs"),
        sa.UniqueConstraint("program_id", "code", "term", name="uq_courses_offering"),
        _tenant_id("courses"),
    )
    op.create_table(
        "clos",
        _pk(),
        _university(),
        _ref("course_id"),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("statement", sa.String(1000), nullable=False),
        _percent("target", 70),
        sa.Column("position", sa.Integer(), nullable=False),
        _same_university("course_id", "courses"),
        sa.UniqueConstraint("course_id", "code", name="uq_clos_code"),
        _tenant_id("clos"),
        sa.CheckConstraint("target BETWEEN 0 AND 100", name="target"),
    )
    op.create_table(
        "clo_plo_links",
        _pk(),
        _university(),
        _ref("clo_id"),
        _ref("plo_id"),
        sa.Column("level", sa.SmallInteger(), nullable=False),
        _same_university("clo_id", "clos"),
        _same_university("plo_id", "plos"),
        sa.UniqueConstraint("clo_id", "plo_id", name="uq_clo_plo_links_pair"),
        sa.CheckConstraint("level BETWEEN 1 AND 3", name="level"),
    )
    op.create_table(
        "mark_imports",
        _pk(),
        _university(),
        _ref("course_id"),
        sa.Column("row_count", sa.Integer(), nullable=False),
        sa.Column("student_count", sa.Integer(), nullable=False),
        _user("imported_by"),
        sa.Column("imported_by_label", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        _same_university("course_id", "courses"),
        _tenant_id("mark_imports"),
    )
    op.create_table(
        "marks",
        _pk(),
        _university(),
        _ref("course_id"),
        _ref("import_id"),
        _ref("clo_id"),
        sa.Column("student_ref", sa.String(32), nullable=False),
        sa.Column("assessment", sa.String(100), nullable=False),
        sa.Column("mark_percent", sa.Numeric(5, 2), nullable=False),
        _same_university("course_id", "courses"),
        _same_university("import_id", "mark_imports"),
        _same_university("clo_id", "clos"),
        sa.UniqueConstraint("course_id", "student_ref", "assessment", "clo_id", name="uq_marks_entry"),
        sa.CheckConstraint("mark_percent BETWEEN 0 AND 100", name="mark_percent"),
    )
    op.create_table(
        "course_files",
        _pk(),
        _university(),
        _ref("course_id"),
        sa.Column("report_status", sa.String(20), nullable=False, server_default="empty"),
        sa.Column("narrative", sa.Text(), nullable=False, server_default=""),
        sa.Column("sources", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        _user("approved_by"),
        sa.Column("approved_by_label", sa.String(200)),
        sa.Column("approved_at", sa.DateTime(timezone=True)),
        _same_university("course_id", "courses"),
        sa.UniqueConstraint("course_id", name="uq_course_files_course"),
        _tenant_id("course_files"),
        sa.CheckConstraint("report_status IN ('empty', 'drafted', 'approved')", name="report_status"),
    )
    op.create_table(
        "course_file_items",
        _pk(),
        _university(),
        _ref("course_file_id"),
        sa.Column("item_key", sa.String(40), nullable=False),
        sa.Column("required", sa.Boolean(), nullable=False),
        sa.Column("done", sa.Boolean(), nullable=False, server_default=sa.false()),
        _user("done_by"),
        sa.Column("done_by_label", sa.String(200)),
        sa.Column("done_at", sa.DateTime(timezone=True)),
        sa.Column("position", sa.Integer(), nullable=False),
        _same_university("course_file_id", "course_files"),
        sa.UniqueConstraint("course_file_id", "item_key", name="uq_course_file_items_key"),
    )

    # Structure is imported (Administer); mapping, marks and course files are edited (Edit); all via eqms_app.
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {', '.join(TABLES)} TO eqms_app")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
