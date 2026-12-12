"""Dashboard insights (phase 11, the AI insights digest). Signals are computed from live records on request and never
stored; each names the records it came from. The digest is an AI suggestion written from these signals only."""

from typing import Literal

from pydantic import Field

from app.schemas.auth import CamelModel

InsightKind = Literal[
    "overdueActions",
    "highRisks",
    "evidenceExpired",
    "evidenceExpiring",
    "criteriaMissing",
    "criteriaAwaitingReview",
    "plosBelowTarget",
    "kpisOffTarget",
    "policiesOverdue",
    "visitSoon",
]
Severity = Literal["high", "medium", "low"]


class InsightOut(CamelModel):
    kind: InsightKind
    severity: Severity
    count: int
    codes: list[str]  # up to five record codes it was derived from (EV-004, R-02, BSCS PLO2 ...)
    href: str  # where the records are


class InsightsOut(CamelModel):
    insights: list[InsightOut]


class DigestIn(CamelModel):
    locale: Literal["en", "ar"] = "en"


class DigestOut(CamelModel):
    """status drafted, or rejected when the model used a number that is not in the signals (then text is empty)."""

    status: Literal["drafted", "rejected"]
    text: str
    model: str
    insights: list[InsightOut] = Field(default_factory=list)  # the signals the digest was written from
    suggestion: bool = True
