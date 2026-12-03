"""AI usage for the caller's university (architecture 2.5: token usage recorded for every call). Counts only."""

from fastapi import APIRouter, Depends

from app.db.session import tenant_session
from app.routers.deps import Administrator, Now, csrf_protect
from app.schemas.evaluation import UsageOut
from app.services import evaluation as evaluation_service

router = APIRouter(prefix="/v1/ai", tags=["ai"], dependencies=[Depends(csrf_protect)])


@router.get("/usage", response_model=UsageOut, response_model_by_alias=True)
async def usage(admin: Administrator, current: Now) -> UsageOut:
    """The last 30 days, per task and model: calls, failures, tokens and average latency."""
    async with tenant_session(admin.university_id) as session:
        return await evaluation_service.usage(session, current.date())
