"""Pilot status for the university's administrators (phase 9): data mode, the approval in force, access end."""

from fastapi import APIRouter, Depends

from app.core.config import get_settings
from app.db.session import tenant_session
from app.routers.deps import Administrator, csrf_protect
from app.schemas.pilot import PilotOut
from app.services import pilot as pilot_service

router = APIRouter(prefix="/v1", tags=["pilot"], dependencies=[Depends(csrf_protect)])


@router.get("/pilot", response_model=PilotOut, response_model_by_alias=True)
async def pilot_status(admin: Administrator) -> PilotOut:
    async with tenant_session(admin.university_id) as session:
        return await pilot_service.status(session, get_settings(), admin.university_id)
