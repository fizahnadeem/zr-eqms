"""Framework import and listing (ACC-1). The import format is documented in docs/features/accreditation.md."""

from datetime import date
from typing import Literal

from pydantic import Field, field_validator

from app.schemas.auth import CamelModel

CODE = r"^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$"


class CriterionIn(CamelModel):
    code: str = Field(pattern=CODE)
    standard: str = Field(min_length=1, max_length=200)
    title: str = Field(min_length=1, max_length=500)
    weight: int = Field(default=1, ge=0, le=100)


class FrameworkImport(CamelModel):
    code: str = Field(pattern=CODE)
    name: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=200)
    version: str = Field(min_length=1, max_length=40)
    criteria: list[CriterionIn] = Field(min_length=1, max_length=1000)

    @field_validator("criteria")
    @classmethod
    def codes_are_unique(cls, criteria: list[CriterionIn]) -> list[CriterionIn]:
        codes = [criterion.code for criterion in criteria]
        if len(set(codes)) != len(codes):
            raise ValueError("criterion codes must be unique")
        return criteria


class CriterionOut(CamelModel):
    id: str
    code: str
    standard: str
    title: str
    weight: int
    # Phase 5 (ACC-2, AI-3). status comes from the latest human review; "unclear" until someone has decided.
    status: Literal["met", "partial", "missing", "unclear"] = "unclear"
    evidence_ids: list[str] = Field(default_factory=list)  # codes of accepted evidence links
    awaiting_review: bool = False  # an AI verdict newer than the latest review exists
    evaluating: bool = False  # an evaluation job is queued or running
    new_evidence: bool = False  # phase 11: accepted evidence added or updated since the latest AI evaluation


class FrameworkOut(CamelModel):
    id: str
    code: str
    name: str
    body: str
    version: str
    imported_on: date
    criteria_count: int
    criteria: list[CriterionOut]
