"""PostgreSQL job queue. Claims with FOR UPDATE SKIP LOCKED, so several worker tasks never take the same job."""

import uuid
from dataclasses import dataclass
from typing import Any

from psycopg import AsyncConnection
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from worker.llm.retry import backoff_seconds

CLAIM_SQL = """
UPDATE jobs SET status = 'running', attempts = attempts + 1, started_at = now(), error_code = NULL
WHERE id = (
    SELECT id FROM jobs
    WHERE (status = 'queued' AND run_after <= now())
       OR (status = 'running' AND started_at < now() - make_interval(secs => %(stale_after)s))
    ORDER BY run_after
    FOR UPDATE SKIP LOCKED
    LIMIT 1
)
RETURNING id, university_id, kind, payload, attempts, max_attempts
"""


@dataclass(frozen=True)
class ClaimedJob:
    id: uuid.UUID
    university_id: uuid.UUID
    kind: str
    payload: dict[str, Any]
    attempts: int
    max_attempts: int


async def claim(conn: AsyncConnection[Any], stale_after_seconds: int) -> ClaimedJob | None:
    async with conn.transaction(), conn.cursor(row_factory=dict_row) as cursor:
        await cursor.execute(CLAIM_SQL, {"stale_after": stale_after_seconds})
        row = await cursor.fetchone()
    return ClaimedJob(**row) if row else None


async def set_tenant(conn: AsyncConnection[Any], university_id: uuid.UUID) -> None:
    """Scope this connection to one university for the length of a job, so row-level security applies to every write.

    Session-level (not transaction-local) because connections autocommit: usage rows for failed model calls
    must survive the job failing. clear_tenant() and the pool's reset callback always undo it.
    """
    await conn.execute("SELECT set_config('app.university_id', %s, false)", (str(university_id),))


async def clear_tenant(conn: AsyncConnection[Any]) -> None:
    await conn.execute("SELECT set_config('app.university_id', '', false)")


async def complete(conn: AsyncConnection[Any], job: ClaimedJob, result: dict[str, Any]) -> None:
    await conn.execute(
        "UPDATE jobs SET status = 'done', result = %s, finished_at = now() WHERE id = %s",
        (Jsonb(result), job.id),
    )


async def fail(conn: AsyncConnection[Any], job: ClaimedJob, error_code: str, *, retryable: bool) -> str:
    """Re-queue with backoff while attempts remain; otherwise mark failed. Returns the new status."""
    if retryable and job.attempts < job.max_attempts:
        delay = backoff_seconds(job.attempts, base=5.0, cap=300.0)
        await conn.execute(
            "UPDATE jobs SET status = 'queued', error_code = %s, run_after = now() + make_interval(secs => %s) "
            "WHERE id = %s",
            (error_code, delay, job.id),
        )
        return "queued"
    await conn.execute(
        "UPDATE jobs SET status = 'failed', error_code = %s, finished_at = now() WHERE id = %s",
        (error_code, job.id),
    )
    return "failed"
