"""Risk register (RSK-1, phase 11). Score = likelihood x impact (1 to 25); the level bands are fixed:
low 1-4, medium 5-9, high 10-14, critical 15-25."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import Field, model_validator

from app.schemas.auth import CamelModel

RiskCategory = Literal["academic", "compliance", "operational", "financial", "reputational", "strategic"]
RiskStatus = Literal["open", "mitigating", "accepted", "closed"]
RiskLevel = Literal["low", "medium", "high", "critical"]


class RiskIn(CamelModel):
    """owner_id links an account (its name becomes the label); otherwise owner_name is a typed label."""

    title: str = Field(min_length=1, max_length=300)
    description: str = Field(default="", max_length=4000)
    category: RiskCategory
    likelihood: int = Field(ge=1, le=5)
    impact: int = Field(ge=1, le=5)
    owner_id: uuid.UUID | None = None
    owner_name: str | None = Field(default=None, min_length=1, max_length=200)
    mitigation: str = Field(default="", max_length=4000)
    review_on: date | None = None

    @model_validator(mode="after")
    def _an_owner(self) -> "RiskIn":
        if self.owner_id is None and not (self.owner_name or "").strip():
            raise ValueError("an owner is required")
        return self


class RiskPatch(CamelModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    description: str | None = Field(default=None, max_length=4000)
    category: RiskCategory | None = None
    likelihood: int | None = Field(default=None, ge=1, le=5)
    impact: int | None = Field(default=None, ge=1, le=5)
    owner_id: uuid.UUID | None = None
    owner_name: str | None = Field(default=None, min_length=1, max_length=200)
    mitigation: str | None = Field(default=None, max_length=4000)
    status: RiskStatus | None = None
    review_on: date | None = None
    clear_review_on: bool = False


class LinkedFinding(CamelModel):
    id: str
    code: str
    statement: str
    status: str


class RiskOut(CamelModel):
    id: str
    code: str
    title: str
    description: str
    category: RiskCategory
    likelihood: int
    impact: int
    score: int
    level: RiskLevel
    owner_name: str
    owner_id: str | None
    mitigation: str
    status: RiskStatus
    review_on: date | None
    review_due: bool  # the review date has come and the risk is not closed
    findings: list[LinkedFinding]
    created_by: str
    created_at: datetime
    updated_at: datetime


def level(score: int) -> RiskLevel:
    return "low" if score <= 4 else "medium" if score <= 9 else "high" if score <= 14 else "critical"
