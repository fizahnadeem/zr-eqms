"""Evidence documents (EVD-1, EVD-2): a document has numbered file versions; each version's text is stored as
identifier-free chunks by the worker; links tie a document to the criteria it supports."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import Boolean, Date, DateTime, ForeignKeyConstraint, Integer, Numeric, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin
from app.models.framework import Criterion


def _same_university(column: str, parent: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["university_id", column], [f"{parent}.university_id", f"{parent}.id"], ondelete="CASCADE"
    )


class Document(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "documents"

    code: Mapped[str] = mapped_column(String(20))  # EV-001, per university
    title: Mapped[str] = mapped_column(String(300))
    type: Mapped[str] = mapped_column(String(30))
    program: Mapped[str] = mapped_column(String(200))
    program_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))  # phase 11; empty: university-wide
    owner_name: Mapped[str] = mapped_column(String(200))
    expires_on: Mapped[date | None] = mapped_column(Date)
    # The expiry date a reminder was sent for (migration 0006, services/reminders.py).
    expiry_reminded_for: Mapped[date | None] = mapped_column(Date)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    # Read-only views: rows are written explicitly and deleted by the database's ON DELETE CASCADE.
    versions: Mapped[list["DocumentVersion"]] = relationship(order_by="DocumentVersion.version", viewonly=True)
    links: Mapped[list["EvidenceLink"]] = relationship(viewonly=True)


class DocumentVersion(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "document_versions"
    __table_args__ = (_same_university("document_id", "documents"),)

    document_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    version: Mapped[int] = mapped_column(Integer)
    file_name: Mapped[str] = mapped_column(String(255))
    kind: Mapped[str] = mapped_column(String(10))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    storage_key: Mapped[str] = mapped_column(String(200))
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    uploaded_by_label: Mapped[str] = mapped_column(String(200))
    note: Mapped[str] = mapped_column(String(500), default="")
    status: Mapped[str] = mapped_column(String(20), default="queued")
    error_code: Mapped[str | None] = mapped_column(String(60))
    language: Mapped[str | None] = mapped_column(String(10))
    scanned: Mapped[bool] = mapped_column(Boolean, default=False)
    page_count: Mapped[int | None] = mapped_column(Integer)
    char_count: Mapped[int | None] = mapped_column(Integer)
    redaction_count: Mapped[int | None] = mapped_column(Integer)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Phase 5 AI analysis (worker analyse_document): state and the structured extraction (AI-1).
    analysis_status: Mapped[str | None] = mapped_column(String(20))
    analysis_error: Mapped[str | None] = mapped_column(String(60))
    extraction: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    analysed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Chunk(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """Written by the worker. Text is normalised and has personal identifiers removed."""

    __tablename__ = "chunks"
    __table_args__ = (_same_university("version_id", "document_versions"),)

    version_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    ordinal: Mapped[int] = mapped_column(Integer)
    page: Mapped[int | None] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)


class EvidenceLink(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """A document supports a criterion. AI suggestions start "suggested"; a person accepts or rejects (AI-3)."""

    __tablename__ = "evidence_links"
    __table_args__ = (_same_university("document_id", "documents"), _same_university("criterion_id", "criteria"))

    document_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    criterion_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    status: Mapped[str] = mapped_column(String(20))
    source: Mapped[str] = mapped_column(String(10))
    confidence: Mapped[Decimal | None] = mapped_column(Numeric(3, 2))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    criterion: Mapped[Criterion] = relationship(lazy="joined", viewonly=True)
