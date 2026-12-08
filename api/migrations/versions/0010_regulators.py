"""Regulators by region (phase 10, REG-1) and the Super Admin's own sign-in.

The catalogue is shared by every university and kept by the zircomium Super Admin: regulators (a region and a
body, for example Pakistan HEC), their rule documents (files, one row per edition) and their framework versions
(framework_templates with criterion_templates, the ACC-1 import format). It carries no university_id.

university_regulators allocates regulators to a university (one primary, optional extras). A university uses a
framework by having a template activated: the template is copied into its own frameworks and criteria rows (so
row-level security, embeddings, reviews and self-study work as before), linked by frameworks.template_id.
frameworks.active and criteria.active say whether the copy is in use; a restrictive policy hides inactive rows
from every role except a Super Admin session, so a framework the university was not given cannot be read or used
through any route, and its earlier reviews come back if it is activated again.

Super Admin requests run as eqms_app with app.platform = 'on' (services/platform.py sets it only after a Super
Admin session was verified). The catalogue's policies let a university read only its allocated regulators.
platform_admins, platform_login_tokens and platform_sessions belong to sign-in (eqms_auth); admins are added by
the operator (app.cli add-platform-admin), with a TOTP secret for the second factor.

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TENANT = "NULLIF(current_setting('app.university_id', true), '')::uuid"
PLATFORM_ON = "current_setting('app.platform', true) = 'on'"
# Constant SQL fragments only, never input.
ALLOCATED = f"regulator_id IN (SELECT regulator_id FROM university_regulators WHERE university_id = {TENANT})"  # noqa: S608
CATALOGUE = ("regulators", "regulator_documents", "framework_templates", "criterion_templates")


def _id() -> sa.Column:  # type: ignore[type-arg]
    return sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()"))


def _created() -> sa.Column:  # type: ignore[type-arg]
    return sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def upgrade() -> None:
    op.create_table(
        "regulators",
        _id(),
        sa.Column("code", sa.String(40), nullable=False, unique=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("region", sa.String(100), nullable=False),
        sa.Column("scope", sa.String(200), nullable=False, server_default=""),
        sa.Column("website", sa.String(300), nullable=False, server_default=""),
        sa.Column("notes", sa.String(2000), nullable=False, server_default=""),
        _created(),
    )
    op.create_table(
        "regulator_documents",
        _id(),
        sa.Column("regulator_id", UUID, sa.ForeignKey("regulators.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("edition", sa.String(100), nullable=False, server_default=""),
        sa.Column("language", sa.String(10), nullable=False),
        sa.Column("file_key", sa.String(200), nullable=False),
        sa.Column("file_name", sa.String(255), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("uploaded_by_label", sa.String(200), nullable=False),
        sa.Column("superseded_at", sa.DateTime(timezone=True)),
        _created(),
        sa.CheckConstraint("language IN ('en', 'ar', 'both')", name="language"),
    )
    op.create_table(
        "framework_templates",
        _id(),
        sa.Column(
            "regulator_id", UUID, sa.ForeignKey("regulators.id", ondelete="RESTRICT"), nullable=False, index=True
        ),
        sa.Column("code", sa.String(60), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("body", sa.String(200), nullable=False),
        sa.Column("version", sa.String(40), nullable=False),
        _created(),
        sa.UniqueConstraint("code", "version", name="uq_framework_templates_version"),
    )
    op.create_table(
        "criterion_templates",
        _id(),
        sa.Column(
            "template_id", UUID, sa.ForeignKey("framework_templates.id", ondelete="CASCADE"), nullable=False, index=True
        ),
        sa.Column("code", sa.String(60), nullable=False),
        sa.Column("standard", sa.String(200), nullable=False),
        sa.Column("title", sa.String(500), nullable=False),
        sa.Column("weight", sa.SmallInteger(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.UniqueConstraint("template_id", "code", name="uq_criterion_templates_code"),
    )
    op.create_table(
        "university_regulators",
        sa.Column("university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("regulator_id", UUID, sa.ForeignKey("regulators.id", ondelete="RESTRICT"), primary_key=True),
        sa.Column("is_primary", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("allocated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index(
        "uq_university_regulators_primary",
        "university_regulators",
        ["university_id"],
        unique=True,
        postgresql_where=sa.text("is_primary"),
    )

    op.add_column(
        "frameworks",
        sa.Column(
            "template_id", UUID, sa.ForeignKey("framework_templates.id", ondelete="SET NULL"), nullable=True, index=True
        ),
    )
    op.add_column("frameworks", sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("criteria", sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()))

    op.create_table(
        "platform_admins",
        _id(),
        sa.Column("email", sa.String(320), nullable=False, unique=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("totp_secret", sa.String(64), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="active"),
        sa.Column("last_login_at", sa.DateTime(timezone=True)),
        # The last TOTP time step used, so one code cannot sign in twice.
        sa.Column("last_totp_step", sa.BigInteger()),
        _created(),
        sa.CheckConstraint("status IN ('active', 'suspended')", name="status"),
    )
    op.create_table(
        "platform_login_tokens",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("admin_id", UUID, sa.ForeignKey("platform_admins.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True)),
        _created(),
    )
    op.create_table(
        "platform_sessions",
        _id(),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("csrf_hash", sa.String(64), nullable=False),
        sa.Column("admin_id", UUID, sa.ForeignKey("platform_admins.id", ondelete="CASCADE"), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        _created(),
    )

    # Grants. The catalogue and allocations are written only in Super Admin sessions (policies below).
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON {', '.join(CATALOGUE)} TO eqms_app")
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON university_regulators TO eqms_app")
    op.execute("GRANT UPDATE (active) ON frameworks, criteria TO eqms_app")
    op.execute("GRANT INSERT (name, slug) ON universities TO eqms_app")
    op.execute("GRANT SELECT, UPDATE (last_login_at, last_totp_step) ON platform_admins TO eqms_auth")
    op.execute("GRANT SELECT, INSERT, UPDATE ON platform_login_tokens, platform_sessions TO eqms_auth")

    for table in (*CATALOGUE, "university_regulators"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY platform_all ON {table} USING ({PLATFORM_ON}) WITH CHECK ({PLATFORM_ON})")
    op.execute(f"CREATE POLICY tenant_reads ON university_regulators FOR SELECT USING (university_id = {TENANT})")
    op.execute(
        "CREATE POLICY allocated_reads ON regulators FOR SELECT USING (id IN "  # noqa: S608
        f"(SELECT regulator_id FROM university_regulators WHERE university_id = {TENANT}))"
    )
    op.execute(f"CREATE POLICY allocated_reads ON regulator_documents FOR SELECT USING ({ALLOCATED})")
    op.execute(f"CREATE POLICY allocated_reads ON framework_templates FOR SELECT USING ({ALLOCATED})")
    op.execute(
        "CREATE POLICY allocated_reads ON criterion_templates FOR SELECT "
        "USING (template_id IN (SELECT id FROM framework_templates))"
    )
    # A framework copy the university does not use is invisible to it (and to the worker); a Super Admin sees it.
    for table in ("frameworks", "criteria"):
        op.execute(f"CREATE POLICY in_use ON {table} AS RESTRICTIVE USING (active OR {PLATFORM_ON})")
    # Super Admin sessions act on one university at a time with app.university_id set, so the tenant policies cover
    # the copies, activation and the first administrator. They also write audit entries: for a university (its
    # administrators see them) or for the catalogue (university_id null,
    # visible only in the console).
    op.execute(f"CREATE POLICY platform_writes ON audit_log FOR INSERT TO eqms_app WITH CHECK ({PLATFORM_ON})")
    op.execute(
        "CREATE POLICY platform_reads ON audit_log FOR SELECT TO eqms_app "
        f"USING ({PLATFORM_ON} AND university_id IS NULL)"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS platform_reads ON audit_log")
    op.execute("DROP POLICY IF EXISTS platform_writes ON audit_log")
    for table in ("frameworks", "criteria"):
        op.execute(f"DROP POLICY IF EXISTS in_use ON {table}")
    op.execute("REVOKE INSERT (name, slug) ON universities FROM eqms_app")
    op.execute("REVOKE UPDATE (active) ON frameworks, criteria FROM eqms_app")
    for table in ("platform_sessions", "platform_login_tokens", "platform_admins"):
        op.drop_table(table)
    op.drop_column("criteria", "active")
    op.drop_column("frameworks", "active")
    op.drop_column("frameworks", "template_id")
    for table in ("university_regulators", "criterion_templates", "framework_templates", "regulator_documents"):
        op.drop_table(table)
    op.drop_table("regulators")
