"""Foundation: universities, jobs, llm_usage, audit_log, role grants and row-level security.

Roles (created by deploy/vm/postgres/init-roles.sh): eqms_owner runs migrations and owns every table;
eqms_app is the API; eqms_worker is the worker. Neither eqms_app nor eqms_worker owns a table, so
row-level security always applies to them.

Revision ID: 0001
Revises:
Create Date: 2026-12-03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_TABLES = ("jobs", "llm_usage", "audit_log")
# NULLIF turns an unset setting into NULL, so a session without a university sees no tenant rows.
TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"


def _uuid_pk() -> sa.Column[object]:
    return sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()"))


def _created_at() -> sa.Column[object]:
    return sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def _university_fk() -> sa.Column[object]:
    return sa.Column(
        "university_id",
        postgresql.UUID(as_uuid=True),
        sa.ForeignKey("universities.id", ondelete="CASCADE", name=None),
        nullable=False,
        index=True,
    )


def upgrade() -> None:
    # Created by the init script as superuser; repeated here so a fresh database fails loudly if it is missing.
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")

    op.create_table(
        "universities",
        _uuid_pk(),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("slug", sa.String(80), nullable=False, unique=True),
        _created_at(),
    )

    op.create_table(
        "jobs",
        _uuid_pk(),
        _university_fk(),
        sa.Column("kind", sa.String(60), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="queued"),
        sa.Column("payload", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("result", postgresql.JSONB()),
        sa.Column("attempts", sa.SmallInteger(), nullable=False, server_default=sa.text("0")),
        sa.Column("max_attempts", sa.SmallInteger(), nullable=False, server_default=sa.text("3")),
        sa.Column("run_after", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.Column("error_code", sa.String(80)),
        _created_at(),
        sa.CheckConstraint("status IN ('queued', 'running', 'done', 'failed')", name="status"),
    )
    op.create_index("ix_jobs_runnable", "jobs", ["run_after"], postgresql_where=sa.text("status = 'queued'"))

    op.create_table(
        "llm_usage",
        _uuid_pk(),
        _university_fk(),
        sa.Column("job_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("jobs.id", ondelete="SET NULL"), index=True),
        sa.Column("provider", sa.String(40), nullable=False),
        sa.Column("model", sa.String(120), nullable=False),
        sa.Column("task", sa.String(40), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=False),
        sa.Column("output_tokens", sa.Integer(), nullable=False),
        sa.Column("latency_ms", sa.Integer(), nullable=False),
        sa.Column("success", sa.Boolean(), nullable=False),
        sa.Column("error_code", sa.String(80)),
        _created_at(),
    )

    op.create_table(
        "audit_log",
        _uuid_pk(),
        _university_fk(),
        sa.Column("actor_id", postgresql.UUID(as_uuid=True)),
        sa.Column("actor_label", sa.String(120), nullable=False),
        sa.Column("action", sa.String(60), nullable=False),
        sa.Column("target_type", sa.String(60), nullable=False),
        sa.Column("target_id", sa.String(120), nullable=False),
        sa.Column("details", postgresql.JSONB()),
        _created_at(),
    )

    # Least privilege. audit_log is append-only for both service roles.
    op.execute("GRANT USAGE ON SCHEMA public TO eqms_app, eqms_worker")
    op.execute("GRANT SELECT ON universities TO eqms_app, eqms_worker")
    # The API's readiness check reports the applied revision.
    op.execute("GRANT SELECT ON alembic_version TO eqms_app")
    op.execute("GRANT SELECT, INSERT ON jobs, audit_log TO eqms_app")
    op.execute("GRANT SELECT ON llm_usage TO eqms_app")
    op.execute("GRANT SELECT, UPDATE ON jobs TO eqms_worker")
    op.execute("GRANT SELECT, INSERT ON llm_usage, audit_log TO eqms_worker")

    for table in TENANT_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")

    # The worker claims the next job across all universities, then scopes everything else to that job's university.
    op.execute("CREATE POLICY worker_claims_jobs ON jobs TO eqms_worker USING (true) WITH CHECK (true)")


def downgrade() -> None:
    for table in ("audit_log", "llm_usage", "jobs", "universities"):
        op.drop_table(table)
