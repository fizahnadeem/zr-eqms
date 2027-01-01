"""Evidence codes are never given twice (phase 11 QA pass, bug #1).

Codes were the highest existing EV number plus one, so deleting the newest record freed its code and the next
upload took it: an approved self-study citing the deleted record then pointed at the new one without anyone
knowing. evidence_code_counters keeps, per university, the highest number ever given; the next code is one more
than the higher of that and the highest code still in use. Filled from the codes in use today (numbers already
freed by a deletion before this migration cannot be known).

Revision ID: 0024
Revises: 0023
Create Date: 2027-01-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0024"
down_revision: str | None = "0023"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TENANT_MATCH = "university_id = NULLIF(current_setting('app.university_id', true), '')::uuid"


def upgrade() -> None:
    op.create_table(
        "evidence_code_counters",
        sa.Column(
            "university_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("universities.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("last_number", sa.Integer, nullable=False),
        sa.CheckConstraint("last_number >= 0", name="ck_evidence_code_counters_last_number"),
    )
    op.execute(
        """
        INSERT INTO evidence_code_counters (university_id, last_number)
        SELECT university_id, MAX(substring(code FROM '^EV-([0-9]+)$')::int)
        FROM documents WHERE code ~ '^EV-[0-9]+$' GROUP BY university_id
        """
    )
    op.execute("GRANT SELECT, INSERT, UPDATE ON evidence_code_counters TO eqms_app")
    op.execute("ALTER TABLE evidence_code_counters ENABLE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY tenant_isolation ON evidence_code_counters USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})"
    )


def downgrade() -> None:
    op.drop_table("evidence_code_counters")
