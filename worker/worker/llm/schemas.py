"""Structured outputs. Providers must return exactly these shapes (response schema, temperature 0).

Kept flat and small: Gemini's response schema supports a subset of JSON Schema, and every field here is
validated again by Pydantic after the call, so a malformed answer fails as invalid_output instead of being stored.
"""

from typing import Literal

from pydantic import BaseModel, Field

VerdictStatus = Literal["met", "partial", "missing", "unclear"]
DocumentType = Literal["policy", "minutes", "survey", "syllabus", "courseReport", "dataset", "certificate", "other"]


class CriterionMatch(BaseModel):
    ref: str = Field(max_length=10, description="The candidate's reference, for example C3.")
    confidence: float = Field(ge=0, le=1)


class DocumentExtraction(BaseModel):
    """AI-1: what the document is. Shown to people as a suggestion; never changes the record by itself."""

    title: str = Field(max_length=300, description="The document's own title, or a short descriptive one.")
    document_type: DocumentType
    language: Literal["en", "ar", "mixed"]
    academic_year: str = Field(default="", max_length=20, description="For example 2025-26, or empty.")
    summary: str = Field(max_length=800, description="Two or three sentences on what the document records.")
    topics: list[str] = Field(default_factory=list, max_length=8)
    # Which offered candidate criteria this document is evidence for. Becomes "suggested" links (AI-3).
    relevant_criteria: list[CriterionMatch] = Field(default_factory=list, max_length=8)


class CriterionVerdict(BaseModel):
    """AI-2: one criterion judged against offered passages."""

    status: VerdictStatus
    passage: str = Field(default="", max_length=10, description="Reference of the passage quoted, e.g. P2.")
    # Must appear word for word in that passage; the quote check downgrades the verdict to "unclear" otherwise.
    quote: str = Field(max_length=1000)
    rationale: str = Field(max_length=600)
    confidence: float = Field(ge=0, le=1)


class Citation(BaseModel):
    passage: str = Field(max_length=10, description="Reference of the passage quoted, e.g. P2.")
    # Must appear word for word in that passage; citations that fail the check are dropped (phase 11, AI-4).
    quote: str = Field(max_length=400)


class AssistantAnswer(BaseModel):
    """AI-4 assistant: a short answer from the university's own evidence, with the passages it rests on."""

    answer: str = Field(max_length=2000, description="Plain answer in the language of the question; empty if none.")
    citations: list[Citation] = Field(default_factory=list, max_length=6)


class DraftText(BaseModel):
    """AI-4 drafting: a suggested section or narrative for a person to edit. Never saved by itself."""

    text: str = Field(max_length=4000)
    citations: list[Citation] = Field(default_factory=list, max_length=8)
