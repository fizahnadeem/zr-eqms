"""The written approval for a university to hold real data (requirements 1.6, phase 9; migration 0009)."""

from datetime import date, datetime

from sqlalchemy import Date, DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, TenantMixin


class RealDataApproval(IdMixin, TenantMixin, Base):
    """Written by the operator only. Never deleted: a withdrawal sets revoked_at."""

    __tablename__ = "real_data_approvals"

    approved_by: Mapped[str] = mapped_column(String(200))
    approver_role: Mapped[str] = mapped_column(String(200))
    approved_on: Mapped[date] = mapped_column(Date)
    agreement_ref: Mapped[str] = mapped_column(String(200))
    legal_review_ref: Mapped[str] = mapped_column(String(200))
    security_review_ref: Mapped[str] = mapped_column(String(200))
    label_check_ref: Mapped[str] = mapped_column(String(200))
    notes: Mapped[str] = mapped_column(String(2000), server_default="")
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_reason: Mapped[str | None] = mapped_column(String(2000))
