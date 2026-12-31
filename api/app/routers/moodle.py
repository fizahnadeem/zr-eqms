"""Moodle connector and attendance (phase 11, slice 10). The University Admin (Administer right) connects the site;
course editors (Edit right, course in scope) link a course, preview, sync and import Moodle's XML export or an
attendance CSV. Outcomes plan. docs/features/moodle-integration.md."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import Right, has_right
from app.core.plans import Feature
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import Administrator, csrf_protect, require, require_feature
from app.schemas.moodle import (
    AttendanceIn,
    AttendanceOut,
    MoodleConnectionIn,
    MoodleConnectionOut,
    MoodleCourseLinkIn,
    MoodleCourseOut,
    MoodleXmlIn,
    PreviewOut,
    SyncRunOut,
)
from app.services import moodle as moodle_service
from app.services import scope as scope_service

router = APIRouter(
    prefix="/v1", tags=["moodle"], dependencies=[Depends(csrf_protect), Depends(require_feature(Feature.OUTCOMES))]
)
Editor = Annotated[Principal, Depends(require(Right.EDIT))]


@router.get("/integrations/moodle", response_model=MoodleConnectionOut, response_model_by_alias=True)
async def get_connection(admin: Administrator) -> MoodleConnectionOut:
    async with tenant_session(admin.university_id) as session:
        return await moodle_service.get_connection(session, admin.university_id)


@router.put("/integrations/moodle", response_model=MoodleConnectionOut, response_model_by_alias=True)
async def save_connection(body: MoodleConnectionIn, admin: Administrator) -> MoodleConnectionOut:
    """Checks the site and token first (422 moodle_token_invalid, 502 moodle_unreachable); the token is never
    returned."""
    async with tenant_session(admin.university_id) as session:
        return await moodle_service.save_connection(session, admin, body)


@router.post("/integrations/moodle/test", response_model=MoodleConnectionOut, response_model_by_alias=True)
async def test_connection(admin: Administrator) -> MoodleConnectionOut:
    async with tenant_session(admin.university_id) as session:
        return await moodle_service.test_connection(session, admin.university_id)


@router.delete("/integrations/moodle", status_code=204)
async def delete_connection(admin: Administrator) -> Response:
    async with tenant_session(admin.university_id) as session:
        await moodle_service.delete_connection(session, admin)
    return Response(status_code=204)


async def _check(session: AsyncSession, editor: Principal, course_id: uuid.UUID) -> None:
    await scope_service.check_course_change(session, await scope_service.load(session, editor), course_id)


@router.get("/courses/{course_id}/moodle", response_model=MoodleCourseOut, response_model_by_alias=True)
async def course_status(course_id: uuid.UUID, editor: Editor) -> MoodleCourseOut:
    async with tenant_session(editor.university_id) as session:
        await _check(session, editor, course_id)
        return await moodle_service.course_status(session, editor.university_id, course_id)


@router.put("/courses/{course_id}/moodle", response_model=MoodleCourseOut, response_model_by_alias=True)
async def link_course(course_id: uuid.UUID, body: MoodleCourseLinkIn, editor: Editor) -> MoodleCourseOut:
    """Finds the Moodle course by its short name (404 moodle_course_not_found). Linking decides where a course's
    marks come from, so it needs the Review right or a whole-university role, not only the course's Edit right
    (security review): Faculty are refused with 403."""
    async with tenant_session(editor.university_id) as session:
        scope = await scope_service.load(session, editor)
        if not (scope.whole or has_right(editor.role, Right.REVIEW)):
            raise ApiError(403, "forbidden")
        await _check(session, editor, course_id)
        await moodle_service.link_course(session, editor, course_id, body.short_name)
        return await moodle_service.course_status(session, editor.university_id, course_id)


@router.delete("/courses/{course_id}/moodle", status_code=204)
async def unlink_course(course_id: uuid.UUID, editor: Editor) -> Response:
    async with tenant_session(editor.university_id) as session:
        await _check(session, editor, course_id)
        await moodle_service.unlink_course(session, editor, course_id)
    return Response(status_code=204)


@router.post("/courses/{course_id}/moodle/preview", response_model=PreviewOut, response_model_by_alias=True)
async def preview(course_id: uuid.UUID, editor: Editor) -> PreviewOut:
    async with tenant_session(editor.university_id) as session:
        await _check(session, editor, course_id)
        return await moodle_service.preview(session, editor.university_id, course_id)


@router.post("/courses/{course_id}/moodle/sync", response_model=SyncRunOut, response_model_by_alias=True)
async def sync(course_id: uuid.UUID, editor: Editor) -> SyncRunOut:
    """A failed pull is kept as a failed run, then the error is returned."""
    try:
        async with tenant_session(editor.university_id) as session:
            await _check(session, editor, course_id)
            return await moodle_service.sync(session, editor.university_id, course_id, editor.user_id, editor.name)
    except ApiError as error:
        await moodle_service.record_failure(
            editor.university_id, course_id, "api", (editor.user_id, editor.name), error.code
        )
        raise


@router.post(
    "/courses/{course_id}/marks/moodle-xml", status_code=201, response_model=SyncRunOut, response_model_by_alias=True
)
async def import_xml(course_id: uuid.UUID, body: MoodleXmlIn, editor: Editor) -> SyncRunOut:
    async with tenant_session(editor.university_id) as session:
        await _check(session, editor, course_id)
        return await moodle_service.import_xml(session, editor, course_id, body.xml)


@router.post(
    "/courses/{course_id}/attendance", status_code=201, response_model=AttendanceOut, response_model_by_alias=True
)
async def import_attendance(course_id: uuid.UUID, body: AttendanceIn, editor: Editor) -> AttendanceOut:
    """All or nothing (422 invalid_attendance, fields "row:<line>:<reason>"); replaces the course's attendance."""
    async with tenant_session(editor.university_id) as session:
        await _check(session, editor, course_id)
        return AttendanceOut(rows=await moodle_service.import_attendance(session, editor, course_id, body.csv))
