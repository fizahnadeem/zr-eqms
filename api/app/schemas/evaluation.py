"""AI evaluation JSON (AI-2, AI-3). Matches frontend/features/accreditation/live-types.ts."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import Field, model_validator

from app.schemas.auth import CamelModel
from app.schemas.frameworks import CriterionOut

Status = Literal["met", "partial", "missing", "unclear"]
Decision = Literal["accepted", "changed", "rejected"]


class VerdictOut(CamelModel):
    id: str
    status: Status  # after the quote check
    suggested_status: Status  # what the model said
    verified: bool
    quote: str
    rationale: str
    confidence: float
    evidence_id: str | None  # document code, for /evidence?id=
    evidence_title: str | None
    page: int | None
    # The stored chunk the quote was checked against (identifier-free text).
    source_text: str | None
    passages: int
    provider: str
    model: str
    # Why the quote check held the verdict back: quote_not_found, quote_too_short, quote_no_content,
    # instruction_like (the passage gives orders to a model). Empty when it passed.
    flags: list[str] = Field(default_factory=list)
    # Evidence chunks with vectors, and still waiting for one, when the verdict was made. Pending chunks could not
    # be retrieved, so a verdict with pending chunks may have missed evidence (AI review M5).
    chunks_embedded: int = 0
    chunks_pending: int = 0
    created_at: datetime


class ReviewOut(CamelModel):
    id: str
    decision: Decision
    final_status: Status
    ai_status: Status | None
    note: str
    reviewer: str
    reviewer_role: str
    verdict_id: str | None
    at: datetime


class EvaluationState(CamelModel):
    status: Literal["idle", "queued", "running", "failed"]
    error_code: str | None = None


class FrameworkRef(CamelModel):
    id: str
    name: str
    body: str
    version: str


class CriterionDetail(CamelModel):
    criterion: CriterionOut
    framework: FrameworkRef
    verdict: VerdictOut | None
    reviews: list[ReviewOut]
    evaluation: EvaluationState


class ReviewIn(CamelModel):
    decision: Decision
    # Required for "changed"; ignored otherwise (accepted takes the verdict's status, rejected keeps the current one).
    final_status: Status | None = None
    note: str = Field(default="", max_length=1000)
    # The verdict the reviewer saw. Refused if a newer verdict exists, so nobody accepts a verdict they did not read.
    verdict_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def rules(self) -> "ReviewIn":
        if self.decision != "accepted" and not self.note.strip():
            raise ValueError("a note is required to change or reject a verdict")
        if self.decision == "changed" and self.final_status is None:
            raise ValueError("finalStatus is required for a changed verdict")
        return self


class EvaluateOut(CamelModel):
    queued: int
    already_running: int


class UsageRow(CamelModel):
    task: str
    provider: str
    model: str
    calls: int
    failures: int
    input_tokens: int
    output_tokens: int
    average_latency_ms: int


class UsageOut(CamelModel):
    since: date
    rows: list[UsageRow]
