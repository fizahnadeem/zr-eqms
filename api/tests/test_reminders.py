"""Evidence expiry reminders (phase 6 email): due documents only, one email per active uploader, once per expiry
date, inside each university."""

from datetime import date, timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.adapters.notifier import MemoryNotifier
from app.services.reminders import send_expiry_reminders
from tests.world import OWNER_URL, World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]
TODAY = date(2026, 12, 4)


async def owner_write(sql: str, **params: Any) -> None:
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        await conn.execute(text(sql), params)
    await engine.dispose()


async def _document(world: World, user: str, code: str, days: int) -> None:
    university = "b" if user.startswith("b-") else "a"
    await owner_write(
        "INSERT INTO documents (university_id, code, title, type, program, owner_name, expires_on, created_by) "
        "VALUES (:u, :code, :title, 'policy', 'BS Computer Science', 'QA Office', :expires, :user)",
        u=world.universities[university],
        code=code,
        title=f"Title {code}",
        expires=TODAY + timedelta(days=days),
        user=world.users[user],
    )


async def test_reminders_go_once_to_each_active_uploader(world: World) -> None:
    await _document(world, "a-coordinator", "EV-001", 10)
    await _document(world, "a-coordinator", "EV-002", 60)  # outside the window
    await _document(world, "a-coordinator", "EV-003", -1)  # already expired
    await _document(world, "a-admin", "EV-004", 30)  # last day of the window
    await _document(world, "a-suspended", "EV-005", 5)  # due, but the uploader is suspended
    await _document(world, "b-faculty", "EV-001", 20)

    notifier = MemoryNotifier()
    run = await send_expiry_reminders(notifier, TODAY, 30, "https://eqms.test")
    mine = {m.to: m for m in notifier.messages if m.to.endswith(f"-{world.suffix}@example.test")}
    assert set(mine) == {world.email("a-coordinator"), world.email("a-admin"), world.email("b-faculty")}
    coordinator = mine[world.email("a-coordinator")]
    assert coordinator.kind == "expiry_reminder" and "EV-001" in coordinator.body
    assert "EV-002" not in coordinator.body and "EV-003" not in coordinator.body
    assert "2026-12-14" in coordinator.body and "https://eqms.test/evidence" in coordinator.body
    # Each university's email lists only its own documents.
    assert "Title EV-001" in mine[world.email("b-faculty")].body and "EV-004" not in mine[world.email("b-faculty")].body
    assert run.skipped >= 1

    again = MemoryNotifier()
    await send_expiry_reminders(again, TODAY, 30, "https://eqms.test")
    assert [m for m in again.messages if m.to.endswith(f"-{world.suffix}@example.test")] == []

    # A new expiry date (a new version) gets its own reminder.
    await owner_write(
        "UPDATE documents SET expires_on = :d WHERE university_id = :u AND code = 'EV-001'",
        d=TODAY + timedelta(days=15),
        u=world.universities["a"],
    )
    later = MemoryNotifier()
    await send_expiry_reminders(later, TODAY, 30, "https://eqms.test")
    assert [m.to for m in later.messages if m.to.endswith(f"-{world.suffix}@example.test")] == [
        world.email("a-coordinator")
    ]
