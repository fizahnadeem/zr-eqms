"""Risk register (RSK-1, phase 11): risks scored by likelihood times impact, owned by an account, linked to findings.
The typed owner_name is the shown label; it becomes "Deleted user" when that person deletes their data."""

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKeyConstraint, SmallInteger, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin


class Risk(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "risks"

    code: Mapped[str] = mapped_column(String(10))
    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(String(4000), default="")
    category: Mapped[str] = mapped_column(String(20))
    likelihood: Mapped[int] = mapped_column(SmallInteger)
    impact: Mapped[int] = mapped_column(SmallInteger)
    owner_name: Mapped[str] = mapped_column(String(200))
    owner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    mitigation: Mapped[str] = mapped_column(String(4000), default="")
    status: Mapped[str] = mapped_column(String(12), default="open")
    review_on: Mapped[date | None] = mapped_column(Date)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class RiskFinding(TenantMixin, Base):
    __tablename__ = "risk_findings"
    __table_args__ = (
        ForeignKeyConstraint(["university_id", "risk_id"], ["risks.university_id", "risks.id"], ondelete="CASCADE"),
        ForeignKeyConstraint(
            ["university_id", "finding_id"], ["findings.university_id", "findings.id"], ondelete="CASCADE"
        ),
    )

    risk_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    finding_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
