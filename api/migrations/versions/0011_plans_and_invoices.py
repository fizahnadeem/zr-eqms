"""Plans and invoices (phase 10, COM-1).

universities.plan is one of basic, pro, enterprise (features in app/core/plans.py); plan_renews_on is shown to the
university. Only a Super Admin session may change them, through set_university_plan(), a SECURITY DEFINER function
that checks app.platform. Existing universities move to enterprise so nothing they use disappears; new ones start
on the plan chosen in the console.

invoices are records the Super Admin writes and emails (no online payment). A university reads its own invoices
once sent (drafts stay in the console); only Super Admin sessions write them. Numbers come from a sequence.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TENANT = "NULLIF(current_setting('app.university_id', true), '')::uuid"
PLATFORM_ON = "current_setting('app.platform', true) = 'on'"
CURRENCIES = ("USD", "PKR", "SAR", "AED", "GBP", "QAR", "OMR", "EUR")


def upgrade() -> None:
    op.add_column("universities", sa.Column("plan", sa.String(20), nullable=False, server_default="enterprise"))
    op.alter_column("universities", "plan", server_default="basic")
    op.create_check_constraint(op.f("ck_universities_plan"), "universities", "plan IN ('basic', 'pro', 'enterprise')")
    op.add_column("universities", sa.Column("plan_renews_on", sa.Date()))

    op.execute(
        """
        CREATE FUNCTION set_university_plan(target uuid, new_plan text, renews date)
        RETURNS void
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
        BEGIN
            IF NOT coalesce(current_setting('app.platform', true) = 'on', false) THEN
                RAISE EXCEPTION 'set_university_plan needs a Super Admin session' USING ERRCODE = '42501';
            END IF;
            UPDATE universities SET plan = new_plan, plan_renews_on = renews WHERE id = target;
        END
        $$
        """
    )
    op.execute("REVOKE ALL ON FUNCTION set_university_plan(uuid, text, date) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION set_university_plan(uuid, text, date) TO eqms_app")

    op.execute("CREATE SEQUENCE invoice_number_seq")
    op.create_table(
        "invoices",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("university_id", UUID, sa.ForeignKey("universities.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "number",
            sa.String(20),
            nullable=False,
            unique=True,
            server_default=sa.text("'INV-' || lpad(nextval('invoice_number_seq')::text, 6, '0')"),
        ),
        sa.Column("plan", sa.String(20), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="draft"),
        sa.Column("due_on", sa.Date()),
        sa.Column("issued_on", sa.Date()),
        sa.Column("paid_on", sa.Date()),
        sa.Column("notes", sa.String(1000), nullable=False, server_default=""),
        sa.Column("created_by_label", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("status IN ('draft', 'sent', 'paid', 'void')", name="status"),
        sa.CheckConstraint("amount > 0", name="amount"),
        sa.CheckConstraint("period_end >= period_start", name="period"),
        sa.CheckConstraint(f"currency IN ({', '.join(repr(c) for c in CURRENCIES)})", name="currency"),
        sa.CheckConstraint("plan IN ('basic', 'pro', 'enterprise')", name="plan"),
    )
    op.create_index("ix_invoices_university_id", "invoices", ["university_id"])
    op.execute("GRANT SELECT, INSERT, UPDATE ON invoices TO eqms_app")
    op.execute("GRANT USAGE ON SEQUENCE invoice_number_seq TO eqms_app")
    op.execute("ALTER TABLE invoices ENABLE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY platform_all ON invoices USING ({PLATFORM_ON}) WITH CHECK ({PLATFORM_ON})")
    op.execute(
        f"CREATE POLICY tenant_reads ON invoices FOR SELECT USING (university_id = {TENANT} AND status <> 'draft')"
    )


def downgrade() -> None:
    op.drop_table("invoices")
    op.execute("DROP SEQUENCE invoice_number_seq")
    op.execute("DROP FUNCTION set_university_plan(uuid, text, date)")
    op.drop_column("universities", "plan_renews_on")
    op.drop_constraint(op.f("ck_universities_plan"), "universities", type_="check")
    op.drop_column("universities", "plan")
