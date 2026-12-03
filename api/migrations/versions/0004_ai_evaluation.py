"""AI evaluation (phase 5): embeddings, document analysis, verdicts and human reviews.

- chunks and criteria get an embedding (pgvector, 768 dimensions) and the model that made it; vectors from
  different models are never compared.
- document_versions get the AI analysis state and its structured extraction (AI-1).
- verdicts: one row per evaluation of a criterion (AI-2). A verdict quotes document text, so it is deleted with
  the document it cites (rule 3.4 deletion covers text).
- criterion_reviews: append-only human decisions (AI-3). A review outlives a deleted verdict (verdict_id is set
  to NULL), because the decision and its audit entry stand.
- The worker may queue follow-up jobs, only for the university it is working for: the old "claim any job"
  policy becomes separate SELECT and UPDATE policies, so INSERT falls under tenant isolation.

Retrieval is an exact cosine search inside one university's chunks; no approximate index yet (see
docs/features/accreditation.md).

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
STATUSES = "'met', 'partial', 'missing', 'unclear'"


def _uuid(name: str, *, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(name, postgresql.UUID(as_uuid=True), nullable=nullable)


def upgrade() -> None:
    for table in ("chunks", "criteria"):
        op.execute(f"ALTER TABLE {table} ADD COLUMN embedding vector(768), ADD COLUMN embedding_model varchar(80)")
    op.create_unique_constraint("uq_chunks_tenant_id", "chunks", ["university_id", "id"])

    op.add_column("document_versions", sa.Column("analysis_status", sa.String(20)))
    op.add_column("document_versions", sa.Column("analysis_error", sa.String(60)))
    op.add_column("document_versions", sa.Column("extraction", postgresql.JSONB()))
    op.add_column("document_versions", sa.Column("analysed_at", sa.DateTime(timezone=True)))
    op.create_check_constraint(
        "analysis_status",
        "document_versions",
        "analysis_status IS NULL OR analysis_status IN ('queued', 'running', 'done', 'failed')",
    )

    op.create_table(
        "verdicts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "university_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("universities.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        _uuid("criterion_id"),
        # After the quote check; suggested_status is what the model said.
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("suggested_status", sa.String(10), nullable=False),
        sa.Column("verified", sa.Boolean(), nullable=False),
        sa.Column("quote", sa.Text(), nullable=False, server_default=""),
        sa.Column("rationale", sa.Text(), nullable=False, server_default=""),
        sa.Column("confidence", sa.Numeric(3, 2), nullable=False),
        _uuid("document_id", nullable=True),
        _uuid("chunk_id", nullable=True),
        sa.Column("page", sa.Integer()),
        sa.Column("passages", sa.SmallInteger(), nullable=False, server_default=sa.text("0")),
        sa.Column("provider", sa.String(40), nullable=False),
        sa.Column("model", sa.String(120), nullable=False),
        _uuid("job_id", nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["university_id", "criterion_id"], ["criteria.university_id", "criteria.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["university_id", "document_id"], ["documents.university_id", "documents.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["university_id", "chunk_id"], ["chunks.university_id", "chunks.id"], ondelete="CASCADE"
        ),
        sa.UniqueConstraint("university_id", "id", name="uq_verdicts_tenant_id"),
        sa.CheckConstraint(f"status IN ({STATUSES})", name="status"),
        sa.CheckConstraint(f"suggested_status IN ({STATUSES})", name="suggested_status"),
        sa.CheckConstraint("confidence BETWEEN 0 AND 1", name="confidence"),
    )
    op.create_index("ix_verdicts_criterion_latest", "verdicts", ["criterion_id", sa.text("created_at DESC")])

    op.create_table(
        "criterion_reviews",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "university_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("universities.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        _uuid("criterion_id"),
        _uuid("verdict_id", nullable=True),
        sa.Column("decision", sa.String(10), nullable=False),
        sa.Column("final_status", sa.String(10), nullable=False),
        sa.Column("ai_status", sa.String(10)),
        sa.Column("note", sa.String(1000), nullable=False, server_default=""),
        sa.Column("reviewer_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("reviewer_label", sa.String(200), nullable=False),
        sa.Column("reviewer_role", sa.String(40), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["university_id", "criterion_id"], ["criteria.university_id", "criteria.id"], ondelete="CASCADE"
        ),
        sa.CheckConstraint("decision IN ('accepted', 'changed', 'rejected')", name="decision"),
        sa.CheckConstraint(f"final_status IN ({STATUSES})", name="final_status"),
        sa.CheckConstraint(f"ai_status IS NULL OR ai_status IN ({STATUSES})", name="ai_status"),
    )
    # Composite key with a column list: deleting the verdict clears only verdict_id (PostgreSQL 15+).
    op.execute(
        "ALTER TABLE criterion_reviews ADD CONSTRAINT fk_verdict_id_same_university "
        "FOREIGN KEY (university_id, verdict_id) REFERENCES verdicts (university_id, id) "
        "ON DELETE SET NULL (verdict_id)"
    )
    op.create_index("ix_criterion_reviews_latest", "criterion_reviews", ["criterion_id", sa.text("created_at DESC")])
    op.create_index(
        "ix_jobs_evaluate_criterion",
        "jobs",
        [sa.text("(payload->>'criterion_id')")],
        postgresql_where=sa.text("kind = 'evaluate_criterion' AND status IN ('queued', 'running')"),
    )

    # Grants. Reviews are append-only for the API; the worker writes verdicts, embeddings and AI suggestions.
    op.execute("GRANT SELECT ON verdicts TO eqms_app")
    op.execute("GRANT SELECT, INSERT ON criterion_reviews TO eqms_app")
    op.execute("GRANT SELECT, INSERT ON verdicts TO eqms_worker")
    op.execute("GRANT UPDATE (embedding, embedding_model) ON chunks, criteria TO eqms_worker")
    op.execute("GRANT INSERT ON evidence_links, jobs TO eqms_worker")

    for table in ("verdicts", "criterion_reviews"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")

    op.execute("DROP POLICY worker_claims_jobs ON jobs")
    op.execute("CREATE POLICY worker_reads_jobs ON jobs FOR SELECT TO eqms_worker USING (true)")
    op.execute("CREATE POLICY worker_settles_jobs ON jobs FOR UPDATE TO eqms_worker USING (true) WITH CHECK (true)")


def downgrade() -> None:
    op.execute("DROP POLICY worker_settles_jobs ON jobs")
    op.execute("DROP POLICY worker_reads_jobs ON jobs")
    op.execute("CREATE POLICY worker_claims_jobs ON jobs TO eqms_worker USING (true) WITH CHECK (true)")
    op.execute("REVOKE INSERT ON evidence_links, jobs FROM eqms_worker")
    op.drop_index("ix_jobs_evaluate_criterion", table_name="jobs")
    op.drop_table("criterion_reviews")
    op.drop_table("verdicts")
    for column in ("analysed_at", "extraction", "analysis_error", "analysis_status"):
        op.drop_column("document_versions", column)
    op.drop_constraint("uq_chunks_tenant_id", "chunks")
    for table in ("chunks", "criteria"):
        op.execute(f"ALTER TABLE {table} DROP COLUMN embedding, DROP COLUMN embedding_model")
