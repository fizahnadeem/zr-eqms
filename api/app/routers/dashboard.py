"""The dashboard's aggregates (phase 11, slice 4) and insights. Anyone signed in; cards outside the plan come back
empty. The digest is an AI suggestion (plan feature "ai", Edit right like the assistant, since it spends model
tokens), rate-limited with the assistant and never stored."""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.errors import ApiError, rate_limited
from app.core.permissions import Right
from app.core.plans import Feature
from app.core.ratelimit import RateLimiter
from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, Now, csrf_protect, get_rate_limiter, require, require_feature
from app.schemas.dashboard import DashboardOut
from app.schemas.insights import DigestIn, DigestOut, InsightsOut
from app.services import assistant as assistant_service
from app.services import dashboard as dashboard_service
from app.services import insights as insights_service
from app.services import scope as scope_service

router = APIRouter(prefix="/v1/dashboard", tags=["dashboard"])
Limiter = Annotated[RateLimiter, Depends(get_rate_limiter)]


@router.get("", response_model=DashboardOut, response_model_by_alias=True)
async def dashboard(principal: CurrentPrincipal, current: Now) -> DashboardOut:
    async with tenant_session(principal.university_id) as session:
        scope = await scope_service.load(session, principal)
        return await dashboard_service.dashboard(session, principal, scope, current.date())


@router.get("/insights", response_model=InsightsOut, response_model_by_alias=True)
async def insights(principal: CurrentPrincipal, current: Now) -> InsightsOut:
    async with tenant_session(principal.university_id) as session:
        scope = await scope_service.load(session, principal)
        return InsightsOut(insights=await insights_service.insights(session, principal, scope, current.date()))


@router.post(
    "/insights/digest",
    response_model=DigestOut,
    response_model_by_alias=True,
    dependencies=[Depends(csrf_protect), Depends(require_feature(Feature.AI)), Depends(require(Right.EDIT))],
)
async def digest(body: DigestIn, principal: CurrentPrincipal, current: Now, limiter: Limiter) -> DigestOut:
    async with tenant_session(principal.university_id) as session:
        scope = await scope_service.load(session, principal)
        found = await insights_service.insights(session, principal, scope, current.date())
    if not found:
        raise ApiError(409, "no_insights")
    if not limiter.allow(f"assistant:{principal.user_id}", assistant_service.PER_HOUR, 3600):
        raise rate_limited(3600)
    reply = await assistant_service.ask(
        principal.university_id, "digest", body.locale, insights_service.facts(found), programs=None
    )
    status = "drafted" if reply.status == "drafted" else "rejected"
    return DigestOut(status=status, text=reply.text if status == "drafted" else "", model=reply.model, insights=found)
