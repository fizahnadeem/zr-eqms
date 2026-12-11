"""Quality operations JSON (phase 8: ACC-3, SUR-1, KPI-1, AUD-1). Matches frontend/features/{accreditation,surveys,
kpis,audits}/live-types.ts and types.ts. Details: docs/features/{accreditation,surveys,kpis,audits}.md."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import Field, field_validator, model_validator

from app.schemas.auth import CamelModel

SurveyStatus = Literal["draft", "open", "closed"]
Audience = Literal["students", "alumni", "employers", "faculty"]
QuestionType = Literal["rating", "single", "text"]
SurveyLocale = Literal["en", "ar", "ur"]
KpiCategory = Literal["teaching", "research", "students", "governance"]
KpiUnit = Literal["percent", "number", "ratio"]
Direction = Literal["higher", "lower"]
Frequency = Literal["monthly", "termly", "annual"]
OwnerRole = Literal["qaDirector", "dean", "programCoordinator", "faculty", "universityAdmin"]
AuditKind = Literal["internal", "external"]
AuditStatus = Literal["planned", "inProgress", "completed"]
FindingSource = Literal["audit", "kpi", "survey"]
Severity = Literal["major", "minor", "observation"]
FindingStatus = Literal["open", "actionPlanned", "verifying", "closed"]
ActionStatus = Literal["todo", "inProgress", "done"]
EVIDENCE_CODE = r"^EV-\d{3,6}$"
MAX_SURVEY_QUESTIONS = 40


# --- Self-study (ACC-3) ---------------------------------------------------------------------------------------


class SectionIn(CamelModel):
    content: str = Field(max_length=20_000)


class SectionOut(CamelModel):
    criterion_id: str
    content: str
    citations: list[str]
    missing_citations: list[str]  # cited codes with no evidence record (deleted, or a typo)
    status: Literal["empty", "draft", "approved"]
    updated_by: str | None
    updated_at: datetime | None
    approved_by: str | None
    approved_at: datetime | None


class SectionSummary(CamelModel):
    criterion_id: str
    status: Literal["draft", "approved"]
    citations: int
    updated_at: datetime


# --- Surveys (SUR-1) ------------------------------------------------------------------------------------------


class LocalizedIn(CamelModel):
    en: str = Field(min_length=1, max_length=500)
    ar: str = Field(default="", max_length=500)
    ur: str = Field(default="", max_length=500)


class OptionIn(CamelModel):
    value: str = Field(pattern=r"^[a-z0-9-]{1,40}$")
    label: LocalizedIn


class QuestionIn(CamelModel):
    id: str = Field(pattern=r"^q[0-9a-z-]{1,30}$")
    type: QuestionType
    prompt: LocalizedIn
    options: list[OptionIn] = Field(default_factory=list, max_length=12)
    required: bool = False

    @model_validator(mode="after")
    def options_match_type(self) -> "QuestionIn":
        if self.type == "single":
            values = [option.value for option in self.options]
            if len(values) < 2 or len(set(values)) != len(values):
                raise ValueError("a single-choice question needs two or more distinct options")
        elif self.options:
            raise ValueError("only single-choice questions have options")
        return self


class SurveyIn(CamelModel):
    title: LocalizedIn
    audience: Audience
    closes_on: date | None = None
    questions: list[QuestionIn] = Field(min_length=1, max_length=MAX_SURVEY_QUESTIONS)

    @field_validator("questions")
    @classmethod
    def unique_ids(cls, questions: list[QuestionIn]) -> list[QuestionIn]:
        ids = [question.id for question in questions]
        if len(set(ids)) != len(ids):
            raise ValueError("question ids must be unique")
        return questions


class SurveyStatusIn(CamelModel):
    status: SurveyStatus


class SurveyOut(CamelModel):
    id: str
    token: str
    title: dict[str, str]
    audience: str
    status: str
    closes_on: date | None
    questions: list[dict[str, object]]
    responses: int
    created_at: datetime


class PublicSurveyOut(CamelModel):
    """What a respondent sees: no id, no counts."""

    token: str
    title: dict[str, str]
    status: str
    closes_on: date | None
    questions: list[dict[str, object]]


class ResponseIn(CamelModel):
    language: SurveyLocale = "en"
    answers: dict[str, int | str] = Field(max_length=MAX_SURVEY_QUESTIONS)


class QuestionResult(CamelModel):
    question_id: str
    type: str
    answered: int
    mean: float | None = None  # rating, one decimal
    counts: dict[str, int] = Field(default_factory=dict)  # rating 1-5 or option value -> count
    texts: list[str] = Field(default_factory=list)  # newest first, at most 50


class SurveyResults(CamelModel):
    survey_id: str
    responses: int
    by_language: dict[str, int]
    questions: list[QuestionResult]


# --- KPIs (KPI-1) ---------------------------------------------------------------------------------------------


class KpiIn(CamelModel):
    code: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$")
    name: str = Field(min_length=1, max_length=200)
    category: KpiCategory
    unit: KpiUnit
    direction: Direction = "higher"
    target: float = Field(ge=-1_000_000, le=1_000_000)
    frequency: Frequency = "termly"
    owner_role: OwnerRole = "qaDirector"


class KpiPatch(CamelModel):
    """Phase 11: change a KPI's definition. Omitted fields stay. The code and the unit stay (history uses them)."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    category: KpiCategory | None = None
    direction: Direction | None = None
    target: float | None = Field(default=None, ge=-1_000_000, le=1_000_000)
    frequency: Frequency | None = None
    owner_role: OwnerRole | None = None


class KpiValueIn(CamelModel):
    period: str = Field(min_length=1, max_length=40)
    value: float = Field(ge=-1_000_000, le=1_000_000)
    note: str = Field(default="", max_length=500)


class KpiPoint(CamelModel):
    period: str
    value: float
    note: str
    recorded_by: str
    recorded_at: datetime


class KpiOut(CamelModel):
    id: str
    code: str
    name: str
    category: str
    unit: str
    direction: str
    target: float
    frequency: str
    owner_role: str
    values: list[KpiPoint]
    latest: float | None
    on_target: bool | None
    open_findings: int
    retired_at: datetime | None = None  # phase 11: retired KPIs keep their history and take no new values


# --- Audits, findings and actions (AUD-1) ---------------------------------------------------------------------


class AuditIn(CamelModel):
    title: str = Field(min_length=1, max_length=200)
    scope: str = Field(default="", max_length=1000)
    kind: AuditKind = "internal"
    planned_on: date
    lead_name: str = Field(min_length=1, max_length=200)
    program_id: uuid.UUID | None = None  # phase 11: the programme audited; empty is university-wide


class AuditStatusIn(CamelModel):
    status: AuditStatus


class AuditOut(CamelModel):
    id: str
    title: str
    scope: str
    kind: str
    planned_on: date
    lead_name: str
    status: str
    program_id: str | None = None
    findings: int
    open_findings: int


class FindingIn(CamelModel):
    source: FindingSource
    source_id: str  # the audit, KPI or survey id
    severity: Severity
    statement: str = Field(min_length=1, max_length=2000)


class FindingPatch(CamelModel):
    root_cause: str | None = Field(default=None, max_length=2000)
    severity: Severity | None = None


class ActionIn(CamelModel):
    """owner_id (phase 11) links an account, whose name becomes the label and who gets reminders; owner_name alone
    is a typed label for someone without an account."""

    title: str = Field(min_length=1, max_length=500)
    owner_name: str | None = Field(default=None, min_length=1, max_length=200)
    owner_id: uuid.UUID | None = None
    due_on: date


class OwnerOption(CamelModel):
    id: str
    name: str


class ActionPatch(CamelModel):
    status: ActionStatus | None = None
    owner_id: uuid.UUID | None = None  # phase 11: hand the action to another account
    evidence_code: str | None = Field(default=None, pattern=EVIDENCE_CODE)
    completion_note: str | None = Field(default=None, max_length=1000)


class CloseIn(CamelModel):
    note: str = Field(min_length=1, max_length=2000)


class ActionOut(CamelModel):
    id: str
    finding_id: str
    finding_code: str
    title: str
    owner_name: str
    owner_id: str | None = None
    due_on: date
    status: str
    evidence_code: str | None
    completion_note: str
    completed_by: str | None
    completed_at: datetime | None
    overdue: bool


class EventOut(CamelModel):
    kind: str
    detail: dict[str, object]
    actor: str
    at: datetime


class SourceOut(CamelModel):
    type: str
    id: str
    label: str
    # KPI source only: the KPI's position against target now, for the effectiveness check.
    target: float | None = None
    latest: float | None = None
    on_target: bool | None = None
    measured_since_raised: bool | None = None


class FindingOut(CamelModel):
    id: str
    code: str
    severity: str
    statement: str
    status: str
    source: SourceOut
    root_cause: str
    verification_note: str
    raised_by: str
    created_at: datetime
    closed_by: str | None
    closed_at: datetime | None
    actions: list[ActionOut]
    events: list[EventOut]


class FindingSummary(CamelModel):
    id: str
    code: str
    severity: str
    statement: str
    status: str
    source: str
    source_label: str
    actions_done: int
    actions_total: int
    created_at: datetime
