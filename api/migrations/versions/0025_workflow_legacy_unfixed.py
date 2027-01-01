"""On-behalf decisions only for course chains that never had a course (phase 11, Oscar's re-review L-2).

A QA Director decides a step of a course chain with no course on the step's behalf, because nobody scoped has it
in their scope. That was keyed on course_id being empty, which also happens when the chain's course is deleted
later (the reference is ON DELETE SET NULL). workflow_runs.legacy_unfixed marks the chains migration 0023 could not
pin to one course; only they are decided on the step's behalf. A chain whose course goes later keeps its programme
and its step roles; an administrator cancels it if nobody with the role can decide it.

Backfill: every course chain without a course today. Since 0023 every new course chain is pinned to one offering,
and 0023 is not released, so these are exactly the chains 0023 left unfixed.

Revision ID: 0025
Revises: 0024
Create Date: 2027-01-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0025"
down_revision: str | None = "0024"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("workflow_runs", sa.Column("legacy_unfixed", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.execute("UPDATE workflow_runs SET legacy_unfixed = true WHERE target_type = 'course' AND course_id IS NULL")


def downgrade() -> None:
    op.drop_column("workflow_runs", "legacy_unfixed")
