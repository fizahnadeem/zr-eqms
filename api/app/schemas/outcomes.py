"""Outcomes JSON (OBE-1, OBE-2). Matches frontend/features/outcomes/types.ts.

Import format: docs/features/outcomes.md.
"""

from datetime import date, datetime
from typing import Literal

from pydantic import Field, field_validator, model_validator

from app.schemas.auth import CamelModel

CODE = r"^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$"
COURSE_CODE = r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,29}$"
Bloom = Literal["remember", "understand", "apply", "analyze", "evaluate", "create"]
MAX_MARKS_CSV_BYTES = 2 * 1024 * 1024
MAX_MARK_ROWS = 20_000


def _unique(codes: list[str], what: str) -> None:
    if len(set(codes)) != len(codes):
        raise ValueError(f"{what} codes must be unique")


class PeoIn(CamelModel):
    code: str = Field(pattern=CODE)
    statement: str = Field(min_length=1, max_length=1000)


class PloIn(CamelModel):
    code: str = Field(pattern=CODE)
    statement: str = Field(min_length=1, max_length=1000)
    bloom: Bloom = "apply"
    target: int = Field(default=70, ge=0, le=100)
    peos: list[str] = Field(default_factory=list, max_length=20)


class CloIn(CamelModel):
    code: str = Field(pattern=CODE)
    statement: str = Field(min_length=1, max_length=1000)
    target: int = Field(default=70, ge=0, le=100)
    plos: dict[str, int] = Field(default_factory=dict)

    @field_validator("plos")
    @classmethod
    def levels(cls, plos: dict[str, int]) -> dict[str, int]:
        if any(level not in (0, 1, 2, 3) for level in plos.values()):
            raise ValueError("mapping levels are 0 to 3")
        return plos


class CourseIn(CamelModel):
    code: str = Field(pattern=COURSE_CODE)
    title: str = Field(min_length=1, max_length=200)
    term: str = Field(min_length=1, max_length=40)
    instructor: str = Field(default="", max_length=200)
    clos: list[CloIn] = Field(min_length=1, max_length=30)

    @field_validator("clos")
    @classmethod
    def unique_clos(cls, clos: list[CloIn]) -> list[CloIn]:
        _unique([clo.code for clo in clos], "CLO")
        return clos


class ProgramImport(CamelModel):
    code: str = Field(pattern=CODE)
    name: str = Field(min_length=1, max_length=200)
    pass_threshold: int = Field(default=50, ge=1, le=100)
    peos: list[PeoIn] = Field(default_factory=list, max_length=20)
    plos: list[PloIn] = Field(min_length=1, max_length=30)
    courses: list[CourseIn] = Field(default_factory=list, max_length=300)

    @model_validator(mode="after")
    def references(self) -> "ProgramImport":
        _unique([peo.code for peo in self.peos], "PEO")
        _unique([plo.code for plo in self.plos], "PLO")
        _unique([f"{course.code}|{course.term}" for course in self.courses], "course offering")
        peos = {peo.code for peo in self.peos}
        plos = {plo.code for plo in self.plos}
        if any(code not in peos for plo in self.plos for code in plo.peos):
            raise ValueError("a PLO names an unknown PEO")
        if any(code not in plos for course in self.courses for clo in course.clos for code in clo.plos):
            raise ValueError("a CLO maps to an unknown PLO")
        return self


class ProgramSummary(CamelModel):
    id: str
    code: str
    name: str
    course_count: int


class PeoOut(CamelModel):
    id: str | None = None  # phase 11: to edit the statement
    code: str
    statement: str


class PloOut(CamelModel):
    id: str
    code: str
    statement: str
    bloom: str
    target: int
    peos: list[str]
    attainment: float | None  # programme PLO attainment, one decimal; None until a mapped CLO has marks
    attained: bool | None


class CloOut(CamelModel):
    id: str
    code: str
    statement: str
    target: int
    contributions: dict[str, int]  # PLO code -> level 1-3
    students: int
    attainment: float | None
    attained: bool | None


class CourseOut(CamelModel):
    id: str
    code: str
    title: str
    term: str
    instructor: str
    instructor_id: str | None = None  # phase 11: the instructor's account (role scoping)
    clos: list[CloOut]
    plo_attainment: dict[str, float]  # PLO code -> course PLO attainment, PLOs with data only
    last_import: datetime | None
    marks_rows: int
    students: int  # distinct students with marks


class TrendPoint(CamelModel):
    term: str
    starts_on: date | None = None  # phase 11: from the term's dates, when set
    attainment: float
    plos: dict[str, float]


class ProgramDetail(CamelModel):
    id: str
    code: str
    name: str
    pass_threshold: int
    peos: list[PeoOut]
    plos: list[PloOut]
    courses: list[CourseOut]
    trend: list[TrendPoint]


class OutcomePatch(CamelModel):
    """Phase 11: edit a PEO's statement, or a PLO's or CLO's statement and target. Omitted fields stay. Codes, Bloom
    levels and mappings are not changed here; rules R1 to R9 are unchanged."""

    statement: str | None = Field(default=None, min_length=1, max_length=1000)
    target: int | None = Field(default=None, ge=1, le=100)


class TermIn(CamelModel):
    starts_on: date
    ends_on: date | None = None


class TermOut(CamelModel):
    """A term named by the university's courses, with its dates when set. Ordered by start date, undated last."""

    name: str
    starts_on: date | None
    ends_on: date | None
    courses: int


class MappingIn(CamelModel):
    level: int = Field(ge=0, le=3)


class MarksIn(CamelModel):
    csv: str = Field(min_length=1, max_length=MAX_MARKS_CSV_BYTES)


class MarksImportOut(CamelModel):
    rows: int
    students: int
    course: CourseOut
