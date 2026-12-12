"""Academics JSON (phase 10, ACD-1). Matches frontend/features/academics/types.ts."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import Field, field_validator

from app.schemas.auth import CamelModel
from app.schemas.outcomes import Bloom

CurriculumStatus = Literal["draft", "submitted", "approved"]
QuestionStatus = Literal["draft", "reviewed", "approved"]
ResearchKind = Literal["journal", "conference", "book", "chapter", "patent", "other"]
WarningFlag = Literal["failedCourse", "missedAssessment", "fallingMarks", "lowAttendance", "inactive"]
WarningLevel = Literal["low", "medium", "high"]


def _text(value: str) -> str:
    return value.strip()


# Curriculum versions


class CurriculumIn(CamelModel):
    version: str = Field(min_length=1, max_length=40)
    effective_from: date
    changes: str = Field(default="", max_length=4000)
    steps: list[str] = Field(min_length=1, max_length=6)

    _strip = field_validator("version", "changes")(_text)

    @field_validator("steps")
    @classmethod
    def step_names(cls, steps: list[str]) -> list[str]:
        names = [step.strip() for step in steps]
        if any(not name or len(name) > 100 for name in names):
            raise ValueError("each step needs a name of at most 100 characters")
        if len({name.lower() for name in names}) != len(names):
            raise ValueError("step names must be different")
        return names


class ReturnIn(CamelModel):
    note: str = Field(min_length=1, max_length=1000)


class CurriculumStepOut(CamelModel):
    name: str
    done: bool
    done_by: str | None
    done_at: datetime | None


class CurriculumOut(CamelModel):
    id: str
    program_id: str
    version: str
    effective_from: date
    changes: str
    status: CurriculumStatus
    current: bool  # the approved version in force today (latest effective date not after today)
    return_note: str | None
    created_by: str
    created_at: datetime
    submitted_at: datetime | None
    approved_at: datetime | None
    steps: list[CurriculumStepOut]


# Question bank


class QuestionIn(CamelModel):
    clo_id: str
    text: str = Field(min_length=1, max_length=4000)
    bloom: Bloom
    marks: int = Field(ge=1, le=100)

    _strip = field_validator("text")(_text)


class QuestionOut(CamelModel):
    id: str
    course_id: str
    course_code: str
    clo_id: str
    clo_code: str
    text: str
    bloom: Bloom
    marks: int
    status: QuestionStatus
    author_id: str | None
    author: str
    reviewed_by: str | None
    approved_by: str | None
    updated_at: datetime


# Rubrics


class RubricCriterionIn(CamelModel):
    name: str = Field(min_length=1, max_length=200)
    weight: int = Field(ge=1, le=100)
    clo_id: str | None = None
    description: str = Field(default="", max_length=500)

    _strip = field_validator("name", "description")(_text)


class RubricIn(CamelModel):
    title: str = Field(min_length=1, max_length=200)
    criteria: list[RubricCriterionIn] = Field(min_length=1, max_length=12)

    _strip = field_validator("title")(_text)

    @field_validator("criteria")
    @classmethod
    def weights_total(cls, criteria: list[RubricCriterionIn]) -> list[RubricCriterionIn]:
        if sum(criterion.weight for criterion in criteria) != 100:
            raise ValueError("criterion weights must add up to 100")
        return criteria


class RubricCriterionOut(CamelModel):
    name: str
    weight: int
    clo_id: str | None
    clo_code: str | None
    description: str


class RubricOut(CamelModel):
    id: str
    course_id: str
    course_code: str
    title: str
    criteria: list[RubricCriterionOut]
    updated_by: str
    updated_at: datetime


# Faculty profiles


class ResearchItem(CamelModel):
    title: str = Field(min_length=1, max_length=300)
    year: int = Field(ge=1950, le=2100)
    kind: ResearchKind

    _strip = field_validator("title")(_text)


class FacultyProfileIn(CamelModel):
    rank: str = Field(default="", max_length=100)
    qualification: str = Field(default="", max_length=200)
    specialisation: str = Field(default="", max_length=200)
    teaching_hours: Decimal = Field(ge=0, le=80, max_digits=3, decimal_places=1)
    advisees: int = Field(default=0, ge=0, le=1000)
    research: list[ResearchItem] = Field(default_factory=list, max_length=50)

    _strip = field_validator("rank", "qualification", "specialisation")(_text)


class WorkloadLimitIn(CamelModel):
    workload_limit: Decimal = Field(ge=1, le=80, max_digits=3, decimal_places=1)


class TaughtCourse(CamelModel):
    code: str
    title: str
    term: str
    program_code: str


class FacultyProfileOut(CamelModel):
    user_id: str
    name: str
    role: str
    exists: bool  # false: the person has not filled in a profile yet (only returned for /faculty/me)
    rank: str
    qualification: str
    specialisation: str
    teaching_hours: float
    workload_limit: float
    advisees: int
    research: list[ResearchItem]
    courses: list[TaughtCourse]  # offerings this account teaches (courses.instructor_id)
    updated_at: datetime | None


# Early warnings


class WarningCourse(CamelModel):
    code: str
    term: str
    average: float | None  # None: attendance or Moodle activity only, no marks yet
    failed: bool
    missing: int  # assessments of the course this student has no mark for
    attendance: float | None = None  # percentage of sessions attended (attendance import)
    last_active: str | None = None  # last access to the linked Moodle course (ISO date)
    inactive: bool = False  # no access, or none for more than 14 days before the last read


class TermAverage(CamelModel):
    term: str
    average: float


class EarlyWarningOut(CamelModel):
    code: str  # "S-" and 8 characters of the pseudonymous reference: never the student id
    flags: list[WarningFlag]
    level: WarningLevel | None  # None: no flag
    courses: list[WarningCourse]
    terms: list[TermAverage]


class EarlyWarningsOut(CamelModel):
    program_id: str
    pass_threshold: int
    students: int  # distinct students with marks in the programme
    warnings: list[EarlyWarningOut]  # flagged students only, highest level first


class StudentLookupIn(CamelModel):
    student_id: str = Field(min_length=1, max_length=40)
