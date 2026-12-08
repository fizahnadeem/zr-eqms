"""One criterion: its AI verdict and human reviews (AI-2, AI-3). Everyone in the university reads; asking for an
evaluation and recording a decision need the Review right. Another university's criterion is a 404."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.permissions import Right
from app.core.plans import Feature
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, csrf_protect, require, require_feature
from app.schemas.evaluation import CriterionDetail, EvaluateOut, ReviewIn
from app.services import evaluation as evaluation_service

router = APIRouter(prefix="/v1/criteria", tags=["criteria"], dependencies=[Depends(csrf_protect)])
Reviewer = Annotated[Principal, Depends(require(Right.REVIEW))]


@router.get("/{criterion_id}", response_model=CriterionDetail, response_model_by_alias=True)
async def get_criterion(criterion_id: uuid.UUID, principal: CurrentPrincipal) -> CriterionDetail:
    async with tenant_session(principal.university_id) as session:
        return await evaluation_service.detail(session, criterion_id)


@router.post(
    "/{criterion_id}/evaluate",
    status_code=202,
    response_model=EvaluateOut,
    response_model_by_alias=True,
    dependencies=[Depends(require_feature(Feature.AI))],
)
async def evaluate_criterion(criterion_id: uuid.UUID, reviewer: Reviewer) -> EvaluateOut:
    async with tenant_session(reviewer.university_id) as session:
        criterion = await evaluation_service.get_criterion(session, criterion_id)
        return await evaluation_service.queue_evaluation(session, reviewer, [criterion], criterion.code)


@router.post("/{criterion_id}/reviews", status_code=201, response_model=CriterionDetail, response_model_by_alias=True)
async def review_criterion(criterion_id: uuid.UUID, body: ReviewIn, reviewer: Reviewer) -> CriterionDetail:
    async with tenant_session(reviewer.university_id) as session:
        return await evaluation_service.review(session, reviewer, criterion_id, body)
