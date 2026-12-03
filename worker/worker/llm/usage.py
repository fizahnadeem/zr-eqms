"""Records token usage for every model call, successful or failed (architecture 2.5). Counts only, never text."""

import time
import uuid
from typing import Any

from psycopg import AsyncConnection

from worker.llm.provider import EmbedKind, EmbedResult, LlmProvider, LlmRequest, LlmResult, OutputT, ProviderError

INSERT_SQL = """
INSERT INTO llm_usage
    (university_id, job_id, provider, model, task, input_tokens, output_tokens, latency_ms, success, error_code)
VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
"""


async def _record(
    conn: AsyncConnection[Any],
    university_id: uuid.UUID,
    job_id: uuid.UUID | None,
    provider: str,
    model: str,
    task: str,
    tokens: tuple[int, int],
    latency_ms: int,
    error_code: str | None,
) -> None:
    await conn.execute(
        INSERT_SQL,
        (
            university_id,
            job_id,
            provider,
            model,
            task,
            tokens[0],
            tokens[1],
            latency_ms,
            error_code is None,
            error_code,
        ),
    )


async def generate_and_record(
    conn: AsyncConnection[Any],
    provider: LlmProvider,
    request: LlmRequest[OutputT],
    *,
    university_id: uuid.UUID,
    job_id: uuid.UUID | None,
) -> LlmResult[OutputT]:
    started = time.perf_counter()
    try:
        result = await provider.generate(request)
    except ProviderError as error:
        latency = round((time.perf_counter() - started) * 1000)
        tokens = (error.input_tokens, error.output_tokens)
        await _record(conn, university_id, job_id, provider.name, "unknown", request.task, tokens, latency, error.code)
        raise
    tokens = (result.input_tokens, result.output_tokens)
    await _record(
        conn, university_id, job_id, provider.name, result.model, request.task, tokens, result.latency_ms, None
    )
    return result


async def embed_and_record(
    conn: AsyncConnection[Any],
    provider: LlmProvider,
    texts: list[str],
    kind: EmbedKind,
    *,
    university_id: uuid.UUID,
    job_id: uuid.UUID | None,
) -> EmbedResult:
    started = time.perf_counter()
    model = provider.embedding_model
    try:
        result = await provider.embed(texts, kind)
    except ProviderError as error:
        latency = round((time.perf_counter() - started) * 1000)
        await _record(conn, university_id, job_id, provider.name, model, "embed", (0, 0), latency, error.code)
        raise
    await _record(
        conn,
        university_id,
        job_id,
        provider.name,
        result.model,
        "embed",
        (result.input_tokens, 0),
        result.latency_ms,
        None,
    )
    return result
