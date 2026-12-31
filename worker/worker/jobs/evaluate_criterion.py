"""evaluate_criterion: judge one criterion against the university's evidence (AI-2) and store the verdict for a
person to review (AI-3). Payload: {"criterion_id": "<uuid>"}. Queued by the API.

Retrieve -> evaluate -> verify (architecture 2.5). The stored status is the one after the quote check: a quote that
is not word for word in the passage it came from turns the verdict into "unclear". Nothing counts towards
readiness until a reviewer accepts or changes it.

The verdict also records how many chunks of the evidence had vectors when it was made (AI review M5): chunks still
waiting for an embedding cannot be retrieved, so the reviewer is told the verdict may have missed evidence. The
quote check's flags (quote_too_short, instruction_like, ...) are stored too (M2).
"""

import uuid
from typing import Any

from psycopg.rows import dict_row

from worker.jobs.context import JobContext, JobError
from worker.llm import vectors
from worker.llm.pipeline import criterion_text, evaluate
from worker.llm.provider import LlmRequest, LlmResult, Passage
from worker.llm.schemas import CriterionVerdict
from worker.llm.usage import generate_and_record

# Chunks embedded on demand per evaluation; the rest stay pending and are counted on the verdict.
EMBED_LIMIT = 2000

INSERT_VERDICT = """
INSERT INTO verdicts (university_id, criterion_id, status, suggested_status, verified, quote, rationale, confidence,
                      document_id, chunk_id, page, passages, provider, model, job_id, flags, chunks_embedded,
                      chunks_pending)
VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
RETURNING id
"""


async def run(ctx: JobContext, payload: dict[str, Any]) -> dict[str, Any]:
    try:
        criterion_id = uuid.UUID(str(payload.get("criterion_id")))
    except ValueError:
        raise JobError("invalid_payload") from None

    async with ctx.conn.cursor(row_factory=dict_row) as cursor:
        await cursor.execute(
            "SELECT c.code, c.title, c.standard, f.name, f.version FROM criteria c "
            "JOIN frameworks f ON f.id = c.framework_id WHERE c.id = %s",
            (criterion_id,),
        )
        criterion = await cursor.fetchone()
    if criterion is None:
        # Another university's criterion, or one deleted with its framework: nothing to do.
        return {"skipped": "criterion_not_found"}

    await vectors.ensure_criteria(ctx, [criterion_id])
    versions = await vectors.latest_ready_versions(ctx)
    await vectors.ensure_chunks(ctx, versions, limit=EMBED_LIMIT)
    embedded, pending = await vectors.chunk_counts(ctx, versions)
    hits = vectors.select_passages(
        await vectors.passages_for(ctx, criterion_id),
        ctx.ai.retrieve_top_k,
        ctx.ai.retrieve_per_linked_document,
        ctx.ai.retrieve_max_passages,
    )
    passages = [
        Passage(
            ref=f"P{index + 1}",
            text=hit.text,
            label=f"{hit.document_code} p.{hit.page}" if hit.page else hit.document_code,
        )
        for index, hit in enumerate(hits)
    ]
    hit_by_ref = {passage.ref: hit for passage, hit in zip(passages, hits, strict=True)}

    async def call(request: LlmRequest[CriterionVerdict]) -> LlmResult[CriterionVerdict]:
        return await generate_and_record(
            ctx.conn, ctx.provider, request, university_id=ctx.university_id, job_id=ctx.job_id
        )

    text = criterion_text(
        criterion["code"], criterion["title"], criterion["standard"], f"{criterion['name']} {criterion['version']}"
    )
    evaluation = await evaluate(call, text, passages)
    checked = evaluation.checked
    source = hit_by_ref.get(checked.passage.ref) if checked.passage else None
    model = evaluation.result.model if evaluation.result else "none"
    async with ctx.conn.cursor() as insert:
        await insert.execute(
            INSERT_VERDICT,
            (
                ctx.university_id,
                criterion_id,
                checked.verdict.status,
                checked.suggested,
                checked.verified,
                checked.verdict.quote,
                checked.verdict.rationale,
                round(checked.verdict.confidence, 2),
                source.document_id if source else None,
                source.chunk_id if source else None,
                source.page if source else None,
                len(passages),
                ctx.provider.name,
                model,
                ctx.job_id,
                list(checked.flags),
                embedded,
                pending,
            ),
        )
        verdict_row = await insert.fetchone()
    assert verdict_row is not None
    # Status and counts only: the quote and rationale stay out of job results and logs (rule 3.2.4).
    return {
        "verdict_id": str(verdict_row[0]),
        "status": checked.verdict.status,
        "suggested": checked.suggested,
        "verified": checked.verified,
        "passages": len(passages),
        "model": model,
        "flags": list(checked.flags),
        "chunks_embedded": embedded,
        "chunks_pending": pending,
    }
