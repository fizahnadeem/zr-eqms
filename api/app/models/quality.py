"""Quality operations (phase 8): self-study sections (ACC-3), surveys and their anonymous responses (SUR-1), the KPI
library and measured values (KPI-1), and audits with findings, corrective actions and the closing-the-loop history
(AUD-1).

Child rows reference their parent by (university_id, id), as in migration 0003. Names copied into *_label columns
are replaced by "Deleted user" when that person deletes their data (services/privacy.py).
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import BigInteger, Date, DateTime, ForeignKeyConstraint, Identity, Integer, Numeric, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin


def _same_university(column: str, parent: str, ondelete: str | None = "CASCADE") -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["university_id", column], [f"{parent}.university_id", f"{parent}.id"], ondelete=ondelete
    )


class SelfStudySection(IdMixin, TenantMixin, Base):
    """ACC-3: the university's narrative for one criterion. Saving after approval returns it to draft."""

    __tablename__ = "self_study_sections"
    __table_args__ = (_same_university("criterion_id", "criteria"),)

    criterion_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    content: Mapped[str] = mapped_column(Text)
    citations: Mapped[list[str]] = mapped_column(JSONB)  # evidence codes (EV-001) found in the content
    status: Mapped[str] = mapped_column(String(10))  # draft, approved
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    updated_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    approved_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    approved_by_label: Mapped[str | None] = mapped_column(String(200))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Survey(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """SUR-1. `token` is the unguessable public link; questions and title carry en, ar and ur text."""

    __tablename__ = "surveys"

    token: Mapped[str] = mapped_column(String(40))
    title: Mapped[dict[str, str]] = mapped_column(JSONB)
    audience: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(10))  # draft, open, closed
    closes_on: Mapped[date | None] = mapped_column(Date)
    questions: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))


class SurveyResponse(IdMixin, TenantMixin, Base):
    """One anonymous response: no name, email, address or IP is stored."""

    __tablename__ = "survey_responses"
    __table_args__ = (_same_university("survey_id", "surveys"),)

    survey_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    language: Mapped[str] = mapped_column(String(5))
    answers: Mapped[dict[str, Any]] = mapped_column(JSONB)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Kpi(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "kpis"

    code: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(20))
    unit: Mapped[str] = mapped_column(String(10))  # percent, number, ratio
    direction: Mapped[str] = mapped_column(String(10))  # higher, lower
    target: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    frequency: Mapped[str] = mapped_column(String(10))  # monthly, termly, annual
    owner_role: Mapped[str] = mapped_column(String(40))
    position: Mapped[int] = mapped_column(Integer)
    retired_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # phase 11


class KpiValue(IdMixin, TenantMixin, Base):
    """One measured value per KPI and period; recording the same period again replaces the value (audited)."""

    __tablename__ = "kpi_values"
    __table_args__ = (_same_university("kpi_id", "kpis"),)

    kpi_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    period: Mapped[str] = mapped_column(String(40))
    value: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    note: Mapped[str] = mapped_column(String(500))
    recorded_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    recorded_by_label: Mapped[str] = mapped_column(String(200))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    position: Mapped[int] = mapped_column(Integer)  # order of periods, by first recording


class QualityAudit(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "quality_audits"

    title: Mapped[str] = mapped_column(String(200))
    scope: Mapped[str] = mapped_column(String(1000))
    kind: Mapped[str] = mapped_column(String(10))  # internal, external
    planned_on: Mapped[date] = mapped_column(Date)
    lead_name: Mapped[str] = mapped_column(String(200))
    program_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))  # phase 11; empty: university-wide
    status: Mapped[str] = mapped_column(String(12))  # planned, inProgress, completed
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))


class Finding(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """AUD-1. Raised from an audit, a KPI or a survey. open -> actionPlanned -> verifying -> closed (or reopened)."""

    __tablename__ = "findings"
    __table_args__ = (
        _same_university("audit_id", "quality_audits", None),
        _same_university("kpi_id", "kpis", None),
        _same_university("survey_id", "surveys", None),
    )

    code: Mapped[str] = mapped_column(String(20))  # F-001, per university
    source: Mapped[str] = mapped_column(String(10))  # audit, kpi, survey
    audit_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    kpi_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    survey_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    severity: Mapped[str] = mapped_column(String(12))  # major, minor, observation
    statement: Mapped[str] = mapped_column(String(2000))
    root_cause: Mapped[str] = mapped_column(String(2000))
    status: Mapped[str] = mapped_column(String(14))
    verification_note: Mapped[str] = mapped_column(String(2000))
    raised_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    raised_by_label: Mapped[str] = mapped_column(String(200))
    closed_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    closed_by_label: Mapped[str | None] = mapped_column(String(200))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CorrectiveAction(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "corrective_actions"
    __table_args__ = (_same_university("finding_id", "findings"),)

    finding_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    title: Mapped[str] = mapped_column(String(500))
    owner_name: Mapped[str] = mapped_column(String(200))
    owner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))  # phase 11: the owning account
    reminded_for: Mapped[date | None] = mapped_column(Date)  # phase 11: due date last reminded about
    due_on: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(12))  # todo, inProgress, done
    evidence_code: Mapped[str | None] = mapped_column(String(20))  # an evidence record (EV-001) showing it was done
    completion_note: Mapped[str] = mapped_column(String(1000))
    completed_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    completed_by_label: Mapped[str | None] = mapped_column(String(200))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FindingEvent(IdMixin, TenantMixin, Base):
    """The closing-the-loop history of a finding (AUD-1). Append-only from the API."""

    __tablename__ = "finding_events"
    __table_args__ = (_same_university("finding_id", "findings"),)

    finding_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    seq: Mapped[int] = mapped_column(BigInteger, Identity())
    kind: Mapped[str] = mapped_column(String(20))
    detail: Mapped[dict[str, Any]] = mapped_column(JSONB)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    actor_label: Mapped[str] = mapped_column(String(200))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
