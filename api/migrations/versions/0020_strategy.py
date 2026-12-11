"""Strategy (GOV-1, the strategy part; phase 11, slice 7).

* strategic_goals: the university's strategic goals, code G-01 per university, with an owner (account or typed
  label), the plan period and a status. Progress is not stored: it is how many linked KPIs are on target now.
* strategic_goal_kpis: links a goal to the KPIs that measure it. Both sides belong to the same university; a link
  goes with either side.

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-11
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0020"
down_revision: str | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"
UUID = postgresql.UUID(as_uuid=True)
TABLES = ("strategic_goals", "strategic_goal_kpis")


def _university() -> sa.Column[object]:
    return sa.Column(
        "university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False, index=True
    )


def upgrade() -> None:
    op.create_table(
        "strategic_goals",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        _university(),
        sa.Column("code", sa.String(10), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("description", sa.String(4000), nullable=False, server_default=""),
        sa.Column("owner_name", sa.String(200), nullable=False),
        sa.Column("owner_id", UUID, nullable=True, index=True),
        sa.Column("starts_on", sa.Date(), nullable=True),
        sa.Column("ends_on", sa.Date(), nullable=True),
        sa.Column("status", sa.String(10), nullable=False, server_default="active"),
        sa.Column("created_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_by_label", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("university_id", "code", name="uq_strategic_goals_code"),
        sa.UniqueConstraint("university_id", "id", name="uq_strategic_goals_tenant_id"),
        sa.CheckConstraint("status IN ('active', 'achieved', 'dropped')", name="ck_strategic_goals_status"),
        sa.CheckConstraint(
            "starts_on IS NULL OR ends_on IS NULL OR ends_on > starts_on", name="ck_strategic_goals_period"
        ),
    )
    op.execute(
        "ALTER TABLE strategic_goals ADD CONSTRAINT fk_strategic_goals_owner_id_same_university "
        "FOREIGN KEY (university_id, owner_id) REFERENCES users (university_id, id) ON DELETE SET NULL (owner_id)"
    )
    op.create_table(
        "strategic_goal_kpis",
        _university(),
        sa.Column("goal_id", UUID, nullable=False),
        sa.Column("kpi_id", UUID, nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("goal_id", "kpi_id", name="pk_strategic_goal_kpis"),
        sa.ForeignKeyConstraint(
            ["university_id", "goal_id"],
            ["strategic_goals.university_id", "strategic_goals.id"],
            ondelete="CASCADE",
            name="fk_goal_id_same_university",
        ),
        sa.ForeignKeyConstraint(
            ["university_id", "kpi_id"],
            ["kpis.university_id", "kpis.id"],
            ondelete="CASCADE",
            name="fk_kpi_id_same_university",
        ),
    )
    # Goals are part of the record: achieved or dropped, never deleted by the app. Links can be removed.
    op.execute("GRANT SELECT, INSERT, UPDATE ON strategic_goals TO eqms_app")
    op.execute("GRANT SELECT, INSERT, DELETE ON strategic_goal_kpis TO eqms_app")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})")


def downgrade() -> None:
    op.drop_table("strategic_goal_kpis")
    op.drop_table("strategic_goals")
