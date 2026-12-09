"""Notification preferences on the server (phase 11): which emails a person wants.

Defaults match the settings screen: everything on except early warnings. Two choices change what is sent today: evidence
expiry reminders (services/reminders.py) and reminders for corrective actions due (owners linked to accounts).
Early warnings and the weekly digest are stored for when those emails exist; the screen says so.
"""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import User
from app.schemas.privacy import NotificationPrefs
from app.services import audit

DEFAULTS = NotificationPrefs()


def of(user: User) -> NotificationPrefs:
    """The person's choices, with defaults for anything never set (and for keys a newer version adds)."""
    stored: dict[str, Any] = user.notification_prefs or {}
    return DEFAULTS.model_copy(update={k: bool(v) for k, v in stored.items() if k in NotificationPrefs.model_fields})


async def _me(session: AsyncSession, principal: Principal) -> User:
    user = await session.get(User, principal.user_id)
    if user is None:
        raise ApiError(404, "not_found")
    return user


async def get_mine(session: AsyncSession, principal: Principal) -> NotificationPrefs:
    return of(await _me(session, principal))


async def set_mine(session: AsyncSession, principal: Principal, body: NotificationPrefs) -> NotificationPrefs:
    user = await _me(session, principal)
    before = of(user)
    user.notification_prefs = body.model_dump()
    old = before.model_dump(by_alias=True)
    changed = {k: v for k, v in body.model_dump(by_alias=True).items() if old[k] != v}  # names as the API shows them
    if changed:
        await audit.record(
            session,
            "notificationPreferencesChanged",
            university_id=principal.university_id,
            actor_id=principal.user_id,
            actor_label=user.name,
            target_type="user",
            target_id=str(user.id),
            details={"changed": changed},
        )
    return body
