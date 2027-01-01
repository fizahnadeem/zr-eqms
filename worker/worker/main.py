"""Worker entry point: N concurrent loops that claim, run and settle jobs. Stops cleanly on SIGTERM."""

import asyncio
import logging
import signal
from typing import Any

from psycopg import AsyncConnection
from psycopg_pool import AsyncConnectionPool

from worker import assistant, queue
from worker.config import Settings, get_settings
from worker.jobs.context import AiLimits, JobContext, JobError
from worker.jobs.registry import HANDLERS
from worker.llm.factory import build_provider
from worker.llm.provider import LlmProvider, ProviderError
from worker.log import configure_logging, loop_exception_handler
from worker.parsing import ocr

logger = logging.getLogger("eqms.worker")


def ai_limits(settings: Settings) -> AiLimits:
    return AiLimits(
        extract_max_chars=settings.extract_max_chars,
        retrieve_top_k=settings.retrieve_top_k,
        retrieve_per_linked_document=settings.retrieve_per_linked_document,
        retrieve_max_passages=settings.retrieve_max_passages,
        suggest_candidates=settings.suggest_candidates,
        suggest_min_confidence=settings.suggest_min_confidence,
    )


async def run_one(
    conn: AsyncConnection[Any], provider: LlmProvider, job: queue.ClaimedJob, settings: Settings | None = None
) -> str:
    handler = HANDLERS.get(job.kind)
    await queue.set_tenant(conn, job.university_id)
    try:
        if handler is None:
            raise JobError("unknown_job_kind")
        # Handlers wrap multi-statement writes in conn.transaction() themselves.
        ctx = JobContext(
            conn=conn,
            provider=provider,
            job_id=job.id,
            university_id=job.university_id,
            files_root=settings.files_root if settings else JobContext.files_root,
            final_attempt=job.attempts >= job.max_attempts,
            ai=ai_limits(settings) if settings else AiLimits(),
        )
        result = await handler(ctx, job.payload)
        await queue.complete(conn, job, result)
        return "done"
    except (JobError, ProviderError) as error:
        code, retryable = error.code, error.retryable
    except Exception as error:
        # The type name only: exception messages can quote documents.
        code, retryable = f"unexpected_{type(error).__name__}"[:80], True
    finally:
        await queue.clear_tenant(conn)
    return await queue.fail(conn, job, code, retryable=retryable)


async def loop(pool: AsyncConnectionPool[Any], provider: LlmProvider, settings: Settings, stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            async with pool.connection() as conn:
                job = await queue.claim(conn, settings.stale_after_seconds)
                if job is not None:
                    outcome = await run_one(conn, provider, job, settings)
                    logger.info("job", extra={"job_id": str(job.id), "kind": job.kind, "outcome": outcome})
                    continue
        except Exception as error:
            logger.warning("loop_error", extra={"error_type": type(error).__name__})
        try:
            await asyncio.wait_for(stop.wait(), timeout=settings.poll_interval_seconds)
        except TimeoutError:
            pass


async def main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)
    asyncio.get_running_loop().set_exception_handler(loop_exception_handler)
    provider = build_provider(settings)
    ocr.configure(settings.ocr_concurrency)
    stop = asyncio.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        asyncio.get_running_loop().add_signal_handler(sig, stop.set)

    async with AsyncConnectionPool(
        settings.database_url,
        min_size=1,
        max_size=settings.concurrency,
        kwargs={"autocommit": True},
        reset=queue.clear_tenant,
        open=False,
    ) as pool:
        await pool.wait()
        logger.info("started", extra={"provider": provider.name, "concurrency": settings.concurrency})
        await asyncio.gather(
            assistant.listen(provider, settings, stop, ai_limits(settings)),
            *(loop(pool, provider, settings, stop) for _ in range(settings.concurrency)),
        )
    logger.info("stopped")


if __name__ == "__main__":
    asyncio.run(main())
