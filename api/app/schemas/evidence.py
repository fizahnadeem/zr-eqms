"""Evidence JSON. EvidenceOut matches frontend/features/evidence/types.ts EvidenceItem."""

import uuid
from datetime import date
from typing import Literal

from pydantic import Field

from app.schemas.auth import CamelModel

EvidenceType = Literal["policy", "minutes", "survey", "syllabus", "courseReport", "dataset", "certificate", "other"]
Processing = Literal["queued", "processing", "ready", "failed"]


class TagOut(CamelModel):
    id: str
    criterion_id: str  # the criterion's code, as shown on screen (HEC-1.1)
    criterion_title: str
    framework: str
    status: Literal["suggested", "accepted", "rejected"]
    confidence: float
    source: Literal["ai", "manual"]


class VersionOut(CamelModel):
    version: int
    uploaded_at: date
    uploaded_by: str
    note: str
    file_name: str


class AnalysisOut(CamelModel):
    """AI-1 extraction of the latest version: a suggestion shown next to the record, never applied to it."""

    status: Literal["queued", "running", "done", "failed"]
    error_code: str | None = None
    title: str | None = None
    document_type: EvidenceType | None = None
    academic_year: str | None = None
    summary: str | None = None
    topics: list[str] = Field(default_factory=list)


class EvidenceOut(CamelModel):
    id: str  # the document code (EV-001); used in /evidence?id= links
    title: str
    type: EvidenceType
    program: str
    program_id: str | None = None  # phase 11; empty: university-wide
    can_change: bool = True  # phase 11: whether the caller's scope lets them change it (services/scope.py)
    file_name: str
    size_kb: int
    owner: str
    expires_on: date | None
    uploaded_at: date
    processing: Processing
    processing_error: str | None
    language: Literal["en", "ar", "mixed"] | None
    scanned: bool
    page_count: int | None
    analysis: AnalysisOut | None = None
    tags: list[TagOut]
    versions: list[VersionOut]


class TextPage(CamelModel):
    page: int | None
    text: str


class EvidenceText(CamelModel):
    version: int
    processing: Processing
    pages: list[TextPage]


class TagDecision(CamelModel):
    status: Literal["accepted", "rejected"]


class LinkCriterion(CamelModel):
    criterion_id: uuid.UUID


class UploadFields(CamelModel):
    """Form fields sent with the file. Validated like a JSON body."""

    title: str = Field(min_length=1, max_length=300)
    type: EvidenceType
    program: str = Field(min_length=1, max_length=200)
    owner: str = Field(min_length=1, max_length=200)
    expires_on: date | None = None
    note: str = Field(default="", max_length=500)
    # Phase 11: the programme the record is filed under (role scoping). Empty: university-wide.
    program_id: uuid.UUID | None = None


class VersionFields(CamelModel):
    owner: str = Field(min_length=1, max_length=200)
    expires_on: date | None = None
    note: str = Field(default="", max_length=500)
