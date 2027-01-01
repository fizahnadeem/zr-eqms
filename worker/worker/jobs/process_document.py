"""process_document: one uploaded file version to stored, identifier-free text chunks (EVD-1).

Payload: {"version_id": "<uuid>"}. The connection is already scoped to the job's university, so a version
from another university is simply not found. The file is read from the read-only files volume; its text is
never logged, and the job result carries counts only.
"""

import asyncio
import uuid
from pathlib import Path
from typing import Any

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from worker.jobs.context import JobContext, JobError
from worker.parsing.errors import ParseError
from worker.parsing.extract import extract_pages
from worker.parsing.text import Prepared, prepare

MAX_FILE_BYTES = 20 * 1024 * 1024
ANALYSE_JOB = "analyse_document"
# Plans that include AI (api/app/core/plans.py, Feature.AI; api/tests/test_billing.py keeps the two in step).
AI_PLANS = ("pro", "enterprise")


def _process(path: Path) -> tuple[Prepared, int | None, bool, int]:
    try:
        size = path.stat().st_size
    except FileNotFoundError:
        raise ParseError("file_missing") from None
    if size > MAX_FILE_BYTES:
        raise ParseError("file_too_large")
    kind, pages = extract_pages(path.read_bytes())
    # Page counts mean something for PDFs and scans; Word files have no pages and sheets are not pages.
    page_count = len(pages) if kind in ("pdf", "jpeg", "png", "tiff") else None
    skipped = sum(page.ocr_skipped for page in pages)
    return prepare(pages), page_count, any(page.ocr for page in pages), skipped


async def _set_status(ctx: JobContext, version_id: uuid.UUID, status: str, error_code: str | None = None) -> None:
    await ctx.conn.execute(
        "UPDATE document_versions SET status = %s, error_code = %s, processed_at = "
        "CASE WHEN %s IN ('ready', 'failed') THEN now() ELSE processed_at END WHERE id = %s",
        (status, error_code, status, version_id),
    )


async def run(ctx: JobContext, payload: dict[str, Any]) -> dict[str, Any]:
    try:
        version_id = uuid.UUID(str(payload.get("version_id")))
    except ValueError:
        raise JobError("invalid_payload") from None

    async with ctx.conn.cursor(row_factory=dict_row) as cursor:
        await cursor.execute("SELECT storage_key FROM document_versions WHERE id = %s", (version_id,))
        row = await cursor.fetchone()
    if row is None:
        # Deleted before the worker got to it: nothing to do.
        return {"skipped": "version_not_found"}

    await _set_status(ctx, version_id, "processing")
    try:
        # Parsing and OCR are blocking and CPU-bound: run them off the event loop.
        prepared, page_count, scanned, ocr_skipped = await asyncio.to_thread(
            _process, ctx.files_root / row["storage_key"]
        )
        if not prepared.chunks:
            raise ParseError("no_text_found")
    except ParseError as error:
        await _set_status(ctx, version_id, "failed", error.code)
        raise JobError(error.code) from None
    except Exception:
        if ctx.final_attempt:
            await _set_status(ctx, version_id, "failed", "processing_failed")
        raise

    plan_row = await (
        await ctx.conn.execute("SELECT plan FROM universities WHERE id = %s", (ctx.university_id,))
    ).fetchone()
    ai = plan_row is not None and plan_row[0] in AI_PLANS
    async with ctx.conn.transaction():
        await ctx.conn.execute("DELETE FROM chunks WHERE version_id = %s", (version_id,))
        async with ctx.conn.cursor() as cursor:
            await cursor.executemany(
                "INSERT INTO chunks (university_id, version_id, ordinal, page, text) VALUES (%s, %s, %s, %s, %s)",
                [(ctx.university_id, version_id, chunk.ordinal, chunk.page, chunk.text) for chunk in prepared.chunks],
            )
        await ctx.conn.execute(
            "UPDATE document_versions SET status = 'ready', error_code = NULL, language = %s, scanned = %s, "
            "page_count = %s, char_count = %s, redaction_count = %s, ocr_skipped_pages = %s, processed_at = now(), "
            "analysis_status = %s, analysis_error = NULL WHERE id = %s",
            (
                prepared.language,
                scanned,
                page_count,
                prepared.char_count,
                prepared.redactions,
                ocr_skipped,
                "queued" if ai else None,
                version_id,
            ),
        )
        # Phase 5: embeddings, extraction and criterion suggestions run as their own job, so a model outage never
        # holds up text extraction. Identifiers only in the payload. Only for plans with AI (phase 10).
        if ai:
            await ctx.conn.execute(
                "INSERT INTO jobs (university_id, kind, payload) VALUES (%s, %s, %s)",
                (ctx.university_id, ANALYSE_JOB, Jsonb({"version_id": str(version_id)})),
            )
    return {
        "chunks": len(prepared.chunks),
        "pages": page_count,
        "scanned": scanned,
        "language": prepared.language,
        "redactions": prepared.redactions,
        "ocr_skipped_pages": ocr_skipped,
    }
