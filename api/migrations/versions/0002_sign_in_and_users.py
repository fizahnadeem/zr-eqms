"""Sign-in and users (phase 3): users, login_tokens, user_sessions, university access, the eqms_auth role's grants.

eqms_auth (created by deploy/vm/postgres/init-roles.sh) runs sign-in and session checks. It is the only role
that can read login_tokens and user_sessions, or look up users across universities. University-scoped code
(eqms_app) sees only its own university's users through row-level security.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
ROLES = "'qaDirector', 'dean', 'programCoordinator', 'faculty', 'externalReviewer', 'universityAdmin'"


def _ts(name: str, *, nullable: bool = True) -> sa.Column[object]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _pk() -> sa.Column[object]:
    return sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()"))


def _created() -> sa.Column[object]:
    return sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def _user_fk(*, index: bool = False) -> sa.Column[object]:
    return sa.Column(
        "user_id",
        postgresql.UUID(as_uuid=True),
        sa.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=index,
    )


def upgrade() -> None:
    op.add_column("universities", sa.Column("status", sa.String(20), nullable=False, server_default="active"))
    op.add_column("universities", _ts("access_expires_at"))
    op.create_check_constraint("status", "universities", "status IN ('active', 'suspended')")

    op.create_table(
        "users",
        _pk(),
        sa.Column(
            "university_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("universities.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("email", sa.String(320), nullable=False, unique=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("role", sa.String(40), nullable=False),
        sa.Column("program", sa.String(200)),
        sa.Column("status", sa.String(20), nullable=False, server_default="invited"),
        _ts("access_expires_at"),
        _ts("last_login_at"),
        _created(),
        sa.CheckConstraint(f"role IN ({ROLES})", name="role"),
        sa.CheckConstraint("status IN ('invited', 'active', 'suspended')", name="status"),
        sa.CheckConstraint("email = lower(email)", name="email_lower"),
    )
    op.create_table(
        "login_tokens",
        _pk(),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        _user_fk(),
        _ts("expires_at", nullable=False),
        _ts("used_at"),
        _created(),
    )
    op.create_table(
        "user_sessions",
        _pk(),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("csrf_hash", sa.String(64), nullable=False),
        _user_fk(index=True),
        _ts("last_seen_at", nullable=False),
        _ts("expires_at", nullable=False),
        _ts("revoked_at"),
        _created(),
    )

    # Platform events (no university) are allowed; tenant sessions never match a null university.
    op.alter_column("audit_log", "university_id", nullable=True)

    op.execute("GRANT SELECT, INSERT, UPDATE ON users TO eqms_app")
    op.execute("GRANT SELECT ON universities TO eqms_auth")
    op.execute("GRANT SELECT, UPDATE ON users TO eqms_auth")
    op.execute("GRANT SELECT, INSERT, UPDATE ON login_tokens, user_sessions TO eqms_auth")
    op.execute("GRANT INSERT ON audit_log TO eqms_auth")
    op.execute("GRANT USAGE ON SCHEMA public TO eqms_auth")

    op.execute("ALTER TABLE users ENABLE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY tenant_isolation ON users USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")
    # Sign-in must find a user by email or session before any university is known.
    op.execute("CREATE POLICY auth_lookup ON users TO eqms_auth USING (true) WITH CHECK (true)")
    op.execute("CREATE POLICY auth_writes ON audit_log FOR INSERT TO eqms_auth WITH CHECK (true)")


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS auth_writes ON audit_log")
    op.drop_table("user_sessions")
    op.drop_table("login_tokens")
    op.drop_table("users")
    op.alter_column("audit_log", "university_id", nullable=False)
    op.drop_constraint("ck_universities_status", "universities")
    op.drop_column("universities", "access_expires_at")
    op.drop_column("universities", "status")
