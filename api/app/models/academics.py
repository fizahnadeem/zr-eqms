"""Academics (phase 10, ACD-1): curriculum versions with their approval steps, the question bank, rubrics and
faculty profiles. Early warnings are computed from marks (services/academics.py) and stored nowhere.

Child rows reference their parent by (university_id, id), as in migration 0003. Names copied into *_label columns
are replaced by "Deleted user" when that person deletes their data (services/privacy.py); a faculty profile is
deleted with its user.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import Date, DateTime, ForeignKey, ForeignKeyConstraint, Numeric, SmallInteger, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin


def _same_university(column: str, parent: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["university_id", column], [f"{parent}.university_id", f"{parent}.id"], ondelete="CASCADE"
    )


class CurriculumVersion(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """A programme's curriculum at one version: draft, then submitted, then approved once every step is done."""

    __tablename__ = "curriculum_versions"
    __table_args__ = (_same_university("program_id", "programs"),)

    program_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    version: Mapped[str] = mapped_column(String(40))
    effective_from: Mapped[date] = mapped_column(Date)
    changes: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10))  # draft, submitted, approved
    return_note: Mapped[str | None] = mapped_column(String(1000))
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_by_label: Mapped[str] = mapped_column(String(200))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CurriculumStep(IdMixin, TenantMixin, Base):
    """One approval in the chain (for example department board, faculty board, academic council), done in order."""

    __tablename__ = "curriculum_steps"
    __table_args__ = (_same_university("version_id", "curriculum_versions"),)

    version_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    position: Mapped[int] = mapped_column(SmallInteger)
    name: Mapped[str] = mapped_column(String(100))
    done_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    done_by_label: Mapped[str | None] = mapped_column(String(200))
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class BankQuestion(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """An exam question tied to one CLO of its course. Draft, reviewed by someone else, then approved."""

    __tablename__ = "bank_questions"
    __table_args__ = (_same_university("course_id", "courses"), _same_university("clo_id", "clos"))

    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    clo_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    text: Mapped[str] = mapped_column(Text)
    bloom: Mapped[str] = mapped_column(String(12))
    marks: Mapped[int] = mapped_column(SmallInteger)
    status: Mapped[str] = mapped_column(String(10))  # draft, reviewed, approved
    author_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    author_label: Mapped[str] = mapped_column(String(200))
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    reviewed_by_label: Mapped[str | None] = mapped_column(String(200))
    approved_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    approved_by_label: Mapped[str | None] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Rubric(IdMixin, TenantMixin, Base):
    """criteria: [{"name", "weight", "cloId"?, "description"}], weights summing to 100."""

    __tablename__ = "rubrics"
    __table_args__ = (_same_university("course_id", "courses"),)

    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    title: Mapped[str] = mapped_column(String(200))
    criteria: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    updated_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class FacultyProfile(IdMixin, TenantMixin, Base):
    """One per user account, written by its owner. research: [{"title", "year", "kind"}]."""

    __tablename__ = "faculty_profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"))
    rank: Mapped[str] = mapped_column(String(100))
    qualification: Mapped[str] = mapped_column(String(200))
    specialisation: Mapped[str] = mapped_column(String(200))
    teaching_hours: Mapped[Decimal] = mapped_column(Numeric(4, 1))
    workload_limit: Mapped[Decimal] = mapped_column(Numeric(4, 1))
    advisees: Mapped[int] = mapped_column(SmallInteger)
    research: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
