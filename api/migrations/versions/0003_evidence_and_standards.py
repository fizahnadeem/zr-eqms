"""Evidence and standards (phase 4): frameworks, criteria, documents, versions, text chunks, evidence links.

Every table is a tenant table with row-level security. Child rows reference their parent by
(university_id, id), so the database itself refuses a link between two universities' rows: a foreign key
check bypasses row-level security, and the composite key closes that gap.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
TABLES = ("frameworks", "criteria", "documents", "document_versions", "chunks", "evidence_links")
EVIDENCE_TYPES = "'policy', 'minutes', 'survey', 'syllabus', 'courseReport', 'dataset', 'certificate', 'other'"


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


def _created() -> sa.Column[object]:
    return sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def _ref(column: str) -> sa.Column[object]:
    return sa.Column(column, postgresql.UUID(as_uuid=True), nullable=False, index=True)


def _same_university(column: str, parent: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["university_id", column],
        [f"{parent}.university_id", f"{parent}.id"],
        ondelete="CASCADE",
        name=f"fk_{column}_same_university",
    )


def _user(column: str) -> sa.Column[object]:
    return sa.Column(column, postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"))


def upgrade() -> None:
    op.create_table(
        "frameworks",
        _pk(),
        _university(),
        sa.Column("code", sa.String(60), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("body", sa.String(200), nullable=False),
        sa.Column("version", sa.String(40), nullable=False),
        _user("imported_by"),
        _created(),
        sa.UniqueConstraint("university_id", "code", "version", name="uq_frameworks_version"),
        sa.UniqueConstraint("university_id", "id", name="uq_frameworks_tenant_id"),
    )
    op.create_table(
        "criteria",
        _pk(),
        _university(),
        _ref("framework_id"),
        sa.Column("code", sa.String(60), nullable=False),
        sa.Column("standard", sa.String(200), nullable=False),
        sa.Column("title", sa.String(500), nullable=False),
        sa.Column("weight", sa.SmallInteger(), nullable=False, server_default=sa.text("1")),
        sa.Column("position", sa.Integer(), nullable=False),
        _same_university("framework_id", "frameworks"),
        sa.UniqueConstraint("framework_id", "code", name="uq_criteria_code"),
        sa.UniqueConstraint("university_id", "id", name="uq_criteria_tenant_id"),
        sa.CheckConstraint("weight BETWEEN 0 AND 100", name="weight"),
    )
    op.create_table(
        "documents",
        _pk(),
        _university(),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("type", sa.String(30), nullable=False),
        sa.Column("program", sa.String(200), nullable=False),
        sa.Column("owner_name", sa.String(200), nullable=False),
        sa.Column("expires_on", sa.Date()),
        _user("created_by"),
        _created(),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("university_id", "code", name="uq_documents_code"),
        sa.UniqueConstraint("university_id", "id", name="uq_documents_tenant_id"),
        sa.CheckConstraint(f"type IN ({EVIDENCE_TYPES})", name="type"),
    )
    op.create_table(
        "document_versions",
        _pk(),
        _university(),
        _ref("document_id"),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("file_name", sa.String(255), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        # Random path under the files volume; never derived from the uploaded name.
        sa.Column("storage_key", sa.String(200), nullable=False, unique=True),
        _user("uploaded_by"),
        sa.Column("uploaded_by_label", sa.String(200), nullable=False),
        sa.Column("note", sa.String(500), nullable=False, server_default=""),
        sa.Column("status", sa.String(20), nullable=False, server_default="queued"),
        sa.Column("error_code", sa.String(60)),
        sa.Column("language", sa.String(10)),
        sa.Column("scanned", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("page_count", sa.Integer()),
        sa.Column("char_count", sa.Integer()),
        sa.Column("redaction_count", sa.Integer()),
        sa.Column("processed_at", sa.DateTime(timezone=True)),
        _created(),
        _same_university("document_id", "documents"),
        sa.UniqueConstraint("document_id", "version", name="uq_document_versions_number"),
        sa.UniqueConstraint("university_id", "id", name="uq_document_versions_tenant_id"),
        sa.CheckConstraint("status IN ('queued', 'processing', 'ready', 'failed')", name="status"),
        sa.CheckConstraint("kind IN ('pdf', 'docx', 'xlsx', 'jpeg', 'png', 'tiff')", name="kind"),
        sa.CheckConstraint("language IS NULL OR language IN ('en', 'ar', 'mixed')", name="language"),
    )
    op.create_table(
        "chunks",
        _pk(),
        _university(),
        _ref("version_id"),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("page", sa.Integer()),
        # Normalised text with personal identifiers already removed (worker/worker/parsing/text.py).
        sa.Column("text", sa.Text(), nullable=False),
        _created(),
        _same_university("version_id", "document_versions"),
        sa.UniqueConstraint("version_id", "ordinal", name="uq_chunks_ordinal"),
    )
    op.create_table(
        "evidence_links",
        _pk(),
        _university(),
        _ref("document_id"),
        _ref("criterion_id"),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("source", sa.String(10), nullable=False),
        sa.Column("confidence", sa.Numeric(3, 2)),
        _user("decided_by"),
        sa.Column("decided_at", sa.DateTime(timezone=True)),
        _created(),
        _same_university("document_id", "documents"),
        _same_university("criterion_id", "criteria"),
        sa.UniqueConstraint("document_id", "criterion_id", name="uq_evidence_links_pair"),
        sa.CheckConstraint("status IN ('suggested', 'accepted', 'rejected')", name="status"),
        sa.CheckConstraint("source IN ('ai', 'manual')", name="source"),
    )

    # The API manages evidence and imports frameworks; the worker reads versions and writes their text.
    op.execute("GRANT SELECT, INSERT ON frameworks, criteria TO eqms_app")
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON documents, document_versions, evidence_links TO eqms_app")
    op.execute("GRANT SELECT ON chunks TO eqms_app")
    op.execute("GRANT SELECT, UPDATE ON document_versions TO eqms_worker")
    op.execute("GRANT SELECT, INSERT, DELETE ON chunks TO eqms_worker")
    op.execute("GRANT SELECT ON documents, frameworks, criteria, evidence_links TO eqms_worker")

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
