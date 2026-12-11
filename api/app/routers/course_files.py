"""Course files (CRS-1). Everyone in the university reads them; the checklist and report need the Edit right;
approval needs the Approve right."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.core.permissions import Right
from app.core.plans import Feature
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, Now, csrf_protect, require, require_feature
from app.schemas.course_files import (
    CourseFileDetail,
    CourseFileSummary,
    DraftIn,
    ItemIn,
    ReopenIn,
    ReportDraft,
    ReportIn,
)
from app.services import course_files as course_files_service
from app.services import outcomes as outcomes_service
from app.services import scope as scope_service

router = APIRouter(
    prefix="/v1/course-files",
    tags=["course-files"],
    dependencies=[Depends(csrf_protect), Depends(require_feature(Feature.OUTCOMES))],
)
Editor = Annotated[Principal, Depends(require(Right.EDIT))]
Approver = Annotated[Principal, Depends(require(Right.APPROVE))]


@router.get("", response_model=list[CourseFileSummary], response_model_by_alias=True)
async def list_course_files(principal: CurrentPrincipal) -> list[CourseFileSummary]:
    async with tenant_session(principal.university_id) as session:
        scope = await scope_service.load(session, principal)
        return [f for f in await course_files_service.list_course_files(session) if scope.sees_course(uuid.UUID(f.id))]


@router.get("/{course_id}", response_model=CourseFileDetail, response_model_by_alias=True)
async def get_course_file(course_id: uuid.UUID, principal: CurrentPrincipal) -> CourseFileDetail:
    async with tenant_session(principal.university_id) as session:
        (await scope_service.load(session, principal)).check_sees_course(course_id)
        outcomes = await outcomes_service.course_out(session, course_id)
        return await course_files_service.detail(session, course_id, outcomes)


@router.patch("/{course_id}/items/{key}", status_code=204)
async def set_item(course_id: uuid.UUID, key: str, body: ItemIn, editor: Editor, current: Now) -> Response:
    async with tenant_session(editor.university_id) as session:
        await scope_service.check_course_change(session, await scope_service.load(session, editor), course_id)
        await course_files_service.set_item(session, editor, course_id, key, body.done, current, body.evidence_code)
    return Response(status_code=204)


@router.put("/{course_id}/report", status_code=204)
async def save_report(course_id: uuid.UUID, body: ReportIn, editor: Editor, current: Now) -> Response:
    async with tenant_session(editor.university_id) as session:
        await scope_service.check_course_change(session, await scope_service.load(session, editor), course_id)
        await course_files_service.save_report(session, editor, course_id, body.narrative, body.sources, current)
    return Response(status_code=204)


@router.post("/{course_id}/report/draft", response_model=ReportDraft, response_model_by_alias=True)
async def draft_report(course_id: uuid.UUID, body: DraftIn, editor: Editor) -> ReportDraft:
    """Generated from the attainment figures; nothing is stored until the editor saves the report."""
    async with tenant_session(editor.university_id) as session:
        await scope_service.check_course_change(session, await scope_service.load(session, editor), course_id)
        outcomes = await outcomes_service.course_out(session, course_id)
    return course_files_service.draft(outcomes, body.locale)


@router.post("/{course_id}/reopen", status_code=204)
async def reopen(course_id: uuid.UUID, body: ReopenIn, approver: Approver, current: Now) -> Response:
    """Phase 11: reopen an approved course file with a note (Approve right, course in scope)."""
    async with tenant_session(approver.university_id) as session:
        await scope_service.check_course_change(session, await scope_service.load(session, approver), course_id)
        await course_files_service.reopen(session, approver, course_id, body.note, current)
    return Response(status_code=204)


@router.post("/{course_id}/report/approve", status_code=204)
async def approve_report(course_id: uuid.UUID, approver: Approver, current: Now) -> Response:
    async with tenant_session(approver.university_id) as session:
        await scope_service.check_course_change(session, await scope_service.load(session, approver), course_id)
        await course_files_service.approve(session, approver, course_id, current)
    return Response(status_code=204)
