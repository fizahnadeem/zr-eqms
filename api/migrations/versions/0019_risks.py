"""Risk register (RSK-1, phase 11, slice 7).

* risks: one row per risk, code R-001 per university, likelihood and impact 1 to 5 (the score is their product,
  computed when read), an owner account (the typed owner_name stays as the shown label), mitigation, status and the
  next review date.
* risk_findings: links a risk to findings of the quality loop. Both sides belong to the same university; a link goes
  with either side.

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-11
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0019"
down_revision: str | None = "0018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
UUID = postgresql.UUID(as_uuid=True)
TABLES = ("risks", "risk_findings")


def _university() -> sa.Column[object]:
    return sa.Column(
        "university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False, index=True
    )


def upgrade() -> None:
    op.create_table(
        "risks",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        _university(),
        sa.Column("code", sa.String(10), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("description", sa.String(4000), nullable=False, server_default=""),
        sa.Column("category", sa.String(20), nullable=False),
        sa.Column("likelihood", sa.SmallInteger(), nullable=False),
        sa.Column("impact", sa.SmallInteger(), nullable=False),
        sa.Column("owner_name", sa.String(200), nullable=False),
        sa.Column("owner_id", UUID, nullable=True, index=True),
        sa.Column("mitigation", sa.String(4000), nullable=False, server_default=""),
        sa.Column("status", sa.String(12), nullable=False, server_default="open"),
        sa.Column("review_on", sa.Date(), nullable=True),
        sa.Column("created_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_by_label", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("university_id", "code", name="uq_risks_code"),
        sa.UniqueConstraint("university_id", "id", name="uq_risks_tenant_id"),
        sa.CheckConstraint(
            "category IN ('academic', 'compliance', 'operational', 'financial', 'reputational', 'strategic')",
            name="ck_risks_category",
        ),
        sa.CheckConstraint("likelihood BETWEEN 1 AND 5", name="ck_risks_likelihood"),
        sa.CheckConstraint("impact BETWEEN 1 AND 5", name="ck_risks_impact"),
        sa.CheckConstraint("status IN ('open', 'mitigating', 'accepted', 'closed')", name="ck_risks_status"),
    )
    op.execute(
        "ALTER TABLE risks ADD CONSTRAINT fk_risks_owner_id_same_university "
        "FOREIGN KEY (university_id, owner_id) REFERENCES users (university_id, id) ON DELETE SET NULL (owner_id)"
    )
    op.create_table(
        "risk_findings",
        _university(),
        sa.Column("risk_id", UUID, nullable=False),
        sa.Column("finding_id", UUID, nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("risk_id", "finding_id", name="pk_risk_findings"),
        sa.ForeignKeyConstraint(
            ["university_id", "risk_id"],
            ["risks.university_id", "risks.id"],
            ondelete="CASCADE",
            name="fk_risk_id_same_university",
        ),
        sa.ForeignKeyConstraint(
            ["university_id", "finding_id"],
            ["findings.university_id", "findings.id"],
            ondelete="CASCADE",
            name="fk_finding_id_same_university",
        ),
    )
    # A closed risk stays as the record: the app may not delete risks, only unlink findings.
    op.execute("GRANT SELECT, INSERT, UPDATE ON risks TO eqms_app")
    op.execute("GRANT SELECT, INSERT, DELETE ON risk_findings TO eqms_app")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")


def downgrade() -> None:
    op.drop_table("risk_findings")
    op.drop_table("risks")
