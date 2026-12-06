"""Time-limited access (phase 9; requirements 1.3 "External Reviewer: read-only, time-limited", 1.6).

An end date is a whole day: access ends at the end of that day, UTC, stored as the next midnight. External
reviewers always have one, at most REVIEWER_ACCESS_MAX_DAYS ahead (REVIEWER_ACCESS_DEFAULT_DAYS when none is
given); other roles may have one or none. A university may also have an end (the pilot's end, set by the
operator). Sign-in and every request already refuse anyone past either end (services/auth.py _eligible), so open
sessions stop at the next request.

Reminders run daily with the evidence reminders (deploy/vm/scripts/reminders.sh): each person whose access ends
within ACCESS_REMINDER_DAYS gets one email per end date. Runs as eqms_app, one tenant session per university.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import select, text

from app.adapters.notifier import Notifier, deliver
from app.core.config import Settings
from app.core.errors import ApiError
from app.core.permissions import Role
from app.db.session import system_session, tenant_session
from app.models import User
from app.services import emails

FIELD = "accessExpiresOn"


def end_of(day: date) -> datetime:
    """The instant access ends when `day` is the last day: the next midnight, UTC."""
    return datetime.combine(day + timedelta(days=1), time.min, tzinfo=UTC)


def last_day(expires_at: datetime | None) -> date | None:
    """The last day of access for a stored end, in UTC."""
    if expires_at is None:
        return None
    return (expires_at.astimezone(UTC) - timedelta(microseconds=1)).date()


def checked_end(role: Role, day: date | None, today: date, settings: Settings) -> datetime | None:
    """The end to store for this role and requested last day. Refuses a past day, a reviewer without an end and
    a reviewer end beyond the maximum."""
    if day is None:
        if role == Role.EXTERNAL_REVIEWER:
            raise ApiError(422, "access_end_required", [FIELD])
        return None
    if day < today or (
        role == Role.EXTERNAL_REVIEWER and day > today + timedelta(days=settings.reviewer_access_max_days)
    ):
        raise ApiError(422, "access_end_invalid", [FIELD])
    return end_of(day)


def default_reviewer_end(today: date, settings: Settings) -> datetime:
    return end_of(today + timedelta(days=settings.reviewer_access_default_days))


def reviewer_end_ok(expires_at: datetime | None, today: date, settings: Settings) -> bool:
    """Whether an existing end can stay when someone becomes an external reviewer."""
    day = last_day(expires_at)
    return day is not None and today <= day <= today + timedelta(days=settings.reviewer_access_max_days)


@dataclass
class AccessReminderRun:
    universities: int = 0
    emails: int = 0


async def send_access_reminders(notifier: Notifier, now: datetime, days: int, public_url: str) -> AccessReminderRun:
    run = AccessReminderRun()
    async with system_session() as session:
        universities = [
            (row[0], row[1], row[2])
            for row in await session.execute(text("SELECT id, name, access_expires_at FROM universities"))
        ]
    horizon = now + timedelta(days=days)
    for university_id, university_name, university_end in universities:
        run.universities += 1
        async with tenant_session(university_id) as session:
            users = (await session.execute(select(User).where(User.status != "suspended"))).scalars()
            for user in users:
                ends = [value for value in (user.access_expires_at, university_end) if value is not None]
                end = min(ends) if ends else None
                if end is None or not now < end <= horizon or user.access_reminded_for == end:
                    continue
                user.access_reminded_for = end
                day = last_day(end)
                deliver(notifier, emails.access_ending(user.email, str(day), university_name, f"{public_url}/sign-in"))
                run.emails += 1
            await session.flush()
    return run


def is_expired(expires_at: datetime | None, now: datetime) -> bool:
    return expires_at is not None and expires_at <= now
