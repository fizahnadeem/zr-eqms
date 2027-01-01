"""Report builder and configurable workflows (GOV-1, phase 11, slice 9). The *_label columns are the shown names;
they become "Deleted user" when that person deletes their data."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, DateTime, ForeignKeyConstraint, SmallInteger, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin


class SavedReport(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "saved_reports"

    name: Mapped[str] = mapped_column(String(120))
    dataset: Mapped[str] = mapped_column(String(20))
    definition: Mapped[dict[str, Any]] = mapped_column(JSONB)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class WorkflowTemplate(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "workflow_templates"

    name: Mapped[str] = mapped_column(String(120))
    target_type: Mapped[str] = mapped_column(String(10))
    steps: Mapped[list[dict[str, str]]] = mapped_column(JSONB)  # [{"name", "role"}]
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class WorkflowRun(IdMixin, TenantMixin, Base):
    __tablename__ = "workflow_runs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["university_id", "template_id"], ["workflow_templates.university_id", "workflow_templates.id"]
        ),
    )

    code: Mapped[str] = mapped_column(String(10))
    template_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    template_name: Mapped[str] = mapped_column(String(120))
    target_type: Mapped[str] = mapped_column(String(10))
    target_code: Mapped[str] = mapped_column(String(40), default="")
    title: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(10), default="running")
    current_step: Mapped[int] = mapped_column(SmallInteger, default=0)
    started_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    started_by_label: Mapped[str] = mapped_column(String(200))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Migration 0023: the record's programme and course, fixed at start, for the scope check on decisions (AUTH-2).
    program_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    course_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    # Migration 0025: a course chain 0023 could not pin to one course (decided on the step's behalf, L-2).
    legacy_unfixed: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")


class WorkflowRunStep(TenantMixin, Base):
    __tablename__ = "workflow_run_steps"
    __table_args__ = (
        ForeignKeyConstraint(
            ["university_id", "run_id"], ["workflow_runs.university_id", "workflow_runs.id"], ondelete="CASCADE"
        ),
    )

    run_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    position: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    role: Mapped[str] = mapped_column(String(40))
    decision: Mapped[str | None] = mapped_column(String(10))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    decided_by_label: Mapped[str | None] = mapped_column(String(200))
    note: Mapped[str] = mapped_column(String(1000), default="")
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
