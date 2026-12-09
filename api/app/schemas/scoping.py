"""Role scoping (phase 11, AUTH-2). Matches frontend/features/admin/types.ts (College, MyScope)."""

import uuid

from pydantic import Field, field_validator

from app.schemas.auth import CamelModel


class CollegeIn(CamelModel):
    code: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=200)

    @field_validator("code", "name")
    @classmethod
    def strip(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("empty")
        return value


class CollegeOut(CamelModel):
    id: str
    code: str
    name: str
    program_ids: list[str]


class ProgramCollegeIn(CamelModel):
    college_id: uuid.UUID | None


class UserScopeIn(CamelModel):
    """A Dean's college, or a Programme Coordinator's programmes. Other roles have no scope to set."""

    college_id: uuid.UUID | None = None
    program_ids: list[uuid.UUID] = Field(default_factory=list, max_length=100)


class InstructorIn(CamelModel):
    user_id: uuid.UUID | None


class InstructorOption(CamelModel):
    """An account that may teach a course: id and name only (data minimisation)."""

    id: str
    name: str


class ScopeProgram(CamelModel):
    id: str
    code: str
    name: str


class MyScope(CamelModel):
    """What the caller may see and change (services/scope.py). The frontend uses it only to decide what to show."""

    whole: bool
    program_ids: list[str]  # programmes they change
    course_ids: list[str]  # courses they change
    seen_program_ids: list[str]  # programmes they see
