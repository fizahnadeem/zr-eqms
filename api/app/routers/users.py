"""Users and audit log for the caller's university (AUTH-2). QA Director and University Admin only."""

import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends

from app.adapters.notifier import Notifier, deliver
from app.core.config import get_settings
from app.db.session import tenant_session
from app.routers.deps import Administrator, Now, csrf_protect, get_notifier
from app.schemas.users import AuditEntryOut, InviteUser, UpdateUser, UserOut
from app.services import emails
from app.services import users as users_service

router = APIRouter(prefix="/v1", tags=["users"], dependencies=[Depends(csrf_protect)])


@router.get("/users", response_model=list[UserOut], response_model_by_alias=True)
async def list_users(admin: Administrator, current: Now) -> list[UserOut]:
    async with tenant_session(admin.university_id) as session:
        return await users_service.list_users(session, current)


@router.post("/users", status_code=201, response_model=UserOut, response_model_by_alias=True)
async def invite_user(
    body: InviteUser,
    admin: Administrator,
    background: BackgroundTasks,
    notifier: Annotated[Notifier, Depends(get_notifier)],
    current: Now,
) -> UserOut:
    async with tenant_session(admin.university_id) as session:
        user = await users_service.invite(session, admin, body, current)
        result = users_service.to_out(user, current)
    sign_in = f"{get_settings().public_url}/sign-in"
    background.add_task(deliver, notifier, emails.invitation(user.email, admin.university_name, sign_in))
    return result


@router.patch("/users/{user_id}", response_model=UserOut, response_model_by_alias=True)
async def update_user(user_id: uuid.UUID, body: UpdateUser, admin: Administrator, current: Now) -> UserOut:
    async with tenant_session(admin.university_id) as session:
        user = await users_service.update(session, admin, user_id, body, current)
        return users_service.to_out(user, current)


@router.get("/audit-log", response_model=list[AuditEntryOut], response_model_by_alias=True)
async def audit_log(admin: Administrator) -> list[AuditEntryOut]:
    async with tenant_session(admin.university_id) as session:
        return await users_service.audit_entries(session)
