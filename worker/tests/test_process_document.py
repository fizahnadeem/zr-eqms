"""process_document against the compose database: text stored per version, failures recorded, tenants kept apart.

Run by deploy/vm/scripts/test-backend.sh against eqms_test (same guard as test_queue.py).
"""

import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from psycopg import AsyncConnection

from tests.make_samples import build
from tests.test_queue import OWNER_URL, WORKER_URL, connect
from worker import queue
from worker.jobs import process_document
from worker.jobs.context import JobContext, JobError
from worker.llm.demo import DemoProvider

pytestmark = pytest.mark.skipif(not (OWNER_URL and WORKER_URL), reason="needs the compose database")


@pytest.fixture
async def owner() -> AsyncIterator[AsyncConnection[Any]]:
    conn = await connect(OWNER_URL)
    yield conn
    await conn.close()


async def _university(owner: AsyncConnection[Any], plan: str = "pro") -> uuid.UUID:
    row = await (
        await owner.execute(
            "INSERT INTO universities (name, slug, plan) VALUES ('Parse test', %s, %s) RETURNING id",
            (f"p-{uuid.uuid4().hex[:8]}", plan),
        )
    ).fetchone()
    assert row
    university: uuid.UUID = row[0]
    return university


async def _version(owner: AsyncConnection[Any], university: uuid.UUID, root: Path, name: str, data: bytes) -> uuid.UUID:
    key = f"{university}/{uuid.uuid4()}"
    (root / str(university)).mkdir(parents=True, exist_ok=True)
    (root / key).write_bytes(data)
    document = await (
        await owner.execute(
            "INSERT INTO documents (university_id, code, title, type, program, owner_name) "
            "VALUES (%s, %s, 'Sample', 'policy', 'BS CS', 'Owner') RETURNING id",
            (university, f"EV-{uuid.uuid4().hex[:6]}"),
        )
    ).fetchone()
    assert document
    version = await (
        await owner.execute(
            "INSERT INTO document_versions (university_id, document_id, version, file_name, kind, size_bytes, sha256, "
            "storage_key, uploaded_by_label) VALUES (%s, %s, 1, %s, 'pdf', %s, %s, %s, 'Owner') RETURNING id",
            (university, document[0], name, len(data), "0" * 64, key),
        )
    ).fetchone()
    assert version
    version_id: uuid.UUID = version[0]
    return version_id


async def _run(university: uuid.UUID, root: Path, version_id: uuid.UUID) -> dict[str, Any]:
    conn = await connect(WORKER_URL)
    await queue.set_tenant(conn, university)
    ctx = JobContext(conn, DemoProvider(), uuid.uuid4(), university, files_root=root)
    try:
        return await process_document.run(ctx, {"version_id": str(version_id)})
    finally:
        await conn.close()


async def test_arabic_and_english_files_are_stored_as_chunks(owner: AsyncConnection[Any], tmp_path: Path) -> None:
    university = await _university(owner)
    samples = build()
    try:
        for name, language, scanned in (("ar-scan.pdf", "ar", True), ("en-policy.pdf", "en", False)):
            version_id = await _version(owner, university, tmp_path, name, samples[name])
            result = await _run(university, tmp_path, version_id)
            assert result["language"] == language and result["scanned"] is scanned and result["chunks"] >= 1
            row = await (
                await owner.execute(
                    "SELECT status, language, scanned, char_count, error_code FROM document_versions WHERE id = %s",
                    (version_id,),
                )
            ).fetchone()
            assert row is not None and row[0] == "ready" and row[1] == language and row[2] is scanned and row[3] > 0
            chunks = await owner.execute("SELECT text FROM chunks WHERE version_id = %s", (version_id,))
            text = " ".join(r[0] for r in await chunks.fetchall())
            assert "alnoor.example" not in text
    finally:
        await owner.execute("DELETE FROM universities WHERE id = %s", (university,))


async def test_ai_analysis_is_queued_only_for_plans_with_ai(owner: AsyncConnection[Any], tmp_path: Path) -> None:
    samples = build()
    for plan, expected in (("basic", None), ("pro", "queued")):
        university = await _university(owner, plan)
        try:
            version_id = await _version(owner, university, tmp_path, "en-policy.pdf", samples["en-policy.pdf"])
            await _run(university, tmp_path, version_id)
            row = await (
                await owner.execute(
                    "SELECT status, analysis_status FROM document_versions WHERE id = %s", (version_id,)
                )
            ).fetchone()
            jobs = await (
                await owner.execute(
                    "SELECT count(*) FROM jobs WHERE university_id = %s AND kind = 'analyse_document'", (university,)
                )
            ).fetchone()
            assert row is not None and row[0] == "ready" and row[1] == expected
            assert jobs is not None and jobs[0] == (0 if expected is None else 1)
        finally:
            await owner.execute("DELETE FROM universities WHERE id = %s", (university,))


async def test_unsupported_files_fail_with_a_code(owner: AsyncConnection[Any], tmp_path: Path) -> None:
    university = await _university(owner)
    try:
        version_id = await _version(owner, university, tmp_path, "evil.pdf", b"MZ not a document")
        with pytest.raises(JobError, match="unsupported_file"):
            await _run(university, tmp_path, version_id)
        row = await (
            await owner.execute("SELECT status, error_code FROM document_versions WHERE id = %s", (version_id,))
        ).fetchone()
        assert row == ("failed", "unsupported_file")
    finally:
        await owner.execute("DELETE FROM universities WHERE id = %s", (university,))


async def test_another_universitys_version_is_not_found(owner: AsyncConnection[Any], tmp_path: Path) -> None:
    mine, theirs = await _university(owner), await _university(owner)
    try:
        version_id = await _version(owner, theirs, tmp_path, "en-policy.pdf", build()["en-policy.pdf"])
        assert await _run(mine, tmp_path, version_id) == {"skipped": "version_not_found"}
        status = await owner.execute("SELECT status FROM document_versions WHERE id = %s", (version_id,))
        assert await status.fetchone() == ("queued",)
    finally:
        await owner.execute("DELETE FROM universities WHERE id = ANY(%s)", ([mine, theirs],))


async def test_the_worker_cannot_write_another_universitys_chunks(owner: AsyncConnection[Any], tmp_path: Path) -> None:
    mine, theirs = await _university(owner), await _university(owner)
    try:
        version_id = await _version(owner, theirs, tmp_path, "en-policy.pdf", build()["en-policy.pdf"])
        conn = await connect(WORKER_URL)
        await queue.set_tenant(conn, mine)
        with pytest.raises(Exception, match=r"row-level security|violates"):
            await conn.execute(
                "INSERT INTO chunks (university_id, version_id, ordinal, text) VALUES (%s, %s, 0, 'x')",
                (theirs, version_id),
            )
        await conn.close()
    finally:
        await owner.execute("DELETE FROM universities WHERE id = ANY(%s)", ([mine, theirs],))


async def test_pages_left_without_ocr_are_recorded_on_the_version(
    owner: AsyncConnection[Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Review round 3: typed pages over pictures past the best-effort OCR budget are counted, not lost silently."""
    from tests.make_samples import slide_deck_pdf
    from worker.parsing import extract

    monkeypatch.setattr(extract, "MAX_TYPED_ON_SCAN_OCR", 1)
    university = await _university(owner)
    try:
        version_id = await _version(owner, university, tmp_path, "slides.pdf", slide_deck_pdf(3))
        result = await _run(university, tmp_path, version_id)
        assert result["ocr_skipped_pages"] == 2
        row = await (
            await owner.execute("SELECT ocr_skipped_pages FROM document_versions WHERE id = %s", (version_id,))
        ).fetchone()
        assert row == (2,)
    finally:
        await owner.execute("DELETE FROM universities WHERE id = %s", (university,))
