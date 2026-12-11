"""Strategy (GOV-1, phase 11): strategic goals with an owner and a period, measured by linked KPIs. The typed
owner_name is the shown label; it becomes "Deleted user" when that person deletes their data."""

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKeyConstraint, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin


class StrategicGoal(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "strategic_goals"

    code: Mapped[str] = mapped_column(String(10))
    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(String(4000), default="")
    owner_name: Mapped[str] = mapped_column(String(200))
    owner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    starts_on: Mapped[date | None] = mapped_column(Date)
    ends_on: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(10), default="active")
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class StrategicGoalKpi(TenantMixin, Base):
    __tablename__ = "strategic_goal_kpis"
    __table_args__ = (
        ForeignKeyConstraint(
            ["university_id", "goal_id"], ["strategic_goals.university_id", "strategic_goals.id"], ondelete="CASCADE"
        ),
        ForeignKeyConstraint(["university_id", "kpi_id"], ["kpis.university_id", "kpis.id"], ondelete="CASCADE"),
    )

    goal_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    kpi_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
