"""AI verdicts and human reviews (AI-2, AI-3; migration 0004).

The worker writes verdicts; the API only reads them. Reviews are append-only: a new decision is a new row, and the
latest one gives the criterion its status. Embedding columns on chunks and criteria are not mapped here: only the
worker reads or writes vectors.
"""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, ForeignKeyConstraint, Integer, Numeric, SmallInteger, String, Text, func
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, TenantMixin


def _same_university(column: str, parent: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["university_id", column], [f"{parent}.university_id", f"{parent}.id"], ondelete="CASCADE"
    )


class Verdict(IdMixin, TenantMixin, Base):
    __tablename__ = "verdicts"
    __table_args__ = (
        _same_university("criterion_id", "criteria"),
        _same_university("document_id", "documents"),
        _same_university("chunk_id", "chunks"),
    )

    criterion_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    status: Mapped[str] = mapped_column(String(10))  # after the quote check
    suggested_status: Mapped[str] = mapped_column(String(10))  # what the model said
    verified: Mapped[bool] = mapped_column(Boolean)
    quote: Mapped[str] = mapped_column(Text, default="")
    rationale: Mapped[str] = mapped_column(Text, default="")
    confidence: Mapped[Decimal] = mapped_column(Numeric(3, 2))
    document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    chunk_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    page: Mapped[int | None] = mapped_column(Integer)
    passages: Mapped[int] = mapped_column(SmallInteger, default=0)
    provider: Mapped[str] = mapped_column(String(40))
    model: Mapped[str] = mapped_column(String(120))
    job_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    # Migration 0026 (AI review M2, M5): quote-check flags, and chunks with and without vectors at evaluation time.
    flags: Mapped[list[str]] = mapped_column(ARRAY(String(40)), default=list)
    chunks_embedded: Mapped[int] = mapped_column(Integer, default=0)
    chunks_pending: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CriterionReview(IdMixin, TenantMixin, Base):
    __tablename__ = "criterion_reviews"
    __table_args__ = (_same_university("criterion_id", "criteria"),)

    criterion_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    verdict_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    decision: Mapped[str] = mapped_column(String(10))
    final_status: Mapped[str] = mapped_column(String(10))
    ai_status: Mapped[str | None] = mapped_column(String(10))
    note: Mapped[str] = mapped_column(String(1000), default="")
    reviewer_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    reviewer_label: Mapped[str] = mapped_column(String(200))
    reviewer_role: Mapped[str] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
