"""Managing role scope (phase 11, AUTH-2): colleges, a programme's college, a person's college or programmes, and a
course's instructor. Who may see and change what is decided in services/scope.py; this module only stores it.
Every change is audited with identifiers only."""

import uuid
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.principal import Principal
from app.models import College, Course, Program, User, UserProgram
from app.schemas.scoping import CollegeIn, CollegeOut, InstructorOption, MyScope, UserScopeIn
from app.services import audit
from app.services.audit import AuditAction
from app.services.scope import Scope

# Roles that can be named as a course's instructor: teaching staff, never External Reviewers or University Admins.
TEACHING_ROLES = frozenset({Role.FACULTY, Role.PROGRAM_COORDINATOR, Role.DEAN, Role.QA_DIRECTOR})


async def _audit(
    session: AsyncSession,
    actor: Principal,
    action: AuditAction,
    target_type: str,
    target_id: str,
    details: dict[str, Any] | None = None,
) -> None:
    await audit.record(
        session,
        action,
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type=target_type,
        target_id=target_id,
        details=details,
    )


async def list_colleges(session: AsyncSession) -> list[CollegeOut]:
    colleges = (await session.scalars(select(College).order_by(College.code))).all()
    rows = (await session.execute(select(Program.college_id, Program.id).where(Program.college_id.is_not(None)))).all()
    members: dict[uuid.UUID, list[str]] = {}
    for college_id, program_id in rows:
        if college_id is not None:
            members.setdefault(college_id, []).append(str(program_id))
    return [
        CollegeOut(id=str(c.id), code=c.code, name=c.name, program_ids=sorted(members.get(c.id, []))) for c in colleges
    ]


async def create_college(session: AsyncSession, actor: Principal, body: CollegeIn) -> None:
    taken = await session.scalar(
        select(func.count()).select_from(College).where(func.lower(College.code) == body.code.lower())
    )
    if taken:
        raise ApiError(409, "college_code_exists", ["code"])
    college = College(university_id=actor.university_id, code=body.code, name=body.name)
    session.add(college)
    await session.flush()
    await _audit(session, actor, "collegeCreated", "college", body.code)


async def _college(session: AsyncSession, college_id: uuid.UUID) -> College:
    college = await session.get(College, college_id)
    if college is None:
        raise ApiError(404, "college_not_found")
    return college


async def update_college(session: AsyncSession, actor: Principal, college_id: uuid.UUID, body: CollegeIn) -> None:
    college = await _college(session, college_id)
    clash = await session.scalar(
        select(func.count())
        .select_from(College)
        .where(func.lower(College.code) == body.code.lower(), College.id != college_id)
    )
    if clash:
        raise ApiError(409, "college_code_exists", ["code"])
    college.code, college.name = body.code, body.name
    await _audit(session, actor, "collegeUpdated", "college", body.code)


async def delete_college(session: AsyncSession, actor: Principal, college_id: uuid.UUID) -> None:
    """Its programmes and Dean lose the link (the database clears it); nothing else is deleted."""
    college = await _college(session, college_id)
    code = college.code
    await session.delete(college)
    await session.flush()
    await _audit(session, actor, "collegeDeleted", "college", code)


async def set_program_college(
    session: AsyncSession, actor: Principal, program_id: uuid.UUID, college_id: uuid.UUID | None
) -> None:
    program = await session.get(Program, program_id)
    if program is None:
        raise ApiError(404, "program_not_found")
    if college_id is not None:
        await _college(session, college_id)
    program.college_id = college_id
    await _audit(
        session,
        actor,
        "programCollegeChanged",
        "program",
        program.code,
        {"college": str(college_id) if college_id else None},
    )


async def set_user_scope(session: AsyncSession, actor: Principal, user_id: uuid.UUID, body: UserScopeIn) -> User:
    user = await session.get(User, user_id)
    if user is None:
        raise ApiError(404, "not_found")
    role = Role(user.role)
    if role == Role.DEAN:
        if body.program_ids:
            raise ApiError(422, "scope_not_applicable", ["programIds"])
        if body.college_id is not None:
            await _college(session, body.college_id)
        user.college_id = body.college_id
        details: dict[str, Any] = {"college": str(body.college_id) if body.college_id else None}
    elif role == Role.PROGRAM_COORDINATOR:
        if body.college_id is not None:
            raise ApiError(422, "scope_not_applicable", ["collegeId"])
        wanted = set(body.program_ids)
        found = set(await session.scalars(select(Program.id).where(Program.id.in_(wanted)))) if wanted else set()
        if found != wanted:
            raise ApiError(404, "program_not_found")
        await session.execute(delete(UserProgram).where(UserProgram.user_id == user.id))
        for program_id in sorted(wanted):
            session.add(UserProgram(university_id=user.university_id, user_id=user.id, program_id=program_id))
        details = {"programs": len(wanted)}
    else:
        raise ApiError(422, "scope_not_applicable")
    await session.flush()
    await _audit(session, actor, "scopeChanged", "user", str(user.id), details)
    return user


async def set_instructor(
    session: AsyncSession, actor: Principal, course_id: uuid.UUID, user_id: uuid.UUID | None
) -> None:
    course = await session.get(Course, course_id)
    if course is None:
        raise ApiError(404, "course_not_found")
    if user_id is None:
        course.instructor_id = None
    else:
        user = await session.get(User, user_id)
        if user is None or user.status == "suspended":
            raise ApiError(404, "user_not_found")
        if Role(user.role) not in TEACHING_ROLES:
            raise ApiError(422, "instructor_role", ["userId"])
        course.instructor_id, course.instructor = user.id, user.name
    try:
        await session.flush()
    except IntegrityError:
        raise ApiError(404, "user_not_found") from None
    await _audit(
        session, actor, "instructorAssigned", "course", course.code, {"user": str(user_id) if user_id else None}
    )


async def instructor_options(session: AsyncSession) -> list[InstructorOption]:
    """Active or invited accounts with a teaching role, by name: who can be picked as a course's instructor."""
    rows = await session.execute(
        select(User.id, User.name)
        .where(User.role.in_([r.value for r in TEACHING_ROLES]), User.status != "suspended")
        .order_by(User.name)
    )
    return [InstructorOption(id=str(row.id), name=row.name) for row in rows]


async def program_ids_by_user(session: AsyncSession) -> dict[uuid.UUID, list[str]]:
    rows = (await session.execute(select(UserProgram.user_id, UserProgram.program_id))).all()
    result: dict[uuid.UUID, list[str]] = {}
    for user_id, program_id in rows:
        result.setdefault(user_id, []).append(str(program_id))
    return result


def my_scope(scope: Scope) -> MyScope:
    return MyScope(
        whole=scope.whole,
        program_ids=sorted(str(p) for p in scope.programs),
        course_ids=sorted(str(c) for c in scope.courses),
        seen_program_ids=sorted(str(p) for p in scope.seen_programs),
    )
