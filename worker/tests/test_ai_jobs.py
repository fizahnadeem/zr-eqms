"""Phase 5 jobs against the compose database: process -> analyse -> evaluate with the demo provider, quote checked
against stored chunks, rejected evidence left out, usage recorded, and universities kept apart (rule 3.6).

Run by deploy/vm/scripts/test-backend.sh against eqms_test (same guard as test_queue.py).
"""

import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from psycopg import AsyncConnection
from psycopg.types.json import Jsonb

from tests.make_samples import build
from tests.test_process_document import _university, _version
from tests.test_queue import OWNER_URL, WORKER_URL, connect
from worker import queue
from worker.jobs import analyse_document, evaluate_criterion, process_document
from worker.jobs.context import JobContext
from worker.llm.demo import DemoProvider

pytestmark = pytest.mark.skipif(not (OWNER_URL and WORKER_URL), reason="needs the compose database")

CRITERIA = (
    ("HEC-1.1", "Governance", "Vision, mission and strategic plan approved by the governing body"),
    ("HEC-2.1", "Curriculum", "Course learning outcomes mapped to program learning outcomes"),
    ("HEC-9.9", "Facilities", "Swimming pool lifeguard rota published"),
)


@pytest.fixture
async def owner() -> AsyncIterator[AsyncConnection[Any]]:
    conn = await connect(OWNER_URL)
    yield conn
    await conn.close()


async def _criteria(owner: AsyncConnection[Any], university: uuid.UUID) -> dict[str, uuid.UUID]:
    row = await (
        await owner.execute(
            "INSERT INTO frameworks (university_id, code, name, body, version) "
            "VALUES (%s, 'hec', 'HEC PSG-2023', 'HEC', '2023.1') RETURNING id",
            (university,),
        )
    ).fetchone()
    assert row
    ids: dict[str, uuid.UUID] = {}
    for position, (code, standard, title) in enumerate(CRITERIA):
        created = await (
            await owner.execute(
                "INSERT INTO criteria (university_id, framework_id, code, standard, title, position) "
                "VALUES (%s, %s, %s, %s, %s, %s) RETURNING id",
                (university, row[0], code, standard, title, position),
            )
        ).fetchone()
        assert created
        ids[code] = created[0]
    return ids


async def _run(handler: Any, university: uuid.UUID, root: Path, payload: dict[str, Any]) -> dict[str, Any]:
    conn = await connect(WORKER_URL)
    await queue.set_tenant(conn, university)
    try:
        # A real job row, as the queue would hand over: llm_usage.job_id references it.
        job = await (
            await conn.execute(
                "INSERT INTO jobs (university_id, kind, payload, status) VALUES (%s, %s, %s, 'running') RETURNING id",
                (university, handler.__name__.rsplit(".", 1)[-1], Jsonb(payload)),
            )
        ).fetchone()
        assert job is not None
        ctx = JobContext(conn, DemoProvider(), job[0], university, files_root=root)
        result: dict[str, Any] = await handler.run(ctx, payload)
        return result
    finally:
        await conn.close()


async def test_upload_to_verified_verdict(owner: AsyncConnection[Any], tmp_path: Path) -> None:
    university = await _university(owner)
    try:
        criteria = await _criteria(owner, university)
        version_id = await _version(owner, university, tmp_path, "en-policy.pdf", build()["en-policy.pdf"])
        await _run(process_document, university, tmp_path, {"version_id": str(version_id)})

        # Text extraction queues the analysis, identifiers only.
        jobs = await owner.execute(
            "SELECT payload FROM jobs WHERE university_id = %s AND kind = 'analyse_document'", (university,)
        )
        assert [row[0] for row in await jobs.fetchall()] == [{"version_id": str(version_id)}]

        analysed = await _run(analyse_document, university, tmp_path, {"version_id": str(version_id)})
        assert analysed["embedded_chunks"] >= 1 and analysed["suggested"] >= 1
        row = await (
            await owner.execute(
                "SELECT analysis_status, extraction FROM document_versions WHERE id = %s", (version_id,)
            )
        ).fetchone()
        assert row is not None and row[0] == "done" and row[1]["document_type"] == "policy"
        assert "relevant_criteria" not in row[1]
        links = await owner.execute(
            "SELECT c.code, l.status, l.source FROM evidence_links l JOIN criteria c ON c.id = l.criterion_id "
            "WHERE l.university_id = %s",
            (university,),
        )
        suggested = {code: (status, source) for code, status, source in await links.fetchall()}
        assert suggested["HEC-1.1"] == ("suggested", "ai") and "HEC-9.9" not in suggested
        missing_vectors = await (
            await owner.execute(
                "SELECT count(*) FROM chunks WHERE version_id = %s AND embedding IS NULL", (version_id,)
            )
        ).fetchone()
        assert missing_vectors == (0,)

        # A person accepts the suggestion; the evaluation reads that document and quotes it exactly.
        await owner.execute(
            "UPDATE evidence_links SET status = 'accepted' WHERE criterion_id = %s", (criteria["HEC-1.1"],)
        )
        result = await _run(evaluate_criterion, university, tmp_path, {"criterion_id": str(criteria["HEC-1.1"])})
        assert result["status"] == "met" and result["verified"] is True and result["passages"] >= 1
        # AI review M5: every chunk was embedded before retrieval, and the verdict says so.
        assert result["chunks_pending"] == 0 and result["chunks_embedded"] >= 1 and result["flags"] == []
        stored = await (
            await owner.execute(
                "SELECT flags, chunks_embedded, chunks_pending FROM verdicts WHERE id = %s", (result["verdict_id"],)
            )
        ).fetchone()
        assert stored == ([], result["chunks_embedded"], 0)
        verdict = await (
            await owner.execute(
                "SELECT v.status, v.verified, v.quote, ch.text, v.provider FROM verdicts v "
                "JOIN chunks ch ON ch.id = v.chunk_id WHERE v.id = %s",
                (result["verdict_id"],),
            )
        ).fetchone()
        assert verdict is not None and verdict[0] == "met" and verdict[1] is True and verdict[4] == "demo"
        assert verdict[2] in verdict[3] and "Board of Governors approved" in verdict[2]

        # Chunks not embedded yet are counted on the verdict (AI review M5).
        await owner.execute(
            "INSERT INTO chunks (university_id, version_id, ordinal, page, text) VALUES (%s, %s, 999, 9, %s)",
            (university, version_id, "A late chunk that has no vector yet."),
        )
        evaluate_criterion.EMBED_LIMIT = 0
        try:
            partial = await _run(evaluate_criterion, university, tmp_path, {"criterion_id": str(criteria["HEC-1.1"])})
        finally:
            evaluate_criterion.EMBED_LIMIT = 2000
        assert partial["chunks_pending"] == 1 and partial["chunks_embedded"] == result["chunks_embedded"]

        # Rejected evidence is never offered again: with no other document the verdict is "missing", no model call.
        await owner.execute(
            "UPDATE evidence_links SET status = 'rejected' WHERE criterion_id = %s", (criteria["HEC-1.1"],)
        )
        again = await _run(evaluate_criterion, university, tmp_path, {"criterion_id": str(criteria["HEC-1.1"])})
        assert (again["status"], again["passages"], again["model"]) == ("missing", 0, "none")

        usage = await owner.execute(
            "SELECT task, count(*) FROM llm_usage WHERE university_id = %s GROUP BY task ORDER BY task", (university,)
        )
        counts = dict(await usage.fetchall())
        assert counts["embed"] >= 2 and counts["extract"] == 1 and counts["evaluate"] == 2  # with the M5 rerun
    finally:
        await owner.execute("DELETE FROM universities WHERE id = %s", (university,))


async def test_another_universitys_rows_are_out_of_reach(owner: AsyncConnection[Any], tmp_path: Path) -> None:
    mine, theirs = await _university(owner), await _university(owner)
    try:
        their_criteria = await _criteria(owner, theirs)
        their_version = await _version(owner, theirs, tmp_path, "en-policy.pdf", build()["en-policy.pdf"])
        evaluated = await _run(evaluate_criterion, mine, tmp_path, {"criterion_id": str(their_criteria["HEC-1.1"])})
        assert evaluated == {"skipped": "criterion_not_found"}
        analysed = await _run(analyse_document, mine, tmp_path, {"version_id": str(their_version)})
        assert analysed == {"skipped": "version_not_found"}

        conn = await connect(WORKER_URL)
        await queue.set_tenant(conn, mine)
        with pytest.raises(Exception, match=r"row-level security|violates"):
            await conn.execute(
                "INSERT INTO jobs (university_id, kind, payload) VALUES (%s, 'evaluate_criterion', '{}')", (theirs,)
            )
        with pytest.raises(Exception, match=r"row-level security|violates"):
            await conn.execute(
                "INSERT INTO verdicts (university_id, criterion_id, status, suggested_status, verified, confidence, "
                "provider, model) VALUES (%s, %s, 'met', 'met', true, 1, 'demo', 'x')",
                (theirs, their_criteria["HEC-1.1"]),
            )
        await conn.close()
    finally:
        await owner.execute("DELETE FROM universities WHERE id = ANY(%s)", ([mine, theirs],))
