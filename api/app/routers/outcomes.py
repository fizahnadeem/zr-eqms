"""Programmes and outcomes (OBE-1, OBE-2). People see the programmes in their scope (services/scope.py); importing
a programme needs the Administer right; changing the mapping and importing marks need the Edit right and the course
in scope."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.core.permissions import Right
from app.core.plans import Feature
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import Administrator, CurrentPrincipal, csrf_protect, require, require_feature
from app.schemas.outcomes import MappingIn, MarksImportOut, MarksIn, ProgramDetail, ProgramImport, ProgramSummary
from app.services import marks as marks_service
from app.services import outcomes as outcomes_service
from app.services import scope as scope_service

router = APIRouter(
    prefix="/v1", tags=["outcomes"], dependencies=[Depends(csrf_protect), Depends(require_feature(Feature.OUTCOMES))]
)
Editor = Annotated[Principal, Depends(require(Right.EDIT))]


@router.get("/programs", response_model=list[ProgramSummary], response_model_by_alias=True)
async def list_programs(principal: CurrentPrincipal) -> list[ProgramSummary]:
    async with tenant_session(principal.university_id) as session:
        scope = await scope_service.load(session, principal)
        return [p for p in await outcomes_service.list_programs(session) if scope.sees_program(uuid.UUID(p.id))]


@router.get("/programs/{program_id}", response_model=ProgramDetail, response_model_by_alias=True)
async def get_program(program_id: uuid.UUID, principal: CurrentPrincipal) -> ProgramDetail:
    async with tenant_session(principal.university_id) as session:
        (await scope_service.load(session, principal)).check_sees_program(program_id)
        return await outcomes_service.program_detail(session, program_id)


@router.post("/programs", status_code=201, response_model=ProgramDetail, response_model_by_alias=True)
async def import_program(body: ProgramImport, admin: Administrator) -> ProgramDetail:
    async with tenant_session(admin.university_id) as session:
        program = await outcomes_service.import_program(session, admin.university_id, admin, body)
        return await outcomes_service.program_detail(session, program.id)


@router.put("/clos/{clo_id}/plos/{plo_id}", status_code=204)
async def set_mapping(clo_id: uuid.UUID, plo_id: uuid.UUID, body: MappingIn, editor: Editor) -> Response:
    async with tenant_session(editor.university_id) as session:
        scope = await scope_service.load(session, editor)
        await scope_service.check_course_change(session, scope, await scope_service.course_of_clo(session, clo_id))
        await outcomes_service.set_mapping(session, editor, clo_id, plo_id, body.level)
    return Response(status_code=204)


@router.post("/courses/{course_id}/marks", status_code=201, response_model=MarksImportOut, response_model_by_alias=True)
async def import_marks(course_id: uuid.UUID, body: MarksIn, editor: Editor) -> MarksImportOut:
    """All or nothing: any bad row refuses the file (422 invalid_marks, fields "row:<line>:<reason>")."""
    async with tenant_session(editor.university_id) as session:
        await scope_service.check_course_change(session, await scope_service.load(session, editor), course_id)
        rows, students = await marks_service.import_marks(session, editor, course_id, body.csv)
        course = await outcomes_service.course_out(session, course_id)
    return MarksImportOut(rows=rows, students=students, course=course)
