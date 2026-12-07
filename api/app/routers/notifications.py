"""The top bar's bell: what needs attention, for the signed-in person (services/notifications.py)."""

from fastapi import APIRouter, Depends

from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, Now, csrf_protect
from app.schemas.notifications import NotificationOut
from app.services import notifications

router = APIRouter(prefix="/v1/notifications", tags=["notifications"], dependencies=[Depends(csrf_protect)])


@router.get("", response_model=list[NotificationOut], response_model_by_alias=True)
async def list_notifications(principal: CurrentPrincipal, current: Now) -> list[NotificationOut]:
    async with tenant_session(principal.university_id) as session:
        return await notifications.for_principal(session, principal, current.date())
