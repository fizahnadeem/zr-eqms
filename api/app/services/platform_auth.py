"""The Super Admin's sign-in (REG-1, COM-1): an emailed single-use link plus a code from an authenticator app.

Separate from university sign-in: its own tables, its own cookie, and no university. Same rules as AUTH-1: links
work once, expire, are stored as hashes; every failure returns None so the API gives one generic answer.
Runs on the eqms_auth role (auth_session()).
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import encryption, totp
from app.core.config import get_settings
from app.core.security import new_token, same_secret, token_hash
from app.models import PlatformAdmin, PlatformLoginToken, PlatformSession
from app.services import audit
from app.services.auth import MAX_TOKEN_LENGTH, SessionPolicy


@dataclass(frozen=True)
class PlatformSignedIn:
    admin: PlatformAdmin
    session: PlatformSession


@dataclass(frozen=True)
class IssuedPlatformSession:
    session_token: str
    csrf_token: str
    signed_in: PlatformSignedIn


async def eligible_admin(session: AsyncSession, email: str) -> PlatformAdmin | None:
    admin = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.email == email))).scalar_one_or_none()
    return admin if admin is not None and admin.status == "active" else None


async def issue_login_token(session: AsyncSession, admin: PlatformAdmin, now: datetime, lifetime: timedelta) -> str:
    token = new_token()
    session.add(PlatformLoginToken(token_hash=token_hash(token), admin_id=admin.id, expires_at=now + lifetime))
    return token


async def redeem(
    session: AsyncSession, token: str, code: str, now: datetime, policy: SessionPolicy
) -> IssuedPlatformSession | None:
    """Link and code together. A wrong code uses the link up, so guessing needs a new email each time."""
    if not token or len(token) > MAX_TOKEN_LENGTH:
        return None
    admin_id = (
        await session.execute(
            update(PlatformLoginToken)
            .where(
                PlatformLoginToken.token_hash == token_hash(token),
                PlatformLoginToken.used_at.is_(None),
                PlatformLoginToken.expires_at > now,
            )
            .values(used_at=now)
            .returning(PlatformLoginToken.admin_id)
        )
    ).scalar_one_or_none()
    if admin_id is None:
        return None
    admin = await session.get(PlatformAdmin, admin_id, with_for_update=True)
    if admin is None or admin.status != "active":
        return None
    try:
        secret = encryption.keyring(get_settings()).decrypt(admin.totp_secret, "totp", str(admin.id))
    except (encryption.EncryptionKeyMissing, encryption.SecretUnreadable):
        return None  # a plain or unreadable key never signs anyone in (O-7)
    step = totp.verify(secret, code, now, admin.last_totp_step)
    if step is None:
        return None
    admin.last_totp_step = step
    admin.last_login_at = now
    session_token, csrf_token = new_token(), new_token()
    record = PlatformSession(
        token_hash=token_hash(session_token),
        csrf_hash=token_hash(csrf_token),
        admin_id=admin.id,
        last_seen_at=now,
        expires_at=now + policy.absolute,
    )
    session.add(record)
    await session.flush()
    await audit.record(
        session,
        "platformSignedIn",
        university_id=None,
        actor_id=admin.id,
        actor_label=label(admin),
        target_type="platformAdmin",
        target_id=str(admin.id),
    )
    return IssuedPlatformSession(session_token, csrf_token, PlatformSignedIn(admin, record))


def label(admin: PlatformAdmin) -> str:
    """How a Super Admin appears in audit logs, including the universities' own."""
    return f"{admin.name} (zircomium)"


async def resolve_session(
    session: AsyncSession, session_token: str | None, now: datetime, policy: SessionPolicy
) -> PlatformSignedIn | None:
    if not session_token or len(session_token) > MAX_TOKEN_LENGTH:
        return None
    record = (
        await session.execute(select(PlatformSession).where(PlatformSession.token_hash == token_hash(session_token)))
    ).scalar_one_or_none()
    if record is None or record.revoked_at is not None or record.expires_at <= now:
        return None
    if now - record.last_seen_at > policy.idle:
        return None
    admin = await session.get(PlatformAdmin, record.admin_id)
    if admin is None or admin.status != "active":
        return None
    if now - record.last_seen_at > timedelta(seconds=60):
        record.last_seen_at = now
    return PlatformSignedIn(admin, record)


def csrf_ok(signed_in: PlatformSignedIn, header_value: str | None) -> bool:
    return bool(header_value) and same_secret(token_hash(header_value or ""), signed_in.session.csrf_hash)


async def rotate_csrf(session: AsyncSession, signed_in: PlatformSignedIn) -> str:
    csrf = new_token()
    await session.execute(
        update(PlatformSession).where(PlatformSession.id == signed_in.session.id).values(csrf_hash=token_hash(csrf))
    )
    return csrf


async def end_session(session: AsyncSession, signed_in: PlatformSignedIn, now: datetime) -> None:
    await session.execute(
        update(PlatformSession).where(PlatformSession.id == signed_in.session.id).values(revoked_at=now)
    )
    await audit.record(
        session,
        "platformSignedOut",
        university_id=None,
        actor_id=signed_in.admin.id,
        actor_label=label(signed_in.admin),
        target_type="platformAdmin",
        target_id=str(signed_in.admin.id),
    )
