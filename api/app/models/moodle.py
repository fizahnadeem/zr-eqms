"""Moodle connector and LMS signals (phase 11, slice 10). Student numbers are never stored: activity and attendance
are keyed by the same reference as marks (services/marks.py student_ref)."""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import Date, DateTime, ForeignKeyConstraint, Integer, SmallInteger, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, TenantMixin


def _course() -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["university_id", "course_id"], ["courses.university_id", "courses.id"], ondelete="CASCADE"
    )


class MoodleConnection(Base):
    __tablename__ = "moodle_connections"

    university_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    base_url: Mapped[str] = mapped_column(String(300))
    token_enc: Mapped[str] = mapped_column(String(500))
    student_field: Mapped[str] = mapped_column(String(10), default="idnumber")
    site_name: Mapped[str] = mapped_column(String(200), default="")
    release: Mapped[str] = mapped_column(String(60), default="")
    missing_functions: Mapped[list[str]] = mapped_column(JSONB, default=list)
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    updated_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class MoodleCourseLink(TenantMixin, Base):
    __tablename__ = "moodle_course_links"
    __table_args__ = (_course(),)

    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    moodle_course_id: Mapped[int] = mapped_column(Integer)
    moodle_short_name: Mapped[str] = mapped_column(String(255))
    linked_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    linked_by_label: Mapped[str] = mapped_column(String(200))
    linked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class MoodleSyncRun(IdMixin, TenantMixin, Base):
    __tablename__ = "moodle_sync_runs"
    __table_args__ = (_course(),)

    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    source: Mapped[str] = mapped_column(String(10))  # api, nightly, xml
    status: Mapped[str] = mapped_column(String(10))  # ok, failed
    error_code: Mapped[str | None] = mapped_column(String(60))
    rows: Mapped[int] = mapped_column(Integer, default=0)
    students: Mapped[int] = mapped_column(Integer, default=0)
    without_number: Mapped[int] = mapped_column(Integer, default=0)
    skipped: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list)  # [{"item", "reason"}]
    requested_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    requested_by_label: Mapped[str] = mapped_column(String(200))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class LmsActivity(TenantMixin, Base):
    __tablename__ = "lms_activity"
    __table_args__ = (_course(),)

    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    student_ref: Mapped[str] = mapped_column(String(32), primary_key=True)
    last_access_on: Mapped[date | None] = mapped_column(Date)
    read_on: Mapped[date] = mapped_column(Date)


class AttendanceRecord(TenantMixin, Base):
    __tablename__ = "attendance_records"
    __table_args__ = (_course(),)

    course_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    student_ref: Mapped[str] = mapped_column(String(32), primary_key=True)
    sessions: Mapped[int] = mapped_column(SmallInteger)
    attended: Mapped[int] = mapped_column(SmallInteger)
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
