"""Outcomes (OBE-1, OBE-2): a programme's PEOs and PLOs, its course offerings and their CLOs, the CLO-to-PLO
mapping with levels, and imported marks keyed by a pseudonymous student reference.

A course row is one offering (code and term), so marks, CLOs and mapping belong to the term they were taught in.
Child rows reference their parent by (university_id, id), as in migration 0003.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKeyConstraint,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin


def _same_university(column: str, parent: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["university_id", column], [f"{parent}.university_id", f"{parent}.id"], ondelete="CASCADE"
    )


class Program(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "programs"

    code: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(200))
    pass_threshold: Mapped[int] = mapped_column(SmallInteger)
    college_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))  # phase 11, role scoping

    peos: Mapped[list["Peo"]] = relationship(order_by="Peo.position", viewonly=True)
    plos: Mapped[list["Plo"]] = relationship(order_by="Plo.position", viewonly=True)
    courses: Mapped[list["Course"]] = relationship(order_by="Course.position", viewonly=True)


class Peo(IdMixin, TenantMixin, Base):
    __tablename__ = "peos"
    __table_args__ = (_same_university("program_id", "programs"),)

    program_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    code: Mapped[str] = mapped_column(String(20))
    statement: Mapped[str] = mapped_column(String(1000))
    position: Mapped[int] = mapped_column(Integer)


class Plo(IdMixin, TenantMixin, Base):
    __tablename__ = "plos"
    __table_args__ = (_same_university("program_id", "programs"),)

    program_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    code: Mapped[str] = mapped_column(String(20))
    statement: Mapped[str] = mapped_column(String(1000))
    bloom: Mapped[str] = mapped_column(String(20))
    target: Mapped[int] = mapped_column(SmallInteger)
    # PEO codes this PLO supports (OBE-1). A short list fixed at import; no weights.
    peo_codes: Mapped[list[str]] = mapped_column(JSONB)
    position: Mapped[int] = mapped_column(Integer)


class Course(IdMixin, TenantMixin, Base):
    __tablename__ = "courses"
    __table_args__ = (_same_university("program_id", "programs"),)

    program_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    code: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(200))
    term: Mapped[str] = mapped_column(String(40))
    instructor: Mapped[str] = mapped_column(String(200))  # the shown name; kept in step with instructor_id
    instructor_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))  # phase 11: the teaching account
    position: Mapped[int] = mapped_column(Integer)

    clos: Mapped[list["Clo"]] = relationship(order_by="Clo.position", viewonly=True)


class AcademicTerm(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """Phase 11: a term's dates, so terms order by date. Matched to courses by name (courses.term)."""

    __tablename__ = "academic_terms"

    name: Mapped[str] = mapped_column(String(40))
    starts_on: Mapped[date] = mapped_column(Date)
    ends_on: Mapped[date | None] = mapped_column(Date)


class Clo(IdMixin, TenantMixin, Base):
    __tablename__ = "clos"
    __table_args__ = (_same_university("course_id", "courses"),)

    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    code: Mapped[str] = mapped_column(String(20))
    statement: Mapped[str] = mapped_column(String(1000))
    target: Mapped[int] = mapped_column(SmallInteger)
    position: Mapped[int] = mapped_column(Integer)


class CloPloLink(IdMixin, TenantMixin, Base):
    """Mapping level 1 (low) to 3 (high). No row means not mapped (level 0)."""

    __tablename__ = "clo_plo_links"
    __table_args__ = (_same_university("clo_id", "clos"), _same_university("plo_id", "plos"))

    clo_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    plo_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    level: Mapped[int] = mapped_column(SmallInteger)


class MarkImport(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """One marks import for a course offering. A new import replaces the course's marks; the record stays."""

    __tablename__ = "mark_imports"
    __table_args__ = (_same_university("course_id", "courses"),)

    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    row_count: Mapped[int] = mapped_column(Integer)
    student_count: Mapped[int] = mapped_column(Integer)
    imported_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    imported_by_label: Mapped[str] = mapped_column(String(200))
    # Migration 0023: csv, moodle-api, moodle-nightly or moodle-xml. A Moodle pull replaces only Moodle marks.
    source: Mapped[str] = mapped_column(String(20), default="csv")


class Mark(IdMixin, TenantMixin, Base):
    __tablename__ = "marks"
    __table_args__ = (
        _same_university("course_id", "courses"),
        _same_university("clo_id", "clos"),
        _same_university("import_id", "mark_imports"),
    )

    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    import_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    clo_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    # Keyed HMAC of the university's student id (services/marks.py): the id itself is never stored.
    student_ref: Mapped[str] = mapped_column(String(32))
    assessment: Mapped[str] = mapped_column(String(100))
    mark_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2))


class CourseFile(IdMixin, TenantMixin, Base):
    """CRS-1: one per course offering. Approval locks the checklist and the report."""

    __tablename__ = "course_files"
    __table_args__ = (_same_university("course_id", "courses"),)

    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    report_status: Mapped[str] = mapped_column(String(20))
    narrative: Mapped[str] = mapped_column(Text)
    sources: Mapped[list[str]] = mapped_column(JSONB)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    approved_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    approved_by_label: Mapped[str | None] = mapped_column(String(200))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Phase 11: the last reopening of an approved file, by an approver, with their note.
    reopened_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))  # migration 0023
    reopened_by_label: Mapped[str | None] = mapped_column(String(200))
    reopened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reopen_note: Mapped[str | None] = mapped_column(String(1000))

    items: Mapped[list["CourseFileItem"]] = relationship(order_by="CourseFileItem.position", viewonly=True)


class CourseFileItem(IdMixin, TenantMixin, Base):
    __tablename__ = "course_file_items"
    __table_args__ = (_same_university("course_file_id", "course_files"),)

    course_file_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    item_key: Mapped[str] = mapped_column(String(40))  # translated on screen (courseFiles.items.<key>)
    required: Mapped[bool] = mapped_column(Boolean)
    done: Mapped[bool] = mapped_column(Boolean)
    done_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    done_by_label: Mapped[str | None] = mapped_column(String(200))
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    position: Mapped[int] = mapped_column(Integer)
    evidence_code: Mapped[str | None] = mapped_column(String(20))  # phase 11: the evidence that shows it was done
