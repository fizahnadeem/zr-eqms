"""User administration within one university (AUTH-2). Runs in tenant_session(), so row-level security
keeps every query inside the caller's university: another university's user is simply not found."""

import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.principal import Principal
from app.core.security import normalize_email
from app.models import AuditLog, User, UserStatus
from app.schemas.users import AuditEntryOut, InviteUser, UpdateUser, UserOut
from app.services import audit

AUDIT_PAGE = 200


def to_out(user: User) -> UserOut:
    return UserOut(
        id=str(user.id),
        name=user.name,
        email=user.email,
        role=Role(user.role),
        program=user.program or "",
        status=user.status,
        last_active=user.last_login_at or user.created_at,
    )


async def list_users(session: AsyncSession) -> list[UserOut]:
    users = (await session.execute(select(User).order_by(User.name))).scalars().all()
    return [to_out(user) for user in users]


async def invite(session: AsyncSession, actor: Principal, body: InviteUser) -> User:
    email = normalize_email(body.email)
    if email is None:
        raise ApiError(422, "invalid_request", ["email"])
    user = User(
        university_id=actor.university_id,
        email=email,
        name=body.name.strip(),
        role=body.role.value,
        program=(body.program or "").strip() or None,
        status=UserStatus.INVITED.value,
    )
    session.add(user)
    try:
        async with session.begin_nested():
            await session.flush()
    except IntegrityError:
        # Same answer whether the address is in this university or another: no cross-university hints.
        raise ApiError(409, "email_unavailable") from None
    await session.refresh(user)
    await audit.record(
        session,
        "userInvited",
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type="user",
        target_id=str(user.id),
        details={"role": user.role},
    )
    return user


async def _audit(
    session: AsyncSession,
    actor: Principal,
    action: audit.AuditAction,
    user: User,
    details: dict[str, str] | None = None,
) -> None:
    await audit.record(
        session,
        action,
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type="user",
        target_id=str(user.id),
        details=details,
    )


async def update(session: AsyncSession, actor: Principal, user_id: uuid.UUID, body: UpdateUser) -> User:
    user = await session.get(User, user_id)
    if user is None:
        raise ApiError(404, "not_found")
    if user.id == actor.user_id:
        # Prevents an administrator from locking everyone out by demoting or suspending themselves.
        raise ApiError(409, "cannot_change_self")
    if body.role is not None and body.role.value != user.role:
        details = {"from": user.role, "to": body.role.value}
        user.role = body.role.value
        await _audit(session, actor, "roleChanged", user, details)
    if body.status == "suspended" and user.status != UserStatus.SUSPENDED:
        user.status = UserStatus.SUSPENDED.value
        await _audit(session, actor, "accountSuspended", user)
    elif body.status == "active" and user.status == UserStatus.SUSPENDED:
        user.status = (UserStatus.ACTIVE if user.last_login_at else UserStatus.INVITED).value
        await _audit(session, actor, "accountReactivated", user)
    await session.flush()
    return user


async def audit_entries(session: AsyncSession) -> list[AuditEntryOut]:
    rows = (await session.execute(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(AUDIT_PAGE))).scalars()
    return [
        AuditEntryOut(id=str(row.id), at=row.created_at, actor=row.actor_label, action=row.action, target=row.target_id)
        for row in rows
    ]
