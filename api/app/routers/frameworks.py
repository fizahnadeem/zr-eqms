"""Accreditation frameworks (ACC-1, ACC-2). Everyone in the university reads them; importing needs the Administer
right; asking the AI to evaluate a framework's criteria needs the Review right (AI-2)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.permissions import Right
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import Administrator, CurrentPrincipal, csrf_protect, require
from app.schemas.evaluation import EvaluateOut
from app.schemas.frameworks import FrameworkImport, FrameworkOut
from app.services import evaluation as evaluation_service
from app.services import frameworks as frameworks_service

router = APIRouter(prefix="/v1/frameworks", tags=["frameworks"], dependencies=[Depends(csrf_protect)])
Reviewer = Annotated[Principal, Depends(require(Right.REVIEW))]


@router.get("", response_model=list[FrameworkOut], response_model_by_alias=True)
async def list_frameworks(principal: CurrentPrincipal) -> list[FrameworkOut]:
    async with tenant_session(principal.university_id) as session:
        return await frameworks_service.list_frameworks(session)


@router.get("/{framework_id}", response_model=FrameworkOut, response_model_by_alias=True)
async def get_framework(framework_id: uuid.UUID, principal: CurrentPrincipal) -> FrameworkOut:
    async with tenant_session(principal.university_id) as session:
        return await frameworks_service.framework_detail(session, framework_id)


@router.post("", status_code=201, response_model=FrameworkOut, response_model_by_alias=True)
async def import_framework(body: FrameworkImport, admin: Administrator) -> FrameworkOut:
    async with tenant_session(admin.university_id) as session:
        framework = await frameworks_service.import_framework(session, admin.university_id, admin, body)
        return frameworks_service.to_out(framework, with_criteria=True)


@router.post("/{framework_id}/evaluate", status_code=202, response_model=EvaluateOut, response_model_by_alias=True)
async def evaluate_framework(framework_id: uuid.UUID, reviewer: Reviewer) -> EvaluateOut:
    """Queues one evaluation per criterion. Verdicts arrive as the worker finishes; each waits for review."""
    async with tenant_session(reviewer.university_id) as session:
        framework = await frameworks_service.get_framework(session, framework_id)
        target = f"{framework.code} {framework.version}"
        return await evaluation_service.queue_evaluation(session, reviewer, list(framework.criteria), target)
