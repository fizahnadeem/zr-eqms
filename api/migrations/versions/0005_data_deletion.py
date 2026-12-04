"""Data deletion (phase 6, EVD-3): "Delete my data" and the record that it happened.

- erase_user(user_id): one SECURITY DEFINER function, owned by eqms_owner, that the API calls for the caller
  themselves. In one transaction it deletes the documents the person created (versions, chunks, vectors,
  links and verdicts go by cascade), writes "Deleted user" over their name wherever it was copied (audit log,
  reviews, version uploader), and deletes the user row (sign-in links and sessions cascade). It returns the
  file keys, which the API removes after commit. The service roles still cannot update the audit log or
  delete users directly: only this function can, and only inside the caller's university.
- deletion_requests: one row per erasure, identifiers and counts only (no name, no email), so the university
  can show that the request was carried out and when backups stop holding the data.

Backups are kept 3 days (deploy/vm/backup), so erased data leaves every backup within the 7-day promise.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-04
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"

# The label matches app/services/privacy.py.
ERASE_USER = """
CREATE FUNCTION erase_user(target uuid)
RETURNS TABLE (storage_key text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    tenant uuid := NULLIF(current_setting('app.university_id', true), '')::uuid;
    found_university uuid;
BEGIN
    SELECT u.university_id INTO found_university FROM users u WHERE u.id = target;
    -- Only inside the caller's university: another university's user is simply not found.
    IF tenant IS NULL OR found_university IS DISTINCT FROM tenant THEN
        RAISE EXCEPTION 'user_not_found' USING ERRCODE = 'no_data_found';
    END IF;

    RETURN QUERY
        SELECT v.storage_key::text FROM document_versions v
        JOIN documents d ON d.id = v.document_id
        WHERE d.university_id = tenant AND d.created_by = target;

    DELETE FROM documents d WHERE d.university_id = tenant AND d.created_by = target;
    UPDATE document_versions v SET uploaded_by_label = 'Deleted user'
        WHERE v.university_id = tenant AND v.uploaded_by = target;
    UPDATE criterion_reviews r SET reviewer_label = 'Deleted user'
        WHERE r.university_id = tenant AND r.reviewer_id = target;
    UPDATE audit_log a SET actor_label = 'Deleted user'
        WHERE a.university_id = tenant AND a.actor_id = target;
    DELETE FROM users u WHERE u.id = target;
END;
$$
"""


def upgrade() -> None:
    op.create_table(
        "deletion_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "university_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("universities.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        # Not a foreign key: the user row is gone once the request is carried out.
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("role", sa.String(40), nullable=False),
        sa.Column("documents_deleted", sa.Integer(), nullable=False),
        sa.Column("files_deleted", sa.Integer(), nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=False),
        # completed_at plus the backup retention: no backup holds the data after this time.
        sa.Column("backups_clear_by", sa.DateTime(timezone=True), nullable=False),
    )
    op.execute("ALTER TABLE deletion_requests ENABLE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY tenant_isolation ON deletion_requests USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})"
    )
    op.execute("GRANT SELECT, INSERT ON deletion_requests TO eqms_app")

    op.execute(ERASE_USER)
    op.execute("REVOKE ALL ON FUNCTION erase_user(uuid) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION erase_user(uuid) TO eqms_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION erase_user(uuid)")
    op.drop_table("deletion_requests")
