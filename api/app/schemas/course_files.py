"""Course files JSON (CRS-1). Matches frontend/features/course-files/types.ts."""

from datetime import datetime
from typing import Literal

from pydantic import Field

from app.schemas.auth import CamelModel
from app.schemas.outcomes import CourseOut

ReportStatus = Literal["empty", "drafted", "approved"]


class CourseFileSummary(CamelModel):
    id: str  # the course offering's id
    code: str
    title: str
    term: str
    program: str
    instructor: str
    items_done: int
    items_total: int
    required_remaining: int
    report_status: ReportStatus


class ChecklistItemOut(CamelModel):
    key: str
    required: bool
    done: bool
    done_by: str | None
    done_at: datetime | None


class CourseFileDetail(CourseFileSummary):
    items: list[ChecklistItemOut]
    outcomes: CourseOut
    narrative: str
    sources: list[str]
    approved_by: str | None
    approved_at: datetime | None


class ItemIn(CamelModel):
    done: bool


class ReportIn(CamelModel):
    narrative: str = Field(max_length=20_000)
    sources: list[str] = Field(default_factory=list, max_length=50)


class DraftIn(CamelModel):
    locale: Literal["en", "ar"] = "en"


class ReportDraft(CamelModel):
    narrative: str
    sources: list[str]
