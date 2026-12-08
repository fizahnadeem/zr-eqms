"""Single sign-on with the university's identity provider (phase 10, AUTH-3).

sso_configs: one OpenID Connect set-up per university, written only in Super Admin sessions (platform_all). The
university's own sessions read it without the client secret: eqms_app has no SELECT on client_secret_enc at all
(column grants), and the console never shows it again. The sign-in role (eqms_auth) reads everything, because it
exchanges codes for tokens, and records the last successful sign-in.

sso_domains: the email domains that start single sign-on, unique across universities, so a domain always leads to
exactly one university. sso_logins: one row per started sign-in, holding hashes of the state, the nonce and the
browser cookie plus the PKCE verifier, used once and kept 10 minutes; only eqms_auth reaches it.

users.sso_subject is the provider's stable id for the person, set on their first SSO sign-in (with a verified
email) and cleared only by an administrator. user_sessions.method says how a session was opened.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-08
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TENANT = "NULLIF(current_setting('app.university_id', true), '')::uuid"
PLATFORM_ON = "current_setting('app.platform', true) = 'on'"
READABLE = (
    "id, university_id, provider, tenant, hosted_domain, issuer, client_id, secret_set_at, secret_expires_on, "
    "secret_reminded_days, endpoints, mode, last_success_at, updated_by_label, updated_at, created_at"
)


def upgrade() -> None:
    op.create_table(
        "sso_configs",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False, unique=True
        ),
        sa.Column("provider", sa.String(10), nullable=False),
        sa.Column("tenant", sa.String(36)),
        sa.Column("hosted_domain", sa.String(253)),
        sa.Column("issuer", sa.String(500), nullable=False),
        sa.Column("client_id", sa.String(255), nullable=False),
        sa.Column("client_secret_enc", sa.String(1000)),
        sa.Column("secret_set_at", sa.DateTime(timezone=True)),
        sa.Column("secret_expires_on", sa.Date()),
        sa.Column("secret_reminded_days", sa.SmallInteger()),
        sa.Column("endpoints", postgresql.JSONB(), nullable=False),
        sa.Column("mode", sa.String(10), nullable=False, server_default="off"),
        sa.Column("last_success_at", sa.DateTime(timezone=True)),
        sa.Column("updated_by_label", sa.String(200), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("provider IN ('entra', 'google', 'oidc')", name="provider"),
        sa.CheckConstraint("mode IN ('off', 'optional', 'required')", name="mode"),
        sa.CheckConstraint("provider <> 'entra' OR tenant IS NOT NULL", name="entra_tenant"),
        sa.CheckConstraint("provider <> 'google' OR hosted_domain IS NOT NULL", name="google_domain"),
        sa.CheckConstraint("mode = 'off' OR client_secret_enc IS NOT NULL", name="secret_when_on"),
        sa.CheckConstraint("client_secret_enc IS NULL OR client_secret_enc LIKE 'enc1:%'", name="secret_encrypted"),
    )
    op.execute(f"GRANT SELECT ({READABLE}) ON sso_configs TO eqms_app")
    op.execute("GRANT INSERT, UPDATE, DELETE ON sso_configs TO eqms_app")
    op.execute("GRANT SELECT, UPDATE (last_success_at) ON sso_configs TO eqms_auth")
    op.execute("ALTER TABLE sso_configs ENABLE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY platform_all ON sso_configs TO eqms_app USING ({PLATFORM_ON}) WITH CHECK ({PLATFORM_ON})"
    )
    op.execute(f"CREATE POLICY tenant_reads ON sso_configs FOR SELECT TO eqms_app USING (university_id = {TENANT})")
    op.execute("CREATE POLICY auth_sign_in ON sso_configs TO eqms_auth USING (true) WITH CHECK (true)")

    op.create_table(
        "sso_domains",
        sa.Column("domain", sa.String(253), primary_key=True),
        sa.Column("university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False),
        sa.CheckConstraint("domain = lower(domain)", name="lower"),
    )
    op.create_index("ix_sso_domains_university_id", "sso_domains", ["university_id"])
    op.execute("GRANT SELECT, INSERT, DELETE ON sso_domains TO eqms_app")
    op.execute("GRANT SELECT ON sso_domains TO eqms_auth")
    op.execute("ALTER TABLE sso_domains ENABLE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY platform_all ON sso_domains TO eqms_app USING ({PLATFORM_ON}) WITH CHECK ({PLATFORM_ON})"
    )
    op.execute(f"CREATE POLICY tenant_reads ON sso_domains FOR SELECT TO eqms_app USING (university_id = {TENANT})")
    op.execute("CREATE POLICY auth_sign_in ON sso_domains FOR SELECT TO eqms_auth USING (true)")

    op.create_table(
        "sso_logins",
        sa.Column("state_hash", sa.String(64), primary_key=True),
        sa.Column("browser_hash", sa.String(64), nullable=False),
        sa.Column("nonce_hash", sa.String(64), nullable=False),
        sa.Column("verifier", sa.String(128), nullable=False),
        sa.Column("university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_sso_logins_expires_at", "sso_logins", ["expires_at"])
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON sso_logins TO eqms_auth")

    op.add_column("users", sa.Column("sso_subject", sa.String(255)))
    op.create_index(
        "uq_users_sso_subject",
        "users",
        ["university_id", "sso_subject"],
        unique=True,
        postgresql_where=sa.text("sso_subject IS NOT NULL"),
    )
    op.add_column("user_sessions", sa.Column("method", sa.String(10), nullable=False, server_default="link"))
    op.create_check_constraint(op.f("ck_user_sessions_method"), "user_sessions", "method IN ('link', 'sso')")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_user_sessions_method"), "user_sessions", type_="check")
    op.drop_column("user_sessions", "method")
    op.drop_index("uq_users_sso_subject", table_name="users")
    op.drop_column("users", "sso_subject")
    op.drop_table("sso_logins")
    op.drop_table("sso_domains")
    op.drop_table("sso_configs")
