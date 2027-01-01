"""Phase 11 QA and security fixes (code review and security review, 2026-12).

* course_files.reopened_by: the account that last reopened an approved file, so "Delete my data" can replace the
  copied name (reopened_by_label). Filled from now on; earlier reopenings keep only the label.
* workflow_runs.program_id and course_id: the programme (and, for a course chain, the course) of the record a chain
  was started on, fixed at start, so a step is decided only by someone with that record in their scope (AUTH-2).
  Filled for existing runs from the target code where it names one record (evidence; a finding from a programme's
  audit; a course code with one offering). Course chains left without a course are decided by a QA Director.
* mark_imports.source: csv, moodle-api, moodle-nightly or moodle-xml (the code writes "moodle-" and the sync run's
  source: api, nightly or xml). A Moodle pull replaces only marks that came from Moodle; marks imported from a CSV
  are never removed by it. Backfill: the latest import of each course (the one whose marks are current) takes the
  source of the newest successful sync run of that course that started after the import's created_at (created_at
  is the transaction start, before the Moodle calls; the run is recorded after them). No fixed time window.
* moodle_course_links: one EQMS course per Moodle course within a university (uq_moodle_course_links_moodle_course).
  If several EQMS courses were linked to the same Moodle course, the latest link (linked_at: the current term) is
  kept and every other one removed. Each link about to be removed is first read with a plain SELECT and printed
  (university, course, Moodle course), because alembic does not show NOTICEs; the NOTICE stays for psql runs.
  Downgrade cannot restore removed links: link the course again.

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-31
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import context, op
from sqlalchemy.dialects import postgresql

revision: str = "0023"
down_revision: str | None = "0022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
# (table, column, parent): optional references cleared when the parent goes, as in migration 0016.
OPTIONAL_REFS = (
    ("course_files", "reopened_by", "users"),
    ("workflow_runs", "program_id", "programs"),
    ("workflow_runs", "course_id", "courses"),
)

# The latest import of each course takes the source of the newest successful sync run after it (no time window).
MARK_SOURCE_BACKFILL = """
UPDATE mark_imports m SET source = CASE WHEN r.source = 'xml' THEN 'moodle-xml'
                                        WHEN r.source = 'nightly' THEN 'moodle-nightly'
                                        ELSE 'moodle-api' END
FROM (SELECT DISTINCT ON (course_id) id, course_id, created_at
      FROM mark_imports ORDER BY course_id, created_at DESC, id DESC) latest
CROSS JOIN LATERAL (
    SELECT source FROM moodle_sync_runs s
    WHERE s.course_id = latest.course_id AND s.status = 'ok' AND s.started_at >= latest.created_at
    ORDER BY s.started_at DESC LIMIT 1
) r
WHERE m.id = latest.id
"""

# The links LINKS_KEEP_LATEST removes, read first so the migration can print them (alembic hides NOTICEs).
LINKS_TO_REMOVE = """
SELECT l.university_id, l.course_id, l.moodle_course_id
FROM moodle_course_links l JOIN moodle_course_links k
  ON l.university_id = k.university_id AND l.moodle_course_id = k.moodle_course_id
 AND (l.linked_at, l.course_id::text) < (k.linked_at, k.course_id::text)
GROUP BY l.university_id, l.course_id, l.moodle_course_id
ORDER BY l.university_id, l.moodle_course_id, l.course_id
"""

# One link per Moodle course: keep the latest (the current term), NOTICE each one removed.
LINKS_KEEP_LATEST = """
DO $$
DECLARE removed record;
BEGIN
    FOR removed IN
        DELETE FROM moodle_course_links l USING moodle_course_links k
        WHERE l.university_id = k.university_id AND l.moodle_course_id = k.moodle_course_id
          AND (l.linked_at, l.course_id::text) < (k.linked_at, k.course_id::text)
        RETURNING l.university_id, l.course_id, l.moodle_course_id
    LOOP
        RAISE NOTICE 'moodle_course_links: removed the older link of university %, course % to Moodle course %',
            removed.university_id, removed.course_id, removed.moodle_course_id;
    END LOOP;
END $$
"""


def upgrade() -> None:
    for table, column, parent in OPTIONAL_REFS:
        op.add_column(table, sa.Column(column, UUID, nullable=True))
        op.create_index(f"ix_{table}_{column}", table, [column])
        op.execute(
            f"ALTER TABLE {table} ADD CONSTRAINT fk_{table}_{column}_same_university "
            f"FOREIGN KEY (university_id, {column}) REFERENCES {parent} (university_id, id) "
            f"ON DELETE SET NULL ({column})"
        )
    # Existing chains: the programme of the evidence, or of the course code when every course with it shares one.
    op.execute(
        """
        UPDATE workflow_runs r SET program_id = d.program_id
        FROM documents d
        WHERE r.target_type = 'evidence' AND d.university_id = r.university_id AND upper(d.code) = r.target_code
        """
    )
    op.execute(
        """
        UPDATE workflow_runs r SET program_id = a.program_id
        FROM findings f JOIN quality_audits a ON a.university_id = f.university_id AND a.id = f.audit_id
        WHERE r.target_type = 'finding' AND f.university_id = r.university_id AND upper(f.code) = r.target_code
        """
    )
    op.execute(
        """
        UPDATE workflow_runs r SET program_id = c.program_id, course_id = c.course_id
        FROM (
            SELECT university_id, upper(code) AS code, min(program_id::text)::uuid AS program_id,
                   CASE WHEN count(*) = 1 THEN min(id::text)::uuid END AS course_id
            FROM courses GROUP BY university_id, upper(code) HAVING count(DISTINCT program_id) = 1
        ) c
        WHERE r.target_type = 'course' AND c.university_id = r.university_id AND c.code = r.target_code
        """
    )

    op.add_column("mark_imports", sa.Column("source", sa.String(20), nullable=False, server_default="csv"))
    op.create_check_constraint(
        "ck_mark_imports_source", "mark_imports", "source IN ('csv', 'moodle-api', 'moodle-nightly', 'moodle-xml')"
    )
    op.execute(MARK_SOURCE_BACKFILL)

    if not context.is_offline_mode():
        for university_id, course_id, moodle_course_id in op.get_bind().execute(sa.text(LINKS_TO_REMOVE)):
            print(
                f"0023 moodle_course_links: removing the older link of university {university_id}, "
                f"course {course_id} to Moodle course {moodle_course_id}",
                flush=True,
            )
    op.execute(LINKS_KEEP_LATEST)
    op.create_unique_constraint(
        "uq_moodle_course_links_moodle_course", "moodle_course_links", ["university_id", "moodle_course_id"]
    )


def downgrade() -> None:
    # Removed Moodle links and the backfilled values are not restored (see the module docstring).
    op.drop_constraint("uq_moodle_course_links_moodle_course", "moodle_course_links", type_="unique")
    op.drop_constraint("ck_mark_imports_source", "mark_imports", type_="check")
    op.drop_column("mark_imports", "source")
    for table, column, _ in reversed(OPTIONAL_REFS):
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT fk_{table}_{column}_same_university")
        op.drop_index(f"ix_{table}_{column}", table_name=table)
        op.drop_column(table, column)
