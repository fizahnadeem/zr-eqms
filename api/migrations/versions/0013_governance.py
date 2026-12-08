"""Governance and vendors (phase 10, GOV-1).

committees with committee_members; meetings with their minutes (draft, then approved and final) and
meeting_actions; policies with policy_versions (draft, approved, superseded; a summary and an optional evidence
code, never the full text); decisions; vendors; transparency_settings (one row per university: whether its public
/transparency/{slug} page is on, and the contact shown there). Every table is a tenant table with row-level
security; children reference parents by (university_id, id). Review and expiry states are computed by the API
(app/core/windows.py) and stored nowhere.

Approved minutes are final for the app role: the API refuses changes, and corrections go in the next meeting's
minutes. The operator can reopen them in the database, as with course files.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
TABLES = (
    "committees",
    "committee_members",
    "meetings",
    "meeting_actions",
    "policies",
    "policy_versions",
    "decisions",
    "vendors",
    "transparency_settings",
)
UUID = postgresql.UUID(as_uuid=True)


def _pk() -> sa.Column[object]:
    return sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()"))


def _university() -> sa.Column[object]:
    return sa.Column(
        "university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False, index=True
    )


def _ref(column: str, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(column, UUID, nullable=nullable, index=True)


def _same_university(column: str, parent: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["university_id", column],
        [f"{parent}.university_id", f"{parent}.id"],
        ondelete="CASCADE",
        name=f"fk_{column}_same_university",
    )


def _tenant_id(table: str) -> sa.UniqueConstraint:
    return sa.UniqueConstraint("university_id", "id", name=f"uq_{table}_tenant_id")


def _user(column: str) -> sa.Column[object]:
    return sa.Column(column, UUID, sa.ForeignKey("users.id", ondelete="SET NULL"))


def _label(column: str, nullable: bool = True) -> sa.Column[object]:
    return sa.Column(column, sa.String(200), nullable=nullable)


def _at(column: str, nullable: bool = True) -> sa.Column[object]:
    return sa.Column(column, sa.DateTime(timezone=True), nullable=nullable)


def _created() -> sa.Column[object]:
    return sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def _one_of(column: str, values: tuple[str, ...]) -> sa.CheckConstraint:
    allowed = ", ".join(f"'{value}'" for value in values)
    return sa.CheckConstraint(f"{column} IN ({allowed})", name=column)


def _published() -> list[sa.Column[object]]:
    return [
        sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.false()),
        _user("published_by"),
        _label("published_by_label"),
        _at("published_at"),
    ]


def upgrade() -> None:
    op.create_table(
        "committees",
        _pk(),
        _university(),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("purpose", sa.String(1000), nullable=False, server_default=""),
        sa.Column("cadence", sa.String(10), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="active"),
        sa.Column("chair_title", sa.String(100), nullable=False, server_default=""),
        *_published(),
        _created(),
        _tenant_id("committees"),
        _one_of("cadence", ("monthly", "quarterly", "annual")),
        _one_of("status", ("active", "dormant")),
    )
    op.create_index("uq_committees_name", "committees", ["university_id", sa.text("lower(name)")], unique=True)
    op.create_table(
        "committee_members",
        _pk(),
        _university(),
        _ref("committee_id"),
        _user("user_id"),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("member_role", sa.String(10), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        _created(),
        _same_university("committee_id", "committees"),
        _one_of("member_role", ("chair", "secretary", "member", "observer")),
    )
    op.create_table(
        "meetings",
        _pk(),
        _university(),
        _ref("committee_id"),
        sa.Column("held_on", sa.Date(), nullable=False),
        sa.Column("attendees", sa.SmallInteger(), nullable=False),
        sa.Column("minutes", sa.Text(), nullable=False, server_default=""),
        sa.Column("minutes_status", sa.String(10), nullable=False, server_default="draft"),
        _user("created_by"),
        _label("created_by_label", nullable=False),
        _created(),
        _at("updated_at", nullable=False),
        _user("approved_by"),
        _label("approved_by_label"),
        _at("approved_at"),
        _same_university("committee_id", "committees"),
        _tenant_id("meetings"),
        _one_of("minutes_status", ("draft", "approved")),
        sa.CheckConstraint("length(minutes) <= 20000", name="minutes_length"),
        sa.CheckConstraint("attendees BETWEEN 0 AND 500", name="attendees_range"),
    )
    op.create_table(
        "meeting_actions",
        _pk(),
        _university(),
        _ref("meeting_id"),
        sa.Column("description", sa.String(500), nullable=False),
        sa.Column("owner_name", sa.String(200), nullable=False),
        _user("owner_id"),
        sa.Column("due_on", sa.Date(), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="todo"),
        _user("done_by"),
        _label("done_by_label"),
        _at("done_at"),
        _created(),
        _same_university("meeting_id", "meetings"),
        _one_of("status", ("todo", "done")),
    )
    op.create_table(
        "policies",
        _pk(),
        _university(),
        sa.Column("code", sa.String(12), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("owner_name", sa.String(200), nullable=False),
        _user("owner_id"),
        sa.Column("category", sa.String(100), nullable=False, server_default=""),
        *_published(),
        _user("created_by"),
        _label("created_by_label", nullable=False),
        _created(),
        _tenant_id("policies"),
        sa.UniqueConstraint("university_id", "code", name="uq_policies_code"),
    )
    op.create_table(
        "policy_versions",
        _pk(),
        _university(),
        _ref("policy_id"),
        sa.Column("version", sa.String(20), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False, server_default=""),
        sa.Column("evidence_code", sa.String(20)),
        sa.Column("review_due", sa.Date(), nullable=False),
        sa.Column("status", sa.String(12), nullable=False, server_default="draft"),
        _user("drafted_by"),
        _label("drafted_by_label", nullable=False),
        _created(),
        _user("approved_by"),
        _label("approved_by_label"),
        _at("approved_at"),
        _same_university("policy_id", "policies"),
        sa.UniqueConstraint("policy_id", "version", name="uq_policy_versions_version"),
        _one_of("status", ("draft", "approved", "superseded")),
        sa.CheckConstraint("length(summary) <= 2000", name="summary_length"),
    )
    # At most one draft and one approved (in force) version per policy.
    op.create_index(
        "uq_policy_versions_one_draft",
        "policy_versions",
        ["policy_id"],
        unique=True,
        postgresql_where=sa.text("status = 'draft'"),
    )
    op.create_index(
        "uq_policy_versions_one_approved",
        "policy_versions",
        ["policy_id"],
        unique=True,
        postgresql_where=sa.text("status = 'approved'"),
    )
    op.create_table(
        "decisions",
        _pk(),
        _university(),
        sa.Column("code", sa.String(12), nullable=False),
        _ref("committee_id"),
        _ref("meeting_id", nullable=True),
        sa.Column("decided_on", sa.Date(), nullable=False),
        sa.Column("summary", sa.String(1000), nullable=False),
        sa.Column("rationale", sa.String(2000), nullable=False, server_default=""),
        _user("recorded_by"),
        _label("recorded_by_label", nullable=False),
        _created(),
        _at("updated_at", nullable=False),
        _same_university("committee_id", "committees"),
        # Deleting a draft meeting clears its decisions' link first (services/governance.py); they stay.
        sa.ForeignKeyConstraint(
            ["university_id", "meeting_id"],
            ["meetings.university_id", "meetings.id"],
            name="fk_meeting_id_same_university",
        ),
        sa.UniqueConstraint("university_id", "code", name="uq_decisions_code"),
    )
    op.create_table(
        "vendors",
        _pk(),
        _university(),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("service", sa.String(200), nullable=False),
        sa.Column("owner_name", sa.String(200), nullable=False),
        _user("owner_id"),
        sa.Column("risk", sa.String(10), nullable=False),
        sa.Column("due_diligence", sa.String(10), nullable=False, server_default="pending"),
        sa.Column("due_diligence_on", sa.Date()),
        sa.Column("contract_end", sa.Date()),
        sa.Column("next_review", sa.Date(), nullable=False),
        sa.Column("notes", sa.String(2000), nullable=False, server_default=""),
        _created(),
        _at("updated_at", nullable=False),
        _one_of("risk", ("low", "medium", "high")),
        _one_of("due_diligence", ("pending", "complete")),
        sa.CheckConstraint("due_diligence = 'pending' OR due_diligence_on IS NOT NULL", name="due_diligence_dated"),
    )
    op.create_index("uq_vendors_name", "vendors", ["university_id", sa.text("lower(name)")], unique=True)
    op.create_table(
        "transparency_settings",
        _pk(),
        _university(),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("contact", sa.String(320)),
        _user("updated_by"),
        _label("updated_by_label", nullable=False),
        _at("updated_at", nullable=False),
        sa.UniqueConstraint("university_id", name="uq_transparency_settings_university"),
        sa.CheckConstraint("NOT enabled OR contact IS NOT NULL", name="contact_when_enabled"),
    )

    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {', '.join(TABLES)} TO eqms_app")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
