"""Roles and rights. Must match frontend/lib/permissions.ts (AUTH-2, docs/features/auth-and-roles.md)."""

from enum import StrEnum


class Role(StrEnum):
    QA_DIRECTOR = "qaDirector"
    DEAN = "dean"
    PROGRAM_COORDINATOR = "programCoordinator"
    FACULTY = "faculty"
    EXTERNAL_REVIEWER = "externalReviewer"
    UNIVERSITY_ADMIN = "universityAdmin"


class Right(StrEnum):
    EDIT = "edit"
    APPROVE = "approve"
    REVIEW = "review"
    ADMINISTER = "administer"


RIGHTS: dict[Right, frozenset[Role]] = {
    Right.EDIT: frozenset({Role.QA_DIRECTOR, Role.DEAN, Role.PROGRAM_COORDINATOR, Role.FACULTY}),
    Right.APPROVE: frozenset({Role.QA_DIRECTOR, Role.DEAN}),
    Right.REVIEW: frozenset({Role.QA_DIRECTOR, Role.DEAN, Role.PROGRAM_COORDINATOR}),
    Right.ADMINISTER: frozenset({Role.QA_DIRECTOR, Role.UNIVERSITY_ADMIN}),
}


def has_right(role: Role, right: Right) -> bool:
    return role in RIGHTS[right]
