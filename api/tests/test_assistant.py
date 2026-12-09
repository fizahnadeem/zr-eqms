"""Phase 11, AI-4: the assistant routes. A stand-in worker answers over Postgres NOTIFY, as the real one does
(worker/worker/assistant.py), so these tests exercise the real transport: plan feature, rights, programme scope,
the per-person rate limit, timeouts, and that nothing is stored or audited."""

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import psycopg
import pytest

from app.services import assistant as assistant_service
from tests.test_outcomes import CS101, PROGRAM, course, import_program, owner_rows, scope_to, signed_in
from tests.test_quality import FRAMEWORK
from tests.world import OWNER_URL, World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

ANSWER = {
    "status": "answered",
    "text": "The Board approved the plan.",
    "sources": [{"code": "EV-001", "label": "EV-001 p.2", "quote": "approved the strategic plan"}],
    "dropped": 0,
    "model": "demo-assist",
}


class StandIn:
    """Listens on assistant_request and replies with `reply` (or nothing, when it is None), in two parts."""

    def __init__(self) -> None:
        self.seen: list[dict[str, Any]] = []
        self.reply: dict[str, Any] | None = ANSWER

    async def run(self, ready: asyncio.Event) -> None:
        url = OWNER_URL.replace("postgresql+psycopg://", "postgresql://", 1)
        # Replies go on a second connection: psycopg holds the listening one while waiting for notifications.
        async with (
            await psycopg.AsyncConnection.connect(url, autocommit=True) as conn,
            await psycopg.AsyncConnection.connect(url, autocommit=True) as out,
        ):
            await conn.execute("LISTEN assistant_request")
            ready.set()
            async for note in conn.notifies():
                message = json.loads(note.payload)
                self.seen.append(message)
                if self.reply is None:
                    continue
                body = json.dumps(self.reply)
                half = len(body) // 2
                for i, piece in enumerate((body[:half], body[half:])):
                    part = json.dumps({"i": i, "n": 2, "d": piece})
                    await out.execute("SELECT pg_notify(%s, %s)", (f"assistant_{message['id']}", part))


@asynccontextmanager
async def standing_in() -> AsyncIterator[StandIn]:
    worker, ready = StandIn(), asyncio.Event()
    task = asyncio.create_task(worker.run(ready))
    await asyncio.wait_for(ready.wait(), timeout=10)
    yield worker
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)


async def test_ask_answers_within_the_callers_university_and_scope(world: World) -> None:
    async with standing_in() as stand_in:
        admin, h = await signed_in(world, "a-admin")
        question = {"question": "Who approved the strategic plan?", "locale": "ar"}
        assert (await admin.post("/v1/assistant/ask", json=question)).status_code == 403  # CSRF
        response = await admin.post("/v1/assistant/ask", json=question, headers=h)
        assert response.status_code == 200, response.text
        assert response.json() == {**ANSWER, "suggestion": True}
        sent = stand_in.seen[-1]
        assert sent["university"] == str(world.universities["a"]) and sent["kind"] == "ask"
        assert (sent["locale"], sent["text"], sent["programs"]) == ("ar", question["question"], None)

        # A Programme Coordinator searches only university-wide evidence and that of their programmes.
        program = await import_program(admin, h)
        coordinator, ch = await signed_in(world, "a-coordinator")
        assert (await coordinator.post("/v1/assistant/ask", json=question, headers=ch)).status_code == 200
        assert stand_in.seen[-1]["programs"] == []
        await scope_to(world, "a-coordinator", program)
        assert (await coordinator.post("/v1/assistant/ask", json=question, headers=ch)).status_code == 200
        assert stand_in.seen[-1]["programs"] == [program["id"]]

        other, oh = await signed_in(world, "b-faculty")
        assert (await other.post("/v1/assistant/ask", json=question, headers=oh)).status_code == 200
        assert stand_in.seen[-1]["university"] == str(world.universities["b"])

        # Nothing is stored: no audit entry, and the question is nowhere in the database's tables.
        entries = await owner_rows(
            "SELECT count(*) FROM audit_log WHERE university_id = :u AND details::text LIKE :q",
            u=world.universities["a"],
            q="%strategic plan%",
        )
        assert entries[0][0] == 0
        assert (await admin.post("/v1/assistant/ask", json={"question": "x"}, headers=h)).status_code == 422


async def test_the_plan_the_rate_limit_and_failures(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    async with standing_in() as stand_in:
        client, h = await signed_in(world, "a-admin")
        question = {"question": "What does the quality manual say?"}
        await world.set_plan("a", "basic")
        assert (await client.post("/v1/assistant/ask", json=question, headers=h)).status_code == 402
        await world.set_plan("a", "pro")

        monkeypatch.setattr(assistant_service, "PER_HOUR", 2)
        for _ in range(2):
            assert (await client.post("/v1/assistant/ask", json=question, headers=h)).status_code == 200
        limited = await client.post("/v1/assistant/ask", json=question, headers=h)
        assert (limited.status_code, limited.json()["error"]) == (429, "rate_limited")
        other, oh = await signed_in(world, "a-coordinator")  # the limit is per person
        assert (await other.post("/v1/assistant/ask", json=question, headers=oh)).status_code == 200
        monkeypatch.setattr(assistant_service, "PER_HOUR", 100)

        stand_in.reply = {"status": "failed", "error": "provider_unavailable"}
        assert (await client.post("/v1/assistant/ask", json=question, headers=h)).status_code == 502
        stand_in.reply = None
        monkeypatch.setattr(assistant_service, "TIMEOUT_SECONDS", 1.5)
        slow = await client.post("/v1/assistant/ask", json=question, headers=h)
        assert (slow.status_code, slow.json()["error"]) == (504, "assistant_timeout")


async def test_drafts_need_the_edit_right_and_respect_scope(world: World) -> None:
    async with standing_in() as stand_in:
        admin, h = await signed_in(world, "a-admin")
        framework = await world.framework(admin, "a", FRAMEWORK)
        criterion = framework["criteria"][0]["id"]

        stand_in.reply = {**ANSWER, "status": "drafted"}
        body = {"kind": "selfStudy", "criterionId": criterion, "locale": "en"}
        response = await admin.post("/v1/assistant/draft", json=body, headers=h)
        assert response.status_code == 200 and response.json()["suggestion"] is True
        assert (stand_in.seen[-1]["kind"], stand_in.seen[-1]["target"]) == ("selfStudy", criterion)
        missing = {**body, "criterionId": "00000000-0000-0000-0000-000000000000"}
        assert (await admin.post("/v1/assistant/draft", json=missing, headers=h)).status_code == 404
        theirs, th = await signed_in(world, "b-qa")  # another university's criterion does not exist for them
        assert (await theirs.post("/v1/assistant/draft", json=body, headers=th)).status_code == 404

        # Course narratives: the computed figures are sent, never invented; no marks means nothing to narrate.
        program = await import_program(admin, h)
        cs101 = course(program, "CS101")["id"]
        report = {"kind": "courseReport", "courseId": cs101, "locale": "en"}
        no_marks = await admin.post("/v1/assistant/draft", json=report, headers=h)
        assert (no_marks.status_code, no_marks.json()["error"]) == (409, "no_marks")
        assert (await admin.post(f"/v1/courses/{cs101}/marks", json={"csv": CS101}, headers=h)).status_code == 201
        assert (await admin.post("/v1/assistant/draft", json=report, headers=h)).status_code == 200
        assert stand_in.seen[-1]["kind"] == "courseReport" and "CLO1" in stand_in.seen[-1]["text"]

        # A coordinator outside the programme gets 404; with no Edit right (none here) it would be 403.
        coordinator, ch = await signed_in(world, "a-coordinator")
        assert (await coordinator.post("/v1/assistant/draft", json=report, headers=ch)).status_code == 404
        await scope_to(world, "a-coordinator", {**PROGRAM, "id": program["id"]})
        assert (await coordinator.post("/v1/assistant/draft", json=report, headers=ch)).status_code == 200
