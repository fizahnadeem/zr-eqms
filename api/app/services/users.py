"""User administration within one university (AUTH-2). Runs in tenant_session(), so row-level security
keeps every query inside the caller's university: another university's user is simply not found."""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from sqlalchemy import Select, func, select, tuple_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.principal import Principal
from app.core.security import normalize_email
from app.db.session import auth_session
from app.models import AuditLog, User, UserStatus
from app.schemas.users import AuditEntryOut, InviteUser, UpdateUser, UserOut
from app.services import access, audit, billing, scoping

AUDIT_PAGE = 200


def to_out(user: User, now: datetime, program_ids: list[str] | None = None) -> UserOut:
    return UserOut(
        id=str(user.id),
        name=user.name,
        email=user.email,
        role=Role(user.role),
        program=user.program or "",
        status=user.status,
        last_active=user.last_login_at or user.created_at,
        access_expires_on=access.last_day(user.access_expires_at),
        access_expired=access.is_expired(user.access_expires_at, now),
        sso_linked=user.sso_subject is not None,
        college_id=str(user.college_id) if user.college_id else None,
        program_ids=program_ids or [],
    )


async def list_users(session: AsyncSession, now: datetime) -> list[UserOut]:
    users = (await session.execute(select(User).order_by(User.name))).scalars().all()
    programs = await scoping.program_ids_by_user(session)
    return [to_out(user, now, programs.get(user.id)) for user in users]


async def invite(session: AsyncSession, actor: Principal, body: InviteUser, now: datetime) -> User:
    email = normalize_email(body.email)
    if email is None:
        raise ApiError(422, "invalid_request", ["email"])
    settings, today = get_settings(), now.date()
    expires_at: datetime | None
    if body.role == Role.EXTERNAL_REVIEWER and body.access_expires_on is None:
        expires_at = access.default_reviewer_end(today, settings)
    else:
        expires_at = access.checked_end(body.role, body.access_expires_on, today, settings)
    await billing.check_seat(session, actor.university_id)
    # Checked first (security review): a refused insert would put the address in a database error report. The
    # sign-in role looks across universities; the IntegrityError below stays for two invitations at once.
    async with auth_session() as lookup:
        taken = await lookup.scalar(select(func.count()).select_from(User).where(User.email == email))
    if taken:
        # Same answer whether the address is in this university or another: no cross-university hints.
        raise ApiError(409, "email_unavailable")
    user = User(
        university_id=actor.university_id,
        email=email,
        name=body.name.strip(),
        role=body.role.value,
        program=(body.program or "").strip() or None,
        status=UserStatus.INVITED.value,
        access_expires_at=expires_at,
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
        details={"role": user.role, "accessExpiresOn": _day(user.access_expires_at)},
    )
    return user


def _day(expires_at: datetime | None) -> str | None:
    day = access.last_day(expires_at)
    return day.isoformat() if day else None


async def _audit(
    session: AsyncSession,
    actor: Principal,
    action: audit.AuditAction,
    user: User,
    details: Mapping[str, str | None] | None = None,
) -> None:
    await audit.record(
        session,
        action,
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type="user",
        target_id=str(user.id),
        details=dict(details) if details is not None else None,
    )


async def update(session: AsyncSession, actor: Principal, user_id: uuid.UUID, body: UpdateUser, now: datetime) -> User:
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
    await _set_end(session, actor, user, body, now)
    if body.status == "suspended" and user.status != UserStatus.SUSPENDED:
        user.status = UserStatus.SUSPENDED.value
        await _audit(session, actor, "accountSuspended", user)
    elif body.status == "active" and user.status == UserStatus.SUSPENDED:
        await billing.check_seat(session, actor.university_id)
        user.status = (UserStatus.ACTIVE if user.last_login_at else UserStatus.INVITED).value
        await _audit(session, actor, "accountReactivated", user)
    await session.flush()
    return user


async def _set_end(session: AsyncSession, actor: Principal, user: User, body: UpdateUser, now: datetime) -> None:
    """Applies a requested end of access, and keeps every external reviewer time-limited (phase 9)."""
    settings, today, role = get_settings(), now.date(), Role(user.role)
    if "access_expires_on" in body.model_fields_set:
        expires_at = access.checked_end(role, body.access_expires_on, today, settings)
    elif role == Role.EXTERNAL_REVIEWER and not access.reviewer_end_ok(user.access_expires_at, today, settings):
        # Became a reviewer (or kept an end that a reviewer may not have): the default reviewer period applies.
        expires_at = access.default_reviewer_end(today, settings)
    else:
        return
    if expires_at == user.access_expires_at:
        return
    details = {"from": _day(user.access_expires_at), "to": _day(expires_at)}
    user.access_expires_at = expires_at
    await _audit(session, actor, "accessChanged", user, details)


@dataclass(frozen=True)
class AuditFilter:
    """Audit log filters (phase 11, slice 4). Dates are UTC days, inclusive. `before` is the id of the last entry of
    the previous page: the next page starts after it (newest first)."""

    action: str | None = None
    actor: str | None = None  # part of the actor's name, any case
    target_type: str | None = None
    since: date | None = None
    until: date | None = None
    before: uuid.UUID | None = None


def _filtered(query: Select[Any], where: AuditFilter) -> Select[Any]:
    if where.action:
        query = query.where(AuditLog.action == where.action)
    if where.actor:
        escaped = where.actor.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query = query.where(AuditLog.actor_label.ilike(f"%{escaped}%", escape="\\"))
    if where.target_type:
        query = query.where(AuditLog.target_type == where.target_type)
    if where.since:
        query = query.where(AuditLog.created_at >= datetime.combine(where.since, time.min, UTC))
    if where.until:
        query = query.where(AuditLog.created_at < datetime.combine(where.until + timedelta(days=1), time.min, UTC))
    return query


async def audit_entries(
    session: AsyncSession, where: AuditFilter | None = None, limit: int = AUDIT_PAGE
) -> list[AuditEntryOut]:
    where = where or AuditFilter()
    query = _filtered(select(AuditLog), where)
    if where.before is not None:
        anchor = await session.get(AuditLog, where.before)
        if anchor is not None:
            query = query.where(tuple_(AuditLog.created_at, AuditLog.id) < tuple_(anchor.created_at, anchor.id))
    query = query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit)
    rows = (await session.execute(query)).scalars()
    return [
        AuditEntryOut(
            id=str(row.id),
            at=row.created_at,
            actor=row.actor_label,
            action=row.action,
            target=row.target_id,
            target_type=row.target_type,
        )
        for row in rows
    ]
