"""Accreditation frameworks (ACC-1, ACC-2). Everyone in the university reads them; asking the AI to evaluate a
framework's criteria needs the Review right (AI-2). Since REG-1 (phase 10) a university cannot import frameworks:
the Super Admin activates its regulators' framework versions (routers/platform.py), and only active ones are
visible here (row-level security, migration 0010)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.permissions import Right
from app.core.plans import Feature
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, Now, csrf_protect, require, require_feature
from app.schemas.evaluation import EvaluateOut
from app.schemas.frameworks import FrameworkOut
from app.schemas.mock_review import MockReviewOut
from app.services import evaluation as evaluation_service
from app.services import frameworks as frameworks_service
from app.services import mock_review as mock_review_service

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


@router.post(
    "/{framework_id}/evaluate",
    status_code=202,
    response_model=EvaluateOut,
    response_model_by_alias=True,
    dependencies=[Depends(require_feature(Feature.AI))],
)
async def evaluate_framework(framework_id: uuid.UUID, reviewer: Reviewer) -> EvaluateOut:
    """Queues one evaluation per criterion. Verdicts arrive as the worker finishes; each waits for review."""
    async with tenant_session(reviewer.university_id) as session:
        framework = await frameworks_service.get_framework(session, framework_id)
        target = f"{framework.code} {framework.version}"
        return await evaluation_service.queue_evaluation(session, reviewer, list(framework.criteria), target)


@router.get("/{framework_id}/mock-review", response_model=MockReviewOut, response_model_by_alias=True)
async def mock_review(framework_id: uuid.UUID, principal: CurrentPrincipal, current: Now) -> MockReviewOut:
    """ACC-4 (phase 11): reviewer questions from the framework's actual weaknesses. Read-only, no AI, nothing stored."""
    async with tenant_session(principal.university_id) as session:
        return await mock_review_service.review(session, framework_id, current.date())
