"""Academics (phase 10, ACD-1): curriculum versions, question bank, rubrics, faculty profiles and early warnings.

All of it comes with the plans that include outcomes (Pro, Enterprise). Reading is open to every role except where
noted: External Reviewers do not see the question bank, and early warnings need the Review right.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Right
from app.core.plans import Feature
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import Administrator, CurrentPrincipal, Now, csrf_protect, require, require_feature
from app.schemas.academics import (
    CurriculumIn,
    CurriculumOut,
    EarlyWarningOut,
    EarlyWarningsOut,
    FacultyProfileIn,
    FacultyProfileOut,
    QuestionIn,
    QuestionOut,
    ReturnIn,
    RubricIn,
    RubricOut,
    StudentLookupIn,
    WorkloadLimitIn,
)
from app.services import academics
from app.services import scope as scope_service

router = APIRouter(
    prefix="/v1",
    tags=["academics"],
    dependencies=[Depends(csrf_protect), Depends(require_feature(Feature.OUTCOMES))],
)
Editor = Annotated[Principal, Depends(require(Right.EDIT))]
Reviewer = Annotated[Principal, Depends(require(Right.REVIEW))]
Approver = Annotated[Principal, Depends(require(Right.APPROVE))]


async def _curriculum_scope(session: AsyncSession, principal: Principal, version_id: uuid.UUID) -> None:
    program_id = await scope_service.program_of_curriculum(session, version_id)
    if program_id is not None:
        (await scope_service.load(session, principal)).check_program(program_id)


async def _question_scope(session: AsyncSession, principal: Principal, question_id: uuid.UUID) -> None:
    course_id = await scope_service.course_of_question(session, question_id)
    await scope_service.check_course_change(session, await scope_service.load(session, principal), course_id)


async def _rubric_scope(session: AsyncSession, principal: Principal, rubric_id: uuid.UUID) -> None:
    course_id = await scope_service.course_of_rubric(session, rubric_id)
    await scope_service.check_course_change(session, await scope_service.load(session, principal), course_id)


# Curriculum versions


@router.get("/programs/{program_id}/curriculum", response_model=list[CurriculumOut], response_model_by_alias=True)
async def list_curriculum(program_id: uuid.UUID, principal: CurrentPrincipal, current: Now) -> list[CurriculumOut]:
    async with tenant_session(principal.university_id) as session:
        (await scope_service.load(session, principal)).check_sees_program(program_id)
        return await academics.list_curriculum(session, program_id, current.date())


@router.post(
    "/programs/{program_id}/curriculum", status_code=201, response_model=CurriculumOut, response_model_by_alias=True
)
async def create_curriculum(program_id: uuid.UUID, body: CurriculumIn, editor: Editor, current: Now) -> CurriculumOut:
    async with tenant_session(editor.university_id) as session:
        (await scope_service.load(session, editor)).check_program(program_id)
        version_id = await academics.create_curriculum(session, editor, program_id, body)
        return await academics.curriculum_out(session, version_id, current.date())


@router.put("/curriculum/{version_id}", response_model=CurriculumOut, response_model_by_alias=True)
async def update_curriculum(version_id: uuid.UUID, body: CurriculumIn, editor: Editor, current: Now) -> CurriculumOut:
    async with tenant_session(editor.university_id) as session:
        await _curriculum_scope(session, editor, version_id)
        await academics.update_curriculum(session, editor, version_id, body)
        await session.flush()
        return await academics.curriculum_out(session, version_id, current.date())


@router.delete("/curriculum/{version_id}", status_code=204)
async def delete_curriculum(version_id: uuid.UUID, editor: Editor) -> Response:
    async with tenant_session(editor.university_id) as session:
        await _curriculum_scope(session, editor, version_id)
        await academics.delete_curriculum(session, editor, version_id)
    return Response(status_code=204)


@router.post("/curriculum/{version_id}/submit", response_model=CurriculumOut, response_model_by_alias=True)
async def submit_curriculum(version_id: uuid.UUID, editor: Editor, current: Now) -> CurriculumOut:
    async with tenant_session(editor.university_id) as session:
        await _curriculum_scope(session, editor, version_id)
        await academics.submit_curriculum(session, editor, version_id, current)
        await session.flush()
        return await academics.curriculum_out(session, version_id, current.date())


@router.post("/curriculum/{version_id}/approve-step", response_model=CurriculumOut, response_model_by_alias=True)
async def approve_step(version_id: uuid.UUID, approver: Approver, current: Now) -> CurriculumOut:
    async with tenant_session(approver.university_id) as session:
        await _curriculum_scope(session, approver, version_id)
        await academics.approve_step(session, approver, version_id, current)
        await session.flush()
        return await academics.curriculum_out(session, version_id, current.date())


@router.post("/curriculum/{version_id}/return", response_model=CurriculumOut, response_model_by_alias=True)
async def return_curriculum(version_id: uuid.UUID, body: ReturnIn, approver: Approver, current: Now) -> CurriculumOut:
    async with tenant_session(approver.university_id) as session:
        await _curriculum_scope(session, approver, version_id)
        await academics.return_curriculum(session, approver, version_id, body.note)
        await session.flush()
        return await academics.curriculum_out(session, version_id, current.date())


# Question bank


@router.get("/programs/{program_id}/questions", response_model=list[QuestionOut], response_model_by_alias=True)
async def list_questions(program_id: uuid.UUID, principal: CurrentPrincipal) -> list[QuestionOut]:
    async with tenant_session(principal.university_id) as session:
        (await scope_service.load(session, principal)).check_sees_program(program_id)
        return await academics.list_questions(session, principal, program_id)


@router.post(
    "/courses/{course_id}/questions", status_code=201, response_model=QuestionOut, response_model_by_alias=True
)
async def add_question(course_id: uuid.UUID, body: QuestionIn, editor: Editor, current: Now) -> QuestionOut:
    async with tenant_session(editor.university_id) as session:
        await scope_service.check_course_change(session, await scope_service.load(session, editor), course_id)
        question_id = await academics.add_question(session, editor, course_id, body, current)
        return await academics.question_out(session, question_id)


@router.put("/questions/{question_id}", response_model=QuestionOut, response_model_by_alias=True)
async def update_question(question_id: uuid.UUID, body: QuestionIn, editor: Editor, current: Now) -> QuestionOut:
    async with tenant_session(editor.university_id) as session:
        await _question_scope(session, editor, question_id)
        await academics.update_question(session, editor, question_id, body, current)
        await session.flush()
        return await academics.question_out(session, question_id)


@router.post("/questions/{question_id}/review", response_model=QuestionOut, response_model_by_alias=True)
async def review_question(question_id: uuid.UUID, reviewer: Reviewer, current: Now) -> QuestionOut:
    async with tenant_session(reviewer.university_id) as session:
        await _question_scope(session, reviewer, question_id)
        await academics.review_question(session, reviewer, question_id, current)
        await session.flush()
        return await academics.question_out(session, question_id)


@router.post("/questions/{question_id}/approve", response_model=QuestionOut, response_model_by_alias=True)
async def approve_question(question_id: uuid.UUID, approver: Approver, current: Now) -> QuestionOut:
    async with tenant_session(approver.university_id) as session:
        await _question_scope(session, approver, question_id)
        await academics.approve_question(session, approver, question_id, current)
        await session.flush()
        return await academics.question_out(session, question_id)


@router.delete("/questions/{question_id}", status_code=204)
async def delete_question(question_id: uuid.UUID, editor: Editor) -> Response:
    async with tenant_session(editor.university_id) as session:
        await _question_scope(session, editor, question_id)
        await academics.delete_question(session, editor, question_id)
    return Response(status_code=204)


# Rubrics


@router.get("/programs/{program_id}/rubrics", response_model=list[RubricOut], response_model_by_alias=True)
async def list_rubrics(program_id: uuid.UUID, principal: CurrentPrincipal) -> list[RubricOut]:
    async with tenant_session(principal.university_id) as session:
        (await scope_service.load(session, principal)).check_sees_program(program_id)
        return await academics.list_rubrics(session, program_id)


@router.post("/courses/{course_id}/rubrics", status_code=201, response_model=RubricOut, response_model_by_alias=True)
async def create_rubric(course_id: uuid.UUID, body: RubricIn, editor: Editor, current: Now) -> RubricOut:
    async with tenant_session(editor.university_id) as session:
        await scope_service.check_course_change(session, await scope_service.load(session, editor), course_id)
        rubric_id = await academics.create_rubric(session, editor, course_id, body, current)
        return await academics.rubric_out(session, rubric_id)


@router.put("/rubrics/{rubric_id}", response_model=RubricOut, response_model_by_alias=True)
async def update_rubric(rubric_id: uuid.UUID, body: RubricIn, editor: Editor, current: Now) -> RubricOut:
    async with tenant_session(editor.university_id) as session:
        await _rubric_scope(session, editor, rubric_id)
        await academics.update_rubric(session, editor, rubric_id, body, current)
        await session.flush()
        return await academics.rubric_out(session, rubric_id)


@router.delete("/rubrics/{rubric_id}", status_code=204)
async def delete_rubric(rubric_id: uuid.UUID, editor: Editor) -> Response:
    async with tenant_session(editor.university_id) as session:
        await _rubric_scope(session, editor, rubric_id)
        await academics.delete_rubric(session, editor, rubric_id)
    return Response(status_code=204)


# Faculty profiles


@router.get("/faculty", response_model=list[FacultyProfileOut], response_model_by_alias=True)
async def list_faculty(principal: CurrentPrincipal) -> list[FacultyProfileOut]:
    async with tenant_session(principal.university_id) as session:
        return await academics.list_faculty(session)


@router.get("/faculty/me", response_model=FacultyProfileOut, response_model_by_alias=True)
async def my_profile(principal: CurrentPrincipal) -> FacultyProfileOut:
    async with tenant_session(principal.university_id) as session:
        return await academics.my_profile(session, principal)


@router.put("/faculty/me", response_model=FacultyProfileOut, response_model_by_alias=True)
async def save_my_profile(body: FacultyProfileIn, principal: CurrentPrincipal, current: Now) -> FacultyProfileOut:
    async with tenant_session(principal.university_id) as session:
        await academics.save_my_profile(session, principal, body, current)
        await session.flush()
        return await academics.my_profile(session, principal)


@router.put("/faculty/{user_id}/workload-limit", response_model=FacultyProfileOut, response_model_by_alias=True)
async def set_workload_limit(
    user_id: uuid.UUID, body: WorkloadLimitIn, admin: Administrator, current: Now
) -> FacultyProfileOut:
    async with tenant_session(admin.university_id) as session:
        return await academics.set_workload_limit(session, admin, user_id, body.workload_limit, current)


# Early warnings


@router.get("/programs/{program_id}/early-warnings", response_model=EarlyWarningsOut, response_model_by_alias=True)
async def early_warnings(program_id: uuid.UUID, reviewer: Reviewer) -> EarlyWarningsOut:
    async with tenant_session(reviewer.university_id) as session:
        (await scope_service.load(session, reviewer)).check_sees_program(program_id)
        return await academics.early_warnings(session, program_id)


@router.post(
    "/programs/{program_id}/early-warnings/lookup", response_model=EarlyWarningOut, response_model_by_alias=True
)
async def lookup_student(program_id: uuid.UUID, body: StudentLookupIn, reviewer: Reviewer) -> EarlyWarningOut:
    async with tenant_session(reviewer.university_id) as session:
        (await scope_service.load(session, reviewer)).check_sees_program(program_id)
        return await academics.lookup_student(session, reviewer, program_id, body.student_id)
