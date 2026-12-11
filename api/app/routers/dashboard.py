"""The dashboard's aggregates (phase 11, slice 4). Anyone signed in; cards outside the plan come back empty."""

from fastapi import APIRouter

from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, Now
from app.schemas.dashboard import DashboardOut
from app.services import dashboard as dashboard_service
from app.services import scope as scope_service

router = APIRouter(prefix="/v1/dashboard", tags=["dashboard"])


@router.get("", response_model=DashboardOut, response_model_by_alias=True)
async def dashboard(principal: CurrentPrincipal, current: Now) -> DashboardOut:
    async with tenant_session(principal.university_id) as session:
        scope = await scope_service.load(session, principal)
        return await dashboard_service.dashboard(session, principal, scope, current.date())
