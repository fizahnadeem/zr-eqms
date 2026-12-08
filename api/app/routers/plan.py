"""A university's plan, usage and invoices (COM-1, phase 10), read-only, for its administrators. Changes are made
by the zircomium Super Admin; universities ask by email."""

from fastapi import APIRouter, Depends

from app.db.session import tenant_session
from app.routers.deps import Administrator, csrf_protect
from app.schemas.billing import MyPlanOut
from app.services import billing

router = APIRouter(prefix="/v1/plan", tags=["plan"], dependencies=[Depends(csrf_protect)])


@router.get("", response_model=MyPlanOut, response_model_by_alias=True)
async def my_plan(admin: Administrator) -> MyPlanOut:
    async with tenant_session(admin.university_id) as session:
        return await billing.my_plan(session, admin.university_id)
