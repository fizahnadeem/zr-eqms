"""AI-2, AI-3, ACC-2 through the HTTP API: criterion status from human reviews only, evaluation queueing, review
rules, verdicts deleted with their evidence, usage totals, permissions and tenant isolation (rules 3.4, 3.6)."""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.test_evidence import FRAMEWORK, owner_rows, upload
from tests.world import OWNER_URL, World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]


async def owner_write(sql: str, **params: Any) -> list[Any]:
    """Writes as the schema owner (standing in for the worker) and commits."""
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        rows = list((await conn.execute(text(sql), params)).all())
    await engine.dispose()
    return rows


@pytest.fixture
async def admin(world: World) -> AsyncIterator[tuple[httpx.AsyncClient, str]]:
    async with world.client() as client:
        yield client, await world.sign_in(client, "a-admin")


async def _framework(world: World, client: httpx.AsyncClient) -> dict[str, Any]:
    """The Super Admin activates a test regulator's framework for university A (REG-1)."""
    return await world.framework(client, "a", FRAMEWORK)


async def _verdict(world: World, criterion_id: str, status: str = "partial", *, with_evidence: bool = True) -> str:
    """Writes a verdict the way the worker does, citing the stored chunk of EV-001 when with_evidence."""
    university = world.universities["a"]
    document = chunk = None
    if with_evidence:
        [(document, version)] = await owner_rows(
            "SELECT d.id, v.id FROM documents d JOIN document_versions v ON v.document_id = d.id "
            "WHERE d.university_id = :u AND d.code = 'EV-001'",
            u=university,
        )
        [(chunk,)] = await owner_write(
            "INSERT INTO chunks (university_id, version_id, ordinal, page, text) VALUES (:u, :v, 0, 2, "
            "'The Board approved the mission on 18 September 2025.') RETURNING id",
            u=university,
            v=version,
        )
    [(verdict_id,)] = await owner_write(
        "INSERT INTO verdicts (university_id, criterion_id, status, suggested_status, verified, quote, rationale, "
        "confidence, document_id, chunk_id, page, passages, provider, model) VALUES (:u, :c, :s, :s, true, "
        "'The Board approved the mission on 18 September 2025.', 'Approval recorded.', 0.9, :d, :k, 2, 3, "
        "'demo', 'demo-deterministic') RETURNING id",
        u=university,
        c=criterion_id,
        s=status,
        d=document,
        k=chunk,
    )
    return str(verdict_id)


async def test_status_comes_only_from_human_reviews(world: World, admin: tuple[httpx.AsyncClient, str]) -> None:
    client, csrf = admin
    framework = await _framework(world, client)
    assert (await upload(client, csrf)).status_code == 201
    first, second = framework["criteria"]
    assert first["status"] == "unclear" and first["awaitingReview"] is False

    verdict_id = await _verdict(world, first["id"], "partial")
    detail = (await client.get(f"/v1/criteria/{first['id']}")).json()
    assert detail["criterion"]["status"] == "unclear" and detail["criterion"]["awaitingReview"] is True
    verdict = detail["verdict"]
    assert verdict["status"] == "partial" and verdict["verified"] is True and verdict["evidenceId"] == "EV-001"
    assert verdict["sourceText"].startswith("The Board approved") and verdict["page"] == 2
    assert detail["framework"]["name"] == "Test framework" and detail["reviews"] == []
    # AI review M2/M5: guard flags and the evidence still waiting for vectors come with the verdict.
    assert verdict["flags"] == [] and verdict["chunksEmbedded"] == 0 and verdict["chunksPending"] == 0

    headers = {"x-csrf-token": csrf}
    accepted = await client.post(
        f"/v1/criteria/{first['id']}/reviews", json={"decision": "accepted", "verdictId": verdict_id}, headers=headers
    )
    assert accepted.status_code == 201, accepted.text
    body = accepted.json()
    assert body["criterion"]["status"] == "partial" and body["criterion"]["awaitingReview"] is False
    assert body["reviews"][0]["decision"] == "accepted" and body["reviews"][0]["aiStatus"] == "partial"

    # Change needs a note; reject keeps the current status.
    missing_note = await client.post(
        f"/v1/criteria/{first['id']}/reviews", json={"decision": "changed", "finalStatus": "met"}, headers=headers
    )
    assert missing_note.status_code == 422
    changed = await client.post(
        f"/v1/criteria/{first['id']}/reviews",
        json={"decision": "changed", "finalStatus": "met", "note": "Q2 minutes were approved after upload."},
        headers=headers,
    )
    assert changed.json()["criterion"]["status"] == "met"
    rejected = await client.post(
        f"/v1/criteria/{first['id']}/reviews", json={"decision": "rejected", "note": "Wrong document."}, headers=headers
    )
    assert rejected.json()["criterion"]["status"] == "met" and len(rejected.json()["reviews"]) == 3

    # A newer verdict makes the old one outdated; accepting needs a verdict at all.
    await _verdict(world, first["id"], "met", with_evidence=False)
    outdated = await client.post(
        f"/v1/criteria/{first['id']}/reviews", json={"decision": "accepted", "verdictId": verdict_id}, headers=headers
    )
    assert outdated.status_code == 409 and outdated.json()["error"] == "verdict_outdated"
    no_verdict = await client.post(
        f"/v1/criteria/{second['id']}/reviews", json={"decision": "accepted"}, headers=headers
    )
    assert no_verdict.status_code == 409 and no_verdict.json()["error"] == "no_verdict"

    listed = (await client.get("/v1/frameworks")).json()
    statuses = {c["code"]: (c["status"], c["awaitingReview"]) for c in listed[0]["criteria"]}
    assert statuses == {"T-1": ("met", True), "T-2": ("unclear", False)}

    audit = await owner_rows(
        "SELECT action, details FROM audit_log WHERE university_id = :u AND action = 'verdictReviewed' "
        "ORDER BY created_at",
        u=world.universities["a"],
    )
    assert [details["decision"] for _, details in audit] == ["accepted", "changed", "rejected"]
    assert all("note" not in details and "quote" not in str(details) for _, details in audit)


async def test_evaluation_is_queued_once_with_identifiers_only(
    world: World, admin: tuple[httpx.AsyncClient, str]
) -> None:
    client, csrf = admin
    framework = await _framework(world, client)
    headers = {"x-csrf-token": csrf}
    first = await client.post(f"/v1/frameworks/{framework['id']}/evaluate", headers=headers)
    assert first.status_code == 202 and first.json() == {"queued": 2, "alreadyRunning": 0}
    again = await client.post(f"/v1/criteria/{framework['criteria'][0]['id']}/evaluate", headers=headers)
    assert again.json() == {"queued": 0, "alreadyRunning": 1}

    jobs = await owner_rows(
        "SELECT payload FROM jobs WHERE university_id = :u AND kind = 'evaluate_criterion'", u=world.universities["a"]
    )
    assert sorted(job[0]["criterion_id"] for job in jobs) == sorted(c["id"] for c in framework["criteria"])
    assert all(set(job[0]) == {"criterion_id"} for job in jobs)
    detail = (await client.get(f"/v1/criteria/{framework['criteria'][0]['id']}")).json()
    assert detail["evaluation"]["status"] == "queued" and detail["criterion"]["evaluating"] is True
    [(details,)] = await owner_rows(
        "SELECT details FROM audit_log WHERE university_id = :u AND action = 'evaluationRequested'",
        u=world.universities["a"],
    )
    assert details == {"criteria": 2}

    # Faculty may not run evaluations (Review right).
    async with world.client() as faculty:
        faculty_csrf = await world.sign_in(faculty, "a-faculty")
        refused = await faculty.post(
            f"/v1/frameworks/{framework['id']}/evaluate", headers={"x-csrf-token": faculty_csrf}
        )
        assert refused.status_code == 403


async def test_another_university_sees_no_criteria_verdicts_or_usage(
    world: World, admin: tuple[httpx.AsyncClient, str]
) -> None:
    client, csrf = admin
    framework = await _framework(world, client)
    assert (await upload(client, csrf)).status_code == 201
    criterion_id = framework["criteria"][0]["id"]
    await _verdict(world, criterion_id)
    await owner_write(
        "INSERT INTO llm_usage (university_id, provider, model, task, input_tokens, output_tokens, latency_ms, "
        "success) "
        "VALUES (:u, 'demo', 'demo-deterministic', 'evaluate', 1200, 80, 40, true), "
        "(:u, 'demo', 'demo-deterministic', 'evaluate', 0, 0, 10, false) RETURNING id",
        u=world.universities["a"],
    )
    usage = (await client.get("/v1/ai/usage")).json()["rows"]
    assert usage == [
        {
            "task": "evaluate",
            "provider": "demo",
            "model": "demo-deterministic",
            "calls": 2,
            "failures": 1,
            "inputTokens": 1200,
            "outputTokens": 80,
            "averageLatencyMs": 25,
        }
    ]

    async with world.client() as other:
        other_csrf = await world.sign_in(other, "b-qa")  # may review, but only in university b
        headers = {"x-csrf-token": other_csrf}
        assert (await other.get(f"/v1/criteria/{criterion_id}")).status_code == 404
        assert (await other.get(f"/v1/frameworks/{framework['id']}")).status_code == 404
        assert (await other.post(f"/v1/frameworks/{framework['id']}/evaluate", headers=headers)).status_code == 404
        review = {"decision": "changed", "finalStatus": "met", "note": "x"}
        assert (
            await other.post(f"/v1/criteria/{criterion_id}/reviews", json=review, headers=headers)
        ).status_code == 404
        assert (await other.get(f"/v1/criteria/{uuid.uuid4()}")).status_code == 404
    async with world.client() as other_admin:
        await world.sign_in(other_admin, "b-admin")
        assert (await other_admin.get("/v1/ai/usage")).json()["rows"] == []


async def test_deleting_evidence_deletes_its_verdicts_but_keeps_decisions(
    world: World, admin: tuple[httpx.AsyncClient, str]
) -> None:
    client, csrf = admin
    framework = await _framework(world, client)
    assert (await upload(client, csrf)).status_code == 201
    criterion_id = framework["criteria"][0]["id"]
    verdict_id = await _verdict(world, criterion_id, "met")
    headers = {"x-csrf-token": csrf}
    reviewed = await client.post(
        f"/v1/criteria/{criterion_id}/reviews", json={"decision": "accepted", "verdictId": verdict_id}, headers=headers
    )
    assert reviewed.status_code == 201

    assert (await client.delete("/v1/evidence/EV-001", headers=headers)).status_code == 204
    assert await owner_rows("SELECT 1 FROM verdicts WHERE id = :v", v=verdict_id) == []
    detail = (await client.get(f"/v1/criteria/{criterion_id}")).json()
    assert detail["verdict"] is None and detail["criterion"]["status"] == "met"
    assert detail["reviews"][0]["verdictId"] is None


async def test_verdict_shows_its_flags_and_pending_chunks(world: World, admin: tuple[httpx.AsyncClient, str]) -> None:
    """AI review M2/M5: an instruction-like passage and chunks not yet embedded are visible to the reviewer."""
    client, _ = admin
    framework = await _framework(world, client)
    first = framework["criteria"][0]
    await owner_write(
        "INSERT INTO verdicts (university_id, criterion_id, status, suggested_status, verified, confidence, passages, "
        "provider, model, flags, chunks_embedded, chunks_pending) VALUES (:u, :c, 'unclear', 'met', false, 0.9, 1, "
        "'demo', 'demo-deterministic', ARRAY['instruction_like'], 40, 12) RETURNING id",
        u=world.universities["a"],
        c=first["id"],
    )
    verdict = (await client.get(f"/v1/criteria/{first['id']}")).json()["verdict"]
    assert verdict["flags"] == ["instruction_like"]
    assert (verdict["chunksEmbedded"], verdict["chunksPending"]) == (40, 12)
