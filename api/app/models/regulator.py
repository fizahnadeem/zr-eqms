"""Regulators by region (REG-1): the shared catalogue the Super Admin keeps, and each university's allocation.

The catalogue has no university_id. Row-level security lets a university read only the regulators allocated to
it; Super Admin sessions (app.platform = 'on') read and write all of it (migration 0010).
"""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, SmallInteger, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAtMixin, IdMixin


class Regulator(IdMixin, CreatedAtMixin, Base):
    __tablename__ = "regulators"

    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    region: Mapped[str] = mapped_column(String(100))
    scope: Mapped[str] = mapped_column(String(200), server_default="")
    website: Mapped[str] = mapped_column(String(300), server_default="")
    notes: Mapped[str] = mapped_column(String(2000), server_default="")


class RegulatorDocument(IdMixin, CreatedAtMixin, Base):
    """A rule document at one edition. A newer edition sets superseded_at on the one it replaces."""

    __tablename__ = "regulator_documents"

    regulator_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("regulators.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(300))
    edition: Mapped[str] = mapped_column(String(100), server_default="")
    language: Mapped[str] = mapped_column(String(10))
    file_key: Mapped[str] = mapped_column(String(200))
    file_name: Mapped[str] = mapped_column(String(255))
    kind: Mapped[str] = mapped_column(String(10))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    uploaded_by_label: Mapped[str] = mapped_column(String(200))
    superseded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FrameworkTemplate(IdMixin, CreatedAtMixin, Base):
    """A regulator's framework at one version (ACC-1 format). Universities get a copy when it is activated."""

    __tablename__ = "framework_templates"

    regulator_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("regulators.id", ondelete="RESTRICT"), index=True
    )
    code: Mapped[str] = mapped_column(String(60))
    name: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(String(200))
    version: Mapped[str] = mapped_column(String(40))

    criteria: Mapped[list["CriterionTemplate"]] = relationship(
        order_by="CriterionTemplate.position", cascade="all, delete-orphan"
    )


class CriterionTemplate(IdMixin, Base):
    __tablename__ = "criterion_templates"

    template_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("framework_templates.id", ondelete="CASCADE"), index=True
    )
    code: Mapped[str] = mapped_column(String(60))
    standard: Mapped[str] = mapped_column(String(200))
    title: Mapped[str] = mapped_column(String(500))
    weight: Mapped[int] = mapped_column(SmallInteger)
    position: Mapped[int] = mapped_column(Integer)


class UniversityRegulator(Base):
    """A regulator allocated to a university. Exactly one is primary (unique partial index)."""

    __tablename__ = "university_regulators"

    university_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("universities.id", ondelete="CASCADE"), primary_key=True
    )
    regulator_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("regulators.id", ondelete="RESTRICT"), primary_key=True
    )
    is_primary: Mapped[bool] = mapped_column(Boolean, server_default="false")
    allocated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
