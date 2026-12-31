"""analyse_document: after text extraction, embed the chunks, extract structured fields (AI-1) and suggest which
criteria the document is evidence for (AI-3, "AI suggestion" tags a person accepts or rejects).

Payload: {"version_id": "<uuid>"}. Queued by process_document. Only the latest version of a document is
analysed. The extraction is a suggestion shown next to the record; it never changes the record's own fields.
"""

import uuid
from typing import Any

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from worker.jobs.context import JobContext, JobError
from worker.llm import vectors
from worker.llm.pipeline import analyse
from worker.llm.provider import Candidate, LlmRequest, LlmResult, ProviderError
from worker.llm.schemas import DocumentExtraction
from worker.llm.usage import generate_and_record


async def _set(ctx: JobContext, version_id: uuid.UUID, status: str, error: str | None = None) -> None:
    await ctx.conn.execute(
        "UPDATE document_versions SET analysis_status = %s, analysis_error = %s WHERE id = %s",
        (status, error, version_id),
    )


async def run(ctx: JobContext, payload: dict[str, Any]) -> dict[str, Any]:
    try:
        version_id = uuid.UUID(str(payload.get("version_id")))
    except ValueError:
        raise JobError("invalid_payload") from None

    async with ctx.conn.cursor(row_factory=dict_row) as cursor:
        await cursor.execute(
            "SELECT v.status, v.document_id, NOT EXISTS (SELECT 1 FROM document_versions n "
            "WHERE n.document_id = v.document_id AND n.version > v.version) AS latest "
            "FROM document_versions v WHERE v.id = %s",
            (version_id,),
        )
        row = await cursor.fetchone()
        if row is None:
            return {"skipped": "version_not_found"}
        if row["status"] != "ready" or not row["latest"]:
            return {"skipped": "not_latest_ready_version"}
        await cursor.execute("SELECT text FROM chunks WHERE version_id = %s ORDER BY ordinal", (version_id,))
        text = "\n\n".join(chunk["text"] for chunk in await cursor.fetchall())
    document_id: uuid.UUID = row["document_id"]

    async def call(request: LlmRequest[DocumentExtraction]) -> LlmResult[DocumentExtraction]:
        return await generate_and_record(
            ctx.conn, ctx.provider, request, university_id=ctx.university_id, job_id=ctx.job_id
        )

    await _set(ctx, version_id, "running")
    try:
        embedded = await vectors.ensure_chunks(ctx, [version_id])
        await vectors.ensure_criteria(ctx)
        found = await vectors.candidate_criteria(ctx, version_id, document_id, ctx.ai.suggest_candidates)
        candidates = [Candidate(ref=f"C{index + 1}", text=item.text) for index, item in enumerate(found)]
        analysis = await analyse(
            call,
            text,
            candidates,
            max_chars=ctx.ai.extract_max_chars,
            min_confidence=ctx.ai.suggest_min_confidence,
        )
    except ProviderError as error:
        if error.retryable and not ctx.final_attempt:
            await _set(ctx, version_id, "queued")
            raise
        await _set(ctx, version_id, "failed", error.code)
        raise JobError(error.code) from None

    by_ref = {candidate.ref: item.id for candidate, item in zip(candidates, found, strict=True)}
    async with ctx.conn.transaction():
        await ctx.conn.execute(
            "UPDATE document_versions SET analysis_status = 'done', analysis_error = NULL, extraction = %s, "
            "analysed_at = now() WHERE id = %s",
            (Jsonb(analysis.extraction.model_dump(exclude={"relevant_criteria"})), version_id),
        )
        async with ctx.conn.cursor() as cursor:
            # A link a person already made or decided is never touched (ON CONFLICT DO NOTHING).
            await cursor.executemany(
                "INSERT INTO evidence_links (university_id, document_id, criterion_id, status, source, confidence) "
                "VALUES (%s, %s, %s, 'suggested', 'ai', %s) ON CONFLICT (document_id, criterion_id) DO NOTHING",
                [(ctx.university_id, document_id, by_ref[ref], round(score, 2)) for ref, score in analysis.matches],
            )
    return {
        "embedded_chunks": embedded,
        "candidates": len(candidates),
        "suggested": len(analysis.matches),
        "flags": list(analysis.flags),
        "model": analysis.result.model,
    }
