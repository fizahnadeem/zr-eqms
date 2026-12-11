"""Role scoping (phase 11, AUTH-2, requirement 1.3).

* colleges: a university's colleges (faculties). A programme may belong to one; a Dean is assigned one.
* users.college_id: the Dean's college. user_programs: the programmes a Programme Coordinator runs.
* courses.instructor_id: the account that teaches the course. Faculty are scoped to these courses. The text column
  ``instructor`` stays as the shown name (kept in step by the API) so older imports keep their label.
* documents.program_id and quality_audits.program_id: optional programme of an evidence record or an audit. Empty
  means university-wide. Existing evidence is matched to a programme by name or code where it can be.

Every new reference is (university_id, id), so it cannot point into another university. Deleting a college, a
programme or a user clears only the reference (PostgreSQL 15+ column lists).

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0016"
down_revision: str | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
UUID = postgresql.UUID(as_uuid=True)
# (table, column, parent): optional references cleared when the parent goes.
OPTIONAL_REFS = (
    ("programs", "college_id", "colleges"),
    ("users", "college_id", "colleges"),
    ("courses", "instructor_id", "users"),
    ("documents", "program_id", "programs"),
    ("quality_audits", "program_id", "programs"),
)


def upgrade() -> None:
    op.create_unique_constraint("uq_users_tenant_id", "users", ["university_id", "id"])
    op.create_table(
        "colleges",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False, index=True
        ),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("university_id", "code", name="uq_colleges_code"),
        sa.UniqueConstraint("university_id", "id", name="uq_colleges_tenant_id"),
    )
    for table, column, parent in OPTIONAL_REFS:
        op.add_column(table, sa.Column(column, UUID, nullable=True))
        op.create_index(f"ix_{table}_{column}", table, [column])
        op.execute(
            f"ALTER TABLE {table} ADD CONSTRAINT fk_{table}_{column}_same_university "
            f"FOREIGN KEY (university_id, {column}) REFERENCES {parent} (university_id, id) "
            f"ON DELETE SET NULL ({column})"
        )
    op.create_table(
        "user_programs",
        sa.Column("university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", UUID, nullable=False),
        sa.Column("program_id", UUID, nullable=False, index=True),
        sa.PrimaryKeyConstraint("user_id", "program_id"),
        sa.ForeignKeyConstraint(["university_id", "user_id"], ["users.university_id", "users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["university_id", "program_id"], ["programs.university_id", "programs.id"], ondelete="CASCADE"
        ),
    )
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON colleges, user_programs TO eqms_app")
    for table in ("colleges", "user_programs"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")
    # Existing evidence: the typed programme name or code, when it names exactly one programme.
    op.execute(
        """
        UPDATE documents d SET program_id = p.id
        FROM programs p
        WHERE p.university_id = d.university_id
          AND (lower(p.name) = lower(trim(d.program)) OR lower(p.code) = lower(trim(d.program)))
          AND (SELECT count(*) FROM programs q WHERE q.university_id = d.university_id
               AND (lower(q.name) = lower(trim(d.program)) OR lower(q.code) = lower(trim(d.program)))) = 1
        """
    )
    # Existing courses: the instructor's name when it names exactly one account of the university.
    op.execute(
        """
        UPDATE courses c SET instructor_id = u.id
        FROM users u
        WHERE u.university_id = c.university_id AND lower(u.name) = lower(trim(c.instructor))
          AND (SELECT count(*) FROM users v WHERE v.university_id = c.university_id
               AND lower(v.name) = lower(trim(c.instructor))) = 1
        """
    )


def downgrade() -> None:
    op.drop_table("user_programs")
    for table, column, _ in reversed(OPTIONAL_REFS):
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT fk_{table}_{column}_same_university")
        op.drop_index(f"ix_{table}_{column}", table_name=table)
        op.drop_column(table, column)
    op.drop_table("colleges")
    op.drop_constraint("uq_users_tenant_id", "users", type_="unique")
