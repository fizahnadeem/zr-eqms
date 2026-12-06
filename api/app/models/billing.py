import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import CheckConstraint, Date, ForeignKey, Numeric, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin


class Invoice(IdMixin, CreatedAtMixin, Base):
    """An invoice the Super Admin writes and emails (COM-1). The university reads it once sent; no online payment."""

    __tablename__ = "invoices"
    __table_args__ = (
        CheckConstraint("status IN ('draft', 'sent', 'paid', 'void')", name="status"),
        CheckConstraint("amount > 0", name="amount"),
        CheckConstraint("period_end >= period_start", name="period"),
    )

    university_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("universities.id", ondelete="CASCADE"), index=True)
    number: Mapped[str] = mapped_column(
        String(20), unique=True, server_default=text("'INV-' || lpad(nextval('invoice_number_seq')::text, 6, '0')")
    )
    plan: Mapped[str] = mapped_column(String(20))
    period_start: Mapped[date] = mapped_column(Date)
    period_end: Mapped[date] = mapped_column(Date)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    currency: Mapped[str] = mapped_column(String(3))
    status: Mapped[str] = mapped_column(String(10), server_default="draft")
    due_on: Mapped[date | None] = mapped_column(Date)
    issued_on: Mapped[date | None] = mapped_column(Date)
    paid_on: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str] = mapped_column(String(1000), server_default="")
    created_by_label: Mapped[str] = mapped_column(String(200))
