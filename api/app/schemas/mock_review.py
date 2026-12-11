"""Mock reviewer (ACC-4, phase 11): reviewer questions from a framework's actual weaknesses. Rule codes, not sentences:
the screen words each question in the reader's language."""

from typing import Literal

from pydantic import Field

from app.schemas.auth import CamelModel

Severity = Literal["major", "minor", "observation"]
Rule = Literal[
    "notMet",  # the latest human decision is "missing"
    "partlyMet",  # ... is "partial"
    "undecided",  # no human decision yet, or the decision is "unclear"
    "noEvidence",  # no accepted evidence linked
    "expiredEvidence",  # a linked evidence record has expired (params: codes)
    "noNarrative",  # no self-study section
    "narrativeDraft",  # the section is not approved
    "narrativeUncited",  # the section cites no evidence code
    "verdictWaiting",  # an AI verdict is waiting for a person's decision
    "newEvidence",  # evidence added or updated since the last AI evaluation
]


class ReviewQuestion(CamelModel):
    rule: Rule
    severity: Severity
    codes: list[str] = Field(default_factory=list)  # evidence codes the question names (expiredEvidence)


class CriterionReview(CamelModel):
    criterion_id: str
    code: str
    standard: str
    title: str
    severity: Severity  # the most serious of its questions
    questions: list[ReviewQuestion]


class MockReviewOut(CamelModel):
    framework_id: str
    criteria: int  # criteria in the framework
    major: int
    minor: int
    observation: int
    ready: bool  # no major finding
    findings: list[CriterionReview]
