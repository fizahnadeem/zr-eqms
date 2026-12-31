"""AI-4 assistant and drafting (phase 11): answers on request, with nothing stored.

The API cannot wait for the job queue, and the queue stores payloads and results; the assistant must store neither
prompts nor answers. So requests travel over Postgres LISTEN/NOTIFY, which keeps nothing on disk:

- the API LISTENs on ``assistant_<id>``, then sends ``pg_notify('assistant_request', <json>)``;
- this listener runs the request under the caller's university (row-level security, like any job) and replies on
  ``assistant_<id>`` in parts of at most 7,000 bytes (NOTIFY's limit is 8,000).

Request: {"id": 32 hex, "university": uuid, "kind": "ask" | "selfStudy" | "courseReport" | "digest",
"locale": "en" | "ar", "text": the question, the course figures or the dashboard signals (digest),
"target": criterion id for selfStudy, "programs": null for the whole
university, else programme ids: only university-wide evidence and evidence under those programmes is read}.
Only token counts are written (llm_usage, task "assist" or "draft", no job). Logs carry the kind and the outcome,
never text. Postgres must not run with log_statement enabled, or the request text would reach its log
(deploy/vm/OPERATIONS.md).
"""

import asyncio
import json
import logging
import re
import uuid
from typing import Any

from psycopg import AsyncConnection
from psycopg.rows import dict_row

from worker import queue
from worker.config import Settings
from worker.jobs.context import JobContext
from worker.llm import assist, vectors
from worker.llm.pipeline import criterion_text
from worker.llm.provider import LlmProvider, LlmRequest, LlmResult, OutputT, Passage, ProviderError
from worker.llm.usage import embed_and_record, generate_and_record
from worker.parsing.text import redact

logger = logging.getLogger("eqms.worker.assistant")

CHANNEL = "assistant_request"
PART_BYTES = 7000
MAX_TEXT = 4000
_ID = re.compile(r"^[0-9a-f]{32}$")
KINDS = ("ask", "selfStudy", "courseReport", "digest")
_slots = asyncio.Semaphore(4)


def parse(payload: str) -> dict[str, Any] | None:
    """A request, or None when it is malformed (then nothing is answered: the API times out)."""
    try:
        message = json.loads(payload)
        if not isinstance(message, dict) or not _ID.match(str(message.get("id", ""))):
            return None
        message["university"] = uuid.UUID(str(message["university"]))
        if message.get("kind") not in KINDS or message.get("locale") not in ("en", "ar"):
            return None
        text = str(message.get("text", "")).strip()
        if not text or len(text) > MAX_TEXT:
            return None
        message["text"] = text
        if message["kind"] == "selfStudy":
            message["target"] = uuid.UUID(str(message["target"]))
        programs = message.get("programs")
        message["programs"] = None if programs is None else [uuid.UUID(str(p)) for p in programs]
        return message
    except (ValueError, KeyError, TypeError):
        return None


def parts(reply: dict[str, Any]) -> list[str]:
    """The reply as NOTIFY payloads: {"i", "n", "d"} with d a slice of the JSON text, each under PART_BYTES."""
    body = json.dumps(reply, ensure_ascii=False)
    slices: list[str] = []
    current = ""
    for char in body:
        if len((current + char).encode()) > PART_BYTES - 64:
            slices.append(current)
            current = ""
        current += char
    slices.append(current)
    return [json.dumps({"i": i, "n": len(slices), "d": d}, ensure_ascii=False) for i, d in enumerate(slices)]


async def _question_passages(ctx: JobContext, question: str, programs: list[uuid.UUID] | None) -> list[Passage]:
    """The chunks nearest to the question, from each document's latest ready version, in this university only."""
    await vectors.ensure_chunks(ctx, await vectors.latest_ready_versions(ctx))
    embedded = await embed_and_record(
        ctx.conn, ctx.provider, [question], "query", university_id=ctx.university_id, job_id=None
    )
    async with ctx.conn.cursor(row_factory=dict_row) as cursor:
        await cursor.execute(
            f"""
            WITH ready AS ({vectors.LATEST_READY})
            SELECT d.code, ch.page, ch.text FROM chunks ch
            JOIN ready ON ready.id = ch.version_id
            JOIN documents d ON d.id = ready.document_id
            WHERE ch.embedding_model = %(model)s
              AND (%(whole)s OR d.program_id IS NULL OR d.program_id = ANY(%(programs)s))
            ORDER BY ch.embedding <=> %(query)s::vector
            LIMIT %(limit)s
            """,  # noqa: S608 - LATEST_READY is a constant
            {
                "model": ctx.provider.embedding_model,
                "query": vectors.literal(embedded.vectors[0]),
                "limit": ctx.ai.retrieve_top_k,
                "whole": programs is None,
                "programs": programs or [],
            },
        )
        rows = await cursor.fetchall()
    return [
        Passage(ref=f"P{i + 1}", text=r["text"], label=f"{r['code']} p.{r['page']}" if r["page"] else r["code"])
        for i, r in enumerate(rows)
    ]


async def _criterion_passages(
    ctx: JobContext, criterion_id: uuid.UUID, programs: list[uuid.UUID] | None
) -> tuple[str, list[Passage]] | None:
    async with ctx.conn.cursor(row_factory=dict_row) as cursor:
        await cursor.execute(
            "SELECT c.code, c.title, c.standard, f.name, f.version FROM criteria c "
            "JOIN frameworks f ON f.id = c.framework_id WHERE c.id = %s",
            (criterion_id,),
        )
        criterion = await cursor.fetchone()
    if criterion is None:
        return None
    await vectors.ensure_criteria(ctx, [criterion_id])
    await vectors.ensure_chunks(ctx, await vectors.latest_ready_versions(ctx))
    candidates = await vectors.passages_for(ctx, criterion_id)
    if programs is not None:
        async with ctx.conn.cursor() as cursor:
            await cursor.execute(
                "SELECT id FROM documents WHERE program_id IS NULL OR program_id = ANY(%s)", (programs,)
            )
            visible = {row[0] for row in await cursor.fetchall()}
        candidates = [hit for hit in candidates if hit.document_id in visible]
    hits = vectors.select_passages(
        candidates,
        ctx.ai.retrieve_top_k,
        ctx.ai.retrieve_per_linked_document,
        ctx.ai.retrieve_max_passages,
    )
    passages = [
        Passage(ref=f"P{i + 1}", text=h.text, label=f"{h.document_code} p.{h.page}" if h.page else h.document_code)
        for i, h in enumerate(hits)
    ]
    text = criterion_text(
        criterion["code"], criterion["title"], criterion["standard"], f"{criterion['name']} {criterion['version']}"
    )
    return text, passages


async def run(ctx: JobContext, message: dict[str, Any]) -> dict[str, Any]:
    async def call(request: LlmRequest[OutputT]) -> LlmResult[OutputT]:
        return await generate_and_record(ctx.conn, ctx.provider, request, university_id=ctx.university_id, job_id=None)

    kind, locale, text = message["kind"], message["locale"], message["text"]
    if kind == "ask":
        # A typed question is untrusted text like a document: identifiers are stripped before it is embedded or
        # shown to the model (rule 3.5). The other kinds carry figures and signals built by the API.
        text, _ = redact(text)
        outcome = await assist.answer(call, text, await _question_passages(ctx, text, message["programs"]), locale)
    elif kind == "selfStudy":
        found = await _criterion_passages(ctx, message["target"], message["programs"])
        if found is None:
            return {"status": "not_found"}
        outcome = await assist.draft_self_study(call, found[0], found[1], locale)
    elif kind == "digest":
        outcome = await assist.draft_digest(call, text, locale)
    else:
        outcome = await assist.draft_course_report(call, text, locale)
    return {
        "status": outcome.status,
        "text": outcome.text,
        "sources": [{"code": s.code, "label": s.label, "quote": s.quote} for s in outcome.sources],
        "dropped": outcome.dropped,
        "model": outcome.model,
    }


async def handle(provider: LlmProvider, settings: Settings, payload: str, ai: Any) -> None:
    message = parse(payload)
    if message is None:
        logger.warning("assistant_bad_request")
        return
    reply: dict[str, Any]
    async with _slots, await AsyncConnection.connect(settings.database_url, autocommit=True) as conn:
        await queue.set_tenant(conn, message["university"])
        try:
            ctx = JobContext(conn=conn, provider=provider, job_id=None, university_id=message["university"], ai=ai)
            reply = await run(ctx, message)
        except ProviderError as error:
            reply = {"status": "failed", "error": error.code}
        except Exception as error:
            # The type name only: exception messages can quote documents.
            reply = {"status": "failed", "error": f"unexpected_{type(error).__name__}"[:80]}
        finally:
            await queue.clear_tenant(conn)
        for part in parts(reply):
            await conn.execute("SELECT pg_notify(%s, %s)", (f"assistant_{message['id']}", part))
    logger.info("assistant", extra={"kind": message["kind"], "outcome": reply.get("status")})


async def listen(provider: LlmProvider, settings: Settings, stop: asyncio.Event, ai: Any) -> None:
    """LISTEN on CHANNEL until stopped; each request is answered in its own task and connection."""
    tasks: set[asyncio.Task[None]] = set()
    while not stop.is_set():
        try:
            async with await AsyncConnection.connect(settings.database_url, autocommit=True) as conn:
                await conn.execute(f"LISTEN {CHANNEL}")
                while not stop.is_set():
                    async for note in conn.notifies(timeout=1.0):
                        task = asyncio.create_task(handle(provider, settings, note.payload, ai))
                        tasks.add(task)
                        task.add_done_callback(tasks.discard)
        except Exception as error:
            logger.warning("assistant_listen_error", extra={"error_type": type(error).__name__})
            try:
                await asyncio.wait_for(stop.wait(), timeout=5)
            except TimeoutError:
                pass
    if tasks:
        await asyncio.gather(*tasks, return_exceptions=True)
