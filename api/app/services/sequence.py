"""Readable record codes (F-001, R-002, WF-003 ...) are the highest existing number plus one. Two people creating a
record at the same moment would otherwise read the same highest number and the second insert would fail on the
unique code. A transaction-scoped advisory lock per university and sequence serialises just that step; it is
released at commit or rollback."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

LOCK = text(
    "SELECT pg_advisory_xact_lock(hashtext(:name || ':' || coalesce(current_setting('app.university_id', true), '')))"
)


async def lock_sequence(session: AsyncSession, name: str) -> None:
    await session.execute(LOCK, {"name": name})
