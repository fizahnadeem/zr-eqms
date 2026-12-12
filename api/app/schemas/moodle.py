"""Moodle connector and LMS signals (phase 11, slice 10). docs/features/moodle-integration.md."""

from typing import Literal

from pydantic import Field, SecretStr

from app.schemas.auth import CamelModel

StudentField = Literal["idnumber", "username"]
SyncSource = Literal["api", "nightly", "xml"]
SkipReason = Literal["no_idnumber", "not_convention", "clo_unknown", "no_range", "not_percent"]
MAX_XML_BYTES = 2 * 1024 * 1024
MAX_ATTENDANCE_CSV_BYTES = 1024 * 1024


class MoodleConnectionIn(CamelModel):
    base_url: str = Field(min_length=8, max_length=300)
    token: SecretStr | None = Field(default=None, max_length=200)  # required the first time; omitted keeps it
    student_field: StudentField = "idnumber"


class MoodleConnectionOut(CamelModel):
    connected: bool
    base_url: str = ""
    student_field: StudentField = "idnumber"
    site_name: str = ""
    release: str = ""
    missing_functions: list[str] = Field(default_factory=list)
    checked_at: str | None = None
    updated_by: str = ""


class SkippedItem(CamelModel):
    item: str
    reason: SkipReason


class SyncRunOut(CamelModel):
    id: str
    source: SyncSource
    status: Literal["ok", "failed"]
    error_code: str | None
    rows: int
    students: int
    without_number: int
    skipped: list[SkippedItem]
    requested_by: str
    started_at: str


class MoodleCourseLinkIn(CamelModel):
    short_name: str = Field(min_length=1, max_length=255)


class MoodleCourseOut(CamelModel):
    connected: bool
    linked: bool
    moodle_course_id: int | None = None
    short_name: str = ""
    linked_by: str = ""
    runs: list[SyncRunOut] = Field(default_factory=list)


class PreviewAssessment(CamelModel):
    assessment: str
    clo: str
    students: int


class PreviewOut(CamelModel):
    rows: int
    students: int
    without_number: int
    skipped: list[SkippedItem]
    assessments: list[PreviewAssessment]


class MoodleXmlIn(CamelModel):
    xml: str = Field(min_length=1, max_length=MAX_XML_BYTES)


class AttendanceIn(CamelModel):
    csv: str = Field(min_length=1, max_length=MAX_ATTENDANCE_CSV_BYTES)


class AttendanceOut(CamelModel):
    rows: int
