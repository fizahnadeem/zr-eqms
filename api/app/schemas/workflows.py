"""Configurable workflows (GOV-1, phase 11, slice 9): approval chains a University Admin or QA Director defines,
started on a record and decided step by step by the named roles."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field, ValidationInfo, field_validator

from app.schemas.auth import CamelModel
from app.schemas.text import Name80, Name120, Title200

TargetType = Literal["evidence", "policy", "risk", "finding", "course", "other"]
StepRole = Literal["qaDirector", "dean", "programCoordinator", "faculty", "universityAdmin"]
RunStatus = Literal["running", "approved", "returned", "cancelled"]


class StepIn(CamelModel):
    name: Name80
    role: StepRole


class TemplateIn(CamelModel):
    name: Name120
    target_type: TargetType
    steps: list[StepIn] = Field(min_length=1, max_length=6)
    active: bool = True


class TemplateOut(CamelModel):
    id: str
    name: str
    target_type: TargetType
    steps: list[StepIn]
    active: bool
    runs: int  # runs started from it
    created_by: str
    updated_at: datetime


class RunIn(CamelModel):
    template_id: uuid.UUID
    target_code: str = Field(default="", max_length=40)  # required unless the template's record type is "other"
    # Course chains: the offering, when the code names several (one course per term). Emma, re-review.
    course_id: uuid.UUID | None = None
    title: Title200


class DecisionIn(CamelModel):
    """Returning a step needs a reason (QA bug #10): the screen asked for one, now the API does too."""

    decision: Literal["approved", "returned"]  # before note: the note's check reads it
    # validate_default: an omitted note is checked too. A field validator, so the 422 names the field ("note").
    note: str = Field(default="", max_length=1000, validate_default=True)

    @field_validator("note")
    @classmethod
    def _a_reason_to_return(cls, note: str, info: ValidationInfo) -> str:
        if info.data.get("decision") == "returned" and not note.strip():
            raise ValueError("a reason is required to return a step")
        return note


class RunStepOut(CamelModel):
    position: int
    name: str
    role: StepRole
    decision: Literal["approved", "returned"] | None
    decided_by: str | None
    note: str
    decided_at: datetime | None


class RunOut(CamelModel):
    id: str
    code: str
    template_id: str
    template_name: str
    target_type: TargetType
    target_code: str
    title: str
    status: RunStatus
    current_step: int
    steps: list[RunStepOut]
    started_by: str
    started_by_id: str | None
    started_at: datetime
    finished_at: datetime | None
    can_decide: bool  # the current step waits for the caller's role, and they did not start the run
    can_cancel: bool  # running, and the caller started it or has the Administer right
