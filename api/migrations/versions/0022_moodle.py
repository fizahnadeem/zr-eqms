"""Moodle connector and LMS signals for early warnings (phase 11, slice 10).

* moodle_connections: one per university: the Moodle site address, its read-only web service token (AES-GCM
  encrypted, purpose "moodle", bound to the university id), which Moodle field holds the student number, and what
  the last check found (site name, release, functions the token cannot call).
* moodle_course_links: an EQMS course offering linked to one Moodle course (its id and short name).
* moodle_sync_runs: each pull (manual, nightly or an uploaded XML export): counts, grade items skipped and why, an
  error code. Never names, student numbers or marks.
* lms_activity: per course and student reference, the last access to the Moodle course and the day it was read.
* attendance_records: per course and student reference, sessions held and attended (CSV import).

Student numbers are never stored: activity and attendance use the same keyed reference as marks.

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-12
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0022"
down_revision: str | None = "0021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
UUID = postgresql.UUID(as_uuid=True)
JSONB = postgresql.JSONB
TABLES = ("moodle_connections", "moodle_course_links", "moodle_sync_runs", "lms_activity", "attendance_records")


def _university(primary: bool = False) -> sa.Column[object]:
    return sa.Column(
        "university_id",
        UUID,
        sa.ForeignKey("universities.id", ondelete="CASCADE"),
        nullable=False,
        index=not primary,
        primary_key=primary,
    )


def _course_fk() -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["university_id", "course_id"], ["courses.university_id", "courses.id"], ondelete="CASCADE"
    )


def upgrade() -> None:
    op.create_table(
        "moodle_connections",
        _university(primary=True),
        sa.Column("base_url", sa.String(300), nullable=False),
        sa.Column("token_enc", sa.String(500), nullable=False),
        sa.Column("student_field", sa.String(10), nullable=False, server_default="idnumber"),
        sa.Column("site_name", sa.String(200), nullable=False, server_default=""),
        sa.Column("release", sa.String(60), nullable=False, server_default=""),
        sa.Column("missing_functions", JSONB, nullable=False, server_default="[]"),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("updated_by_label", sa.String(200), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("student_field IN ('idnumber', 'username')", name="ck_moodle_connections_field"),
    )
    op.create_table(
        "moodle_course_links",
        _university(),
        sa.Column("course_id", UUID, primary_key=True),
        sa.Column("moodle_course_id", sa.Integer(), nullable=False),
        sa.Column("moodle_short_name", sa.String(255), nullable=False),
        sa.Column("linked_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("linked_by_label", sa.String(200), nullable=False),
        sa.Column("linked_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        _course_fk(),
    )
    op.create_table(
        "moodle_sync_runs",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        _university(),
        sa.Column("course_id", UUID, nullable=False, index=True),
        sa.Column("source", sa.String(10), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("error_code", sa.String(60), nullable=True),
        sa.Column("rows", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("students", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("without_number", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("skipped", JSONB, nullable=False, server_default="[]"),
        sa.Column("requested_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("requested_by_label", sa.String(200), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        _course_fk(),
        sa.CheckConstraint("source IN ('api', 'nightly', 'xml')", name="ck_moodle_sync_runs_source"),
        sa.CheckConstraint("status IN ('ok', 'failed')", name="ck_moodle_sync_runs_status"),
    )
    op.create_table(
        "lms_activity",
        _university(),
        sa.Column("course_id", UUID, primary_key=True),
        sa.Column("student_ref", sa.String(32), primary_key=True),
        sa.Column("last_access_on", sa.Date(), nullable=True),
        sa.Column("read_on", sa.Date(), nullable=False),
        _course_fk(),
    )
    op.create_table(
        "attendance_records",
        _university(),
        sa.Column("course_id", UUID, primary_key=True),
        sa.Column("student_ref", sa.String(32), primary_key=True),
        sa.Column("sessions", sa.SmallInteger(), nullable=False),
        sa.Column("attended", sa.SmallInteger(), nullable=False),
        sa.Column("imported_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        _course_fk(),
        sa.CheckConstraint("sessions > 0 AND attended >= 0 AND attended <= sessions", name="ck_attendance_counts"),
    )
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON moodle_connections, moodle_course_links TO eqms_app")
    op.execute("GRANT SELECT, INSERT, UPDATE ON moodle_sync_runs TO eqms_app")  # UPDATE: Delete my data relabels
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON lms_activity, attendance_records TO eqms_app")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
