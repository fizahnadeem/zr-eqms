"""Invite-only sign-in with single-use links, and server-side sessions (AUTH-1).

Adapted from the recruitment-screening agent. Rules:
* Only invited or active users of an active, unexpired university may sign in; suspension and expiry cut
  access at the next request, because every request re-checks eligibility.
* Link tokens are single use, short-lived and stored only as hashes. Redemption is atomic.
* Every failure returns None, so callers can only give one generic answer.
Runs on the eqms_auth role (auth_session()).
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import ColumnElement, delete, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import new_token, same_secret, token_hash
from app.models import LoginToken, PlatformLoginToken, PlatformSession, University, User, UserSession, UserStatus
from app.services import audit

MAX_TOKEN_LENGTH = 200


@dataclass(frozen=True)
class SessionPolicy:
    idle: timedelta
    absolute: timedelta


@dataclass(frozen=True)
class SignedIn:
    user: User
    university: University
    session: UserSession


@dataclass(frozen=True)
class IssuedSession:
    session_token: str  # goes into the cookie; never stored
    csrf_token: str  # returned once; the browser keeps it in memory
    signed_in: SignedIn


def eligible(user: User, university: University, now: datetime) -> bool:
    return (
        user.status != UserStatus.SUSPENDED
        and (user.access_expires_at is None or user.access_expires_at > now)
        and university.status == "active"
        and (university.access_expires_at is None or university.access_expires_at > now)
    )


async def _user_with_university(
    session: AsyncSession, *conditions: ColumnElement[bool]
) -> tuple[User, University] | None:
    row = (
        await session.execute(
            select(User, University).join(University, University.id == User.university_id).where(*conditions)
        )
    ).first()
    return (row[0], row[1]) if row else None


async def eligible_user(session: AsyncSession, email: str, now: datetime) -> tuple[User, University] | None:
    found = await _user_with_university(session, User.email == email)
    return found if found and eligible(*found, now) else None


async def dev_users(session: AsyncSession, now: datetime) -> list[User]:
    """Local testing only (DEV_SIGN_IN): everyone who could sign in, sorted by university and name."""
    rows = (
        await session.execute(
            select(User, University)
            .join(University, University.id == User.university_id)
            .order_by(University.name, User.name)
        )
    ).all()
    return [user for user, university in rows if eligible(user, university, now)]


async def issue_login_token(session: AsyncSession, user: User, now: datetime, lifetime: timedelta) -> str:
    token = new_token()
    session.add(LoginToken(token_hash=token_hash(token), user_id=user.id, expires_at=now + lifetime))
    return token


async def redeem_login_token(
    session: AsyncSession, token: str, now: datetime, policy: SessionPolicy
) -> IssuedSession | None:
    if not token or len(token) > MAX_TOKEN_LENGTH:
        return None
    # One statement claims the token, so two concurrent requests can never both redeem it.
    user_id = (
        await session.execute(
            update(LoginToken)
            .where(
                LoginToken.token_hash == token_hash(token), LoginToken.used_at.is_(None), LoginToken.expires_at > now
            )
            .values(used_at=now)
            .returning(LoginToken.user_id)
        )
    ).scalar_one_or_none()
    if user_id is None:
        return None
    found = await _user_with_university(session, User.id == user_id)
    if found is None or not eligible(*found, now):
        return None
    user, university = found
    if user.status == UserStatus.INVITED:
        user.status = UserStatus.ACTIVE
    user.last_login_at = now
    issued = await open_session(session, user, university, now, policy)
    await audit.record(
        session,
        "signedIn",
        university_id=university.id,
        actor_id=user.id,
        actor_label=user.name,
        target_type="user",
        target_id=str(user.id),
        details={"method": "link"},
    )
    return issued


async def open_session(
    session: AsyncSession,
    user: User,
    university: University,
    now: datetime,
    policy: SessionPolicy,
    method: str = "link",
) -> IssuedSession:
    session_token, csrf_token = new_token(), new_token()
    record = UserSession(
        token_hash=token_hash(session_token),
        csrf_hash=token_hash(csrf_token),
        user_id=user.id,
        last_seen_at=now,
        expires_at=now + policy.absolute,
        method=method,
    )
    session.add(record)
    await session.flush()
    return IssuedSession(session_token, csrf_token, SignedIn(user, university, record))


async def resolve_session(
    session: AsyncSession, session_token: str | None, now: datetime, policy: SessionPolicy
) -> SignedIn | None:
    """The signed-in user for this cookie, or None. Slides the idle timeout at most once a minute."""
    if not session_token or len(session_token) > MAX_TOKEN_LENGTH:
        return None
    record = (
        await session.execute(select(UserSession).where(UserSession.token_hash == token_hash(session_token)))
    ).scalar_one_or_none()
    if record is None or record.revoked_at is not None or record.expires_at <= now:
        return None
    if now - record.last_seen_at > policy.idle:
        return None
    found = await _user_with_university(session, User.id == record.user_id)
    if found is None or not eligible(*found, now):
        return None
    if now - record.last_seen_at > timedelta(seconds=60):
        record.last_seen_at = now
    return SignedIn(found[0], found[1], record)


def csrf_ok(signed_in: SignedIn, header_value: str | None) -> bool:
    return bool(header_value) and same_secret(token_hash(header_value or ""), signed_in.session.csrf_hash)


async def rotate_csrf(session: AsyncSession, signed_in: SignedIn) -> str:
    """A new CSRF token for this session, for example after a page reload (the browser keeps it in memory)."""
    csrf = new_token()
    await session.execute(
        update(UserSession).where(UserSession.id == signed_in.session.id).values(csrf_hash=token_hash(csrf))
    )
    return csrf


async def end_session(session: AsyncSession, signed_in: SignedIn, now: datetime) -> None:
    await session.execute(update(UserSession).where(UserSession.id == signed_in.session.id).values(revoked_at=now))
    await audit.record(
        session,
        "signedOut",
        university_id=signed_in.university.id,
        actor_id=signed_in.user.id,
        actor_label=signed_in.user.name,
        target_type="user",
        target_id=str(signed_in.user.id),
    )


PURGE_AFTER = timedelta(days=1)


async def purge_expired(session: AsyncSession, now: datetime) -> dict[str, int]:
    """Phase 11, daily (``purge-sign-ins``): sign-in links and sessions a day after they expired or were ended,
    university and Super Admin. A used link expires 15 minutes after it was issued, so it goes too. Counts only."""
    cutoff = now - PURGE_AFTER
    counts: dict[str, int] = {}
    for name, statement in (
        ("loginTokens", delete(LoginToken).where(LoginToken.expires_at < cutoff)),
        (
            "sessions",
            delete(UserSession).where(or_(UserSession.expires_at < cutoff, UserSession.revoked_at < cutoff)),
        ),
        ("platformLoginTokens", delete(PlatformLoginToken).where(PlatformLoginToken.expires_at < cutoff)),
        (
            "platformSessions",
            delete(PlatformSession).where(
                or_(PlatformSession.expires_at < cutoff, PlatformSession.revoked_at < cutoff)
            ),
        ),
    ):
        result = await session.execute(statement)
        counts[name] = int(getattr(result, "rowcount", 0) or 0)
    return counts
