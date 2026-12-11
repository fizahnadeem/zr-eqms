"""Role scoping (phase 11, AUTH-2): colleges, a programme's college, a person's scope and a course's instructor.

Administrators (QA Director, University Admin) manage colleges and people's scope. A course's instructor is set by
someone with the Review right whose scope includes the course. ``GET /v1/me/scope`` tells the frontend what to show;
the API checks scope itself on every change (services/scope.py).
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.core.permissions import Right
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import Administrator, CurrentPrincipal, Now, csrf_protect, require
from app.schemas.scoping import (
    CollegeIn,
    CollegeOut,
    InstructorIn,
    InstructorOption,
    MyScope,
    ProgramCollegeIn,
    UserScopeIn,
)
from app.schemas.users import UserOut
from app.services import scope as scope_service
from app.services import scoping
from app.services import users as users_service

router = APIRouter(prefix="/v1", tags=["scoping"], dependencies=[Depends(csrf_protect)])
Reviewer = Annotated[Principal, Depends(require(Right.REVIEW))]


@router.get("/me/scope", response_model=MyScope, response_model_by_alias=True)
async def my_scope(principal: CurrentPrincipal) -> MyScope:
    async with tenant_session(principal.university_id) as session:
        return scoping.my_scope(await scope_service.load(session, principal))


@router.get("/instructors", response_model=list[InstructorOption], response_model_by_alias=True)
async def list_instructors(reviewer: Reviewer) -> list[InstructorOption]:
    """Who may be picked as a course's instructor: teaching-role accounts, id and name only. Review right."""
    async with tenant_session(reviewer.university_id) as session:
        return await scoping.instructor_options(session)


@router.get("/colleges", response_model=list[CollegeOut], response_model_by_alias=True)
async def list_colleges(principal: CurrentPrincipal) -> list[CollegeOut]:
    async with tenant_session(principal.university_id) as session:
        return await scoping.list_colleges(session)


@router.post("/colleges", status_code=201, response_model=list[CollegeOut], response_model_by_alias=True)
async def create_college(body: CollegeIn, admin: Administrator) -> list[CollegeOut]:
    async with tenant_session(admin.university_id) as session:
        await scoping.create_college(session, admin, body)
        return await scoping.list_colleges(session)


@router.put("/colleges/{college_id}", response_model=list[CollegeOut], response_model_by_alias=True)
async def update_college(college_id: uuid.UUID, body: CollegeIn, admin: Administrator) -> list[CollegeOut]:
    async with tenant_session(admin.university_id) as session:
        await scoping.update_college(session, admin, college_id, body)
        return await scoping.list_colleges(session)


@router.delete("/colleges/{college_id}", status_code=204)
async def delete_college(college_id: uuid.UUID, admin: Administrator) -> Response:
    async with tenant_session(admin.university_id) as session:
        await scoping.delete_college(session, admin, college_id)
    return Response(status_code=204)


@router.put("/programs/{program_id}/college", status_code=204)
async def set_program_college(program_id: uuid.UUID, body: ProgramCollegeIn, admin: Administrator) -> Response:
    async with tenant_session(admin.university_id) as session:
        await scoping.set_program_college(session, admin, program_id, body.college_id)
    return Response(status_code=204)


@router.put("/users/{user_id}/scope", response_model=UserOut, response_model_by_alias=True)
async def set_user_scope(user_id: uuid.UUID, body: UserScopeIn, admin: Administrator, current: Now) -> UserOut:
    async with tenant_session(admin.university_id) as session:
        user = await scoping.set_user_scope(session, admin, user_id, body)
        programs = (await scoping.program_ids_by_user(session)).get(user.id, [])
        return users_service.to_out(user, current, programs)


@router.put("/courses/{course_id}/instructor", status_code=204)
async def set_instructor(course_id: uuid.UUID, body: InstructorIn, reviewer: Reviewer) -> Response:
    async with tenant_session(reviewer.university_id) as session:
        await scope_service.check_course_change(session, await scope_service.load(session, reviewer), course_id)
        await scoping.set_instructor(session, reviewer, course_id, body.user_id)
    return Response(status_code=204)
