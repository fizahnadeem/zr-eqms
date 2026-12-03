"""Queue behaviour against the compose database: parallel claims, retries, usage rows and tenant scoping.

Run by deploy/vm/scripts/test-backend.sh against eqms_test. Needs TEST_OWNER_DATABASE_URL (eqms_owner)
and TEST_WORKER_DATABASE_URL (eqms_worker); skipped otherwise.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from psycopg import AsyncConnection, errors

from worker import queue
from worker.llm.demo import DemoProvider
from worker.main import run_one

OWNER_URL = os.environ.get("TEST_OWNER_DATABASE_URL")
WORKER_URL = os.environ.get("TEST_WORKER_DATABASE_URL")


def _is_test_database(url: str | None) -> bool:
    # These tests create and delete rows; never let them near a real database.
    return url is not None and url.rsplit("/", 1)[-1].split("?")[0].endswith("_test")


if OWNER_URL and not _is_test_database(OWNER_URL):
    raise RuntimeError("database tests run only against a *_test database (deploy/vm/scripts/test-backend.sh)")
pytestmark = pytest.mark.skipif(not (OWNER_URL and WORKER_URL), reason="needs the compose database")


async def connect(url: str | None) -> AsyncConnection[Any]:
    assert url
    return await AsyncConnection.connect(url, autocommit=True)


@pytest.fixture
async def university() -> AsyncIterator[uuid.UUID]:
    owner = await connect(OWNER_URL)
    # Start from an empty queue so other runs' jobs cannot be claimed here.
    await owner.execute("DELETE FROM jobs")
    row = await (
        await owner.execute(
            "INSERT INTO universities (name, slug) VALUES ('Queue test', %s) RETURNING id",
            (f"q-{uuid.uuid4().hex[:8]}",),
        )
    ).fetchone()
    assert row
    yield row[0]
    await owner.execute("DELETE FROM universities WHERE id = %s", (row[0],))
    await owner.close()


async def enqueue(university_id: uuid.UUID, kind: str, payload: str, count: int = 1) -> None:
    owner = await connect(OWNER_URL)
    for _ in range(count):
        await owner.execute(
            "INSERT INTO jobs (university_id, kind, payload) VALUES (%s, %s, %s::jsonb)", (university_id, kind, payload)
        )
    await owner.close()


async def test_parallel_workers_never_claim_the_same_job(university: uuid.UUID) -> None:
    await enqueue(university, "llm_smoke", '{"sample": 0}', count=10)
    conns = [await connect(WORKER_URL) for _ in range(10)]
    claimed = await asyncio.gather(*(queue.claim(conn, 900) for conn in conns))
    ids = [job.id for job in claimed if job]
    assert len(ids) == 10 and len(set(ids)) == 10
    for conn in conns:
        await conn.close()


async def test_a_job_runs_and_records_usage_for_its_university(university: uuid.UUID) -> None:
    await enqueue(university, "llm_smoke", '{"sample": 0}')
    conn = await connect(WORKER_URL)
    job = await queue.claim(conn, 900)
    assert job
    assert await run_one(conn, DemoProvider(), job) == "done"
    await queue.set_tenant(conn, university)
    usage = await (
        await conn.execute("SELECT provider, success FROM llm_usage WHERE job_id = %s", (job.id,))
    ).fetchall()
    result = await (await conn.execute("SELECT status, result FROM jobs WHERE id = %s", (job.id,))).fetchone()
    await conn.close()
    assert usage == [("demo", True)]
    assert result and result[0] == "done" and result[1]["verified"] is True


async def test_invalid_jobs_fail_without_retry_and_unknown_kinds_are_refused(university: uuid.UUID) -> None:
    await enqueue(university, "llm_smoke", '{"sample": 99}')
    await enqueue(university, "no_such_kind", "{}")
    conn = await connect(WORKER_URL)
    outcomes = []
    for _ in range(2):
        job = await queue.claim(conn, 900)
        assert job
        outcomes.append(await run_one(conn, DemoProvider(), job))
    await conn.close()
    assert outcomes == ["failed", "failed"]


async def test_the_worker_cannot_write_usage_for_another_university(university: uuid.UUID) -> None:
    conn = await connect(WORKER_URL)
    await queue.set_tenant(conn, uuid.uuid4())
    with pytest.raises(errors.InsufficientPrivilege):
        await conn.execute(
            "INSERT INTO llm_usage (university_id, provider, model, task, input_tokens, output_tokens, latency_ms, "
            "success) VALUES (%s, 'demo', 'm', 'evaluate', 1, 1, 1, true)",
            (university,),
        )
    await conn.close()
