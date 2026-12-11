"""AI-4 assistant and drafting (phase 11). Nothing here is stored: requests and answers live only in the call."""

import uuid
from typing import Literal

from pydantic import Field

from app.schemas.auth import CamelModel


class AskIn(CamelModel):
    question: str = Field(min_length=3, max_length=1000)
    locale: Literal["en", "ar"] = "en"


class DraftIn(CamelModel):
    """kind selfStudy needs criterionId; kind courseReport needs courseId."""

    kind: Literal["selfStudy", "courseReport"]
    criterion_id: uuid.UUID | None = None
    course_id: uuid.UUID | None = None
    locale: Literal["en", "ar"] = "en"


class SourceOut(CamelModel):
    code: str  # evidence code, e.g. EV-004
    label: str  # "EV-004 p.2"
    quote: str  # checked word for word against the stored text


class AssistantReply(CamelModel):
    """status: answered | drafted | no_evidence (nothing relevant found) | unsupported (the model's answer had no
    citation that checked out, so it is withheld) | rejected (a course narrative used a number not in the figures)."""

    status: Literal["answered", "drafted", "no_evidence", "unsupported", "rejected"]
    text: str
    sources: list[SourceOut]
    dropped: int  # citations or evidence codes that failed the check
    model: str
    suggestion: bool = True  # always: shown as "AI suggestion", never saved without a person
