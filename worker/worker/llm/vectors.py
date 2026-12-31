"""Embeddings in PostgreSQL (pgvector) and retrieval (architecture 2.5 Retrieve).

Every query runs on a connection scoped to one university, so row-level security keeps retrieval inside it.
Missing vectors, or vectors made by a different model, are (re)computed on demand, so changing the embedding
model heals itself. Search is exact cosine distance; there is no approximate index yet.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from psycopg.rows import dict_row

from worker.jobs.context import JobContext
from worker.llm.pipeline import criterion_text
from worker.llm.usage import embed_and_record


def literal(vector: Sequence[float]) -> str:
    return "[" + ",".join(f"{value:.7f}" for value in vector) + "]"


async def _rows(ctx: JobContext, sql: str, params: Sequence[Any] | dict[str, Any]) -> list[dict[str, Any]]:
    async with ctx.conn.cursor(row_factory=dict_row) as cursor:
        await cursor.execute(sql, params)
        return await cursor.fetchall()


async def _store(ctx: JobContext, table: str, ids: list[uuid.UUID], texts: list[str], kind: str) -> int:
    if not ids:
        return 0
    result = await embed_and_record(
        ctx.conn,
        ctx.provider,
        texts,
        "document" if kind == "document" else "query",
        university_id=ctx.university_id,
        job_id=ctx.job_id,
    )
    async with ctx.conn.cursor() as cursor:
        await cursor.executemany(
            f"UPDATE {table} SET embedding = %s::vector, embedding_model = %s WHERE id = %s",  # noqa: S608 - fixed names
            [(literal(vector), result.model, row_id) for row_id, vector in zip(ids, result.vectors, strict=True)],
        )
    return len(ids)


async def ensure_chunks(ctx: JobContext, version_ids: list[uuid.UUID], limit: int = 2000) -> int:
    if not version_ids:
        return 0
    rows = await _rows(
        ctx,
        "SELECT id, text FROM chunks WHERE version_id = ANY(%s) "
        "AND (embedding IS NULL OR embedding_model IS DISTINCT FROM %s) ORDER BY version_id, ordinal LIMIT %s",
        (version_ids, ctx.provider.embedding_model, limit),
    )
    return await _store(ctx, "chunks", [r["id"] for r in rows], [r["text"] for r in rows], "document")


async def chunk_counts(ctx: JobContext, version_ids: list[uuid.UUID]) -> tuple[int, int]:
    """(embedded, pending) chunks of these versions for the provider's embedding model. A pending chunk cannot be
    retrieved, so a verdict built while some are pending may have missed evidence (AI review M5)."""
    if not version_ids:
        return 0, 0
    rows = await _rows(
        ctx,
        "SELECT count(*) FILTER (WHERE embedding IS NOT NULL AND embedding_model = %(model)s) AS embedded, "
        "count(*) FILTER (WHERE embedding IS NULL OR embedding_model IS DISTINCT FROM %(model)s) AS pending "
        "FROM chunks WHERE version_id = ANY(%(ids)s)",
        {"model": ctx.provider.embedding_model, "ids": version_ids},
    )
    return int(rows[0]["embedded"]), int(rows[0]["pending"])


async def ensure_criteria(ctx: JobContext, criterion_ids: list[uuid.UUID] | None = None, limit: int = 1000) -> int:
    rows = await _rows(
        ctx,
        "SELECT c.id, c.code, c.title, c.standard, f.name, f.version FROM criteria c "
        "JOIN frameworks f ON f.id = c.framework_id "
        "WHERE (c.embedding IS NULL OR c.embedding_model IS DISTINCT FROM %(model)s) "
        "AND (%(ids)s::uuid[] IS NULL OR c.id = ANY(%(ids)s)) ORDER BY c.id LIMIT %(limit)s",
        {"model": ctx.provider.embedding_model, "ids": criterion_ids, "limit": limit},
    )
    texts = [criterion_text(r["code"], r["title"], r["standard"], f"{r['name']} {r['version']}") for r in rows]
    return await _store(ctx, "criteria", [r["id"] for r in rows], texts, "query")


@dataclass(frozen=True)
class CandidateCriterion:
    id: uuid.UUID
    text: str
    score: float


async def candidate_criteria(
    ctx: JobContext, version_id: uuid.UUID, document_id: uuid.UUID, limit: int
) -> list[CandidateCriterion]:
    """Criteria closest to any chunk of the version, skipping ones already linked to the document in any state
    (a person who rejected a suggestion does not see it again)."""
    rows = await _rows(
        ctx,
        """
        SELECT c.id, c.code, c.title, f.name, f.version, max(1 - (c.embedding <=> ch.embedding)) AS score
        FROM criteria c
        JOIN frameworks f ON f.id = c.framework_id
        JOIN chunks ch ON ch.version_id = %(version)s AND ch.embedding_model = %(model)s
        WHERE c.embedding_model = %(model)s
          AND NOT EXISTS (
            SELECT 1 FROM evidence_links l WHERE l.document_id = %(document)s AND l.criterion_id = c.id
          )
        GROUP BY c.id, c.code, c.title, f.name, f.version
        ORDER BY score DESC
        LIMIT %(limit)s
        """,
        {"version": version_id, "document": document_id, "model": ctx.provider.embedding_model, "limit": limit},
    )
    return [
        CandidateCriterion(r["id"], f"{r['code']} ({r['name']} {r['version']}): {r['title']}", float(r["score"]))
        for r in rows
    ]


@dataclass(frozen=True)
class Hit:
    chunk_id: uuid.UUID
    document_id: uuid.UUID
    document_code: str
    version_id: uuid.UUID
    page: int | None
    text: str
    score: float
    linked: bool  # the document is an accepted link of the criterion


LATEST_READY = """
SELECT id, document_id FROM (
    SELECT DISTINCT ON (document_id) id, document_id, status FROM document_versions ORDER BY document_id, version DESC
) latest WHERE status = 'ready'
"""


async def latest_ready_versions(ctx: JobContext) -> list[uuid.UUID]:
    return [row["id"] for row in await _rows(ctx, LATEST_READY, ())]


async def passages_for(ctx: JobContext, criterion_id: uuid.UUID, limit: int = 200) -> list[Hit]:
    """Chunks of each document's latest ready version, nearest to the criterion first. Documents a person
    rejected for this criterion are left out."""
    rows = await _rows(
        ctx,
        f"""
        WITH ready AS ({LATEST_READY}),
             query AS (SELECT embedding FROM criteria WHERE id = %(criterion)s AND embedding_model = %(model)s)
        SELECT ch.id AS chunk_id, d.id AS document_id, d.code, ch.version_id, ch.page, ch.text,
               1 - (ch.embedding <=> query.embedding) AS score,
               EXISTS (
                 SELECT 1 FROM evidence_links l
                 WHERE l.document_id = d.id AND l.criterion_id = %(criterion)s AND l.status = 'accepted'
               ) AS linked
        FROM chunks ch
        JOIN ready ON ready.id = ch.version_id
        JOIN documents d ON d.id = ready.document_id
        CROSS JOIN query
        WHERE ch.embedding_model = %(model)s
          AND NOT EXISTS (
            SELECT 1 FROM evidence_links l
            WHERE l.document_id = d.id AND l.criterion_id = %(criterion)s AND l.status = 'rejected'
          )
        ORDER BY ch.embedding <=> query.embedding
        LIMIT %(limit)s
        """,  # noqa: S608 - LATEST_READY is a constant
        {"criterion": criterion_id, "model": ctx.provider.embedding_model, "limit": limit},
    )
    return [
        Hit(
            r["chunk_id"],
            r["document_id"],
            r["code"],
            r["version_id"],
            r["page"],
            r["text"],
            float(r["score"]),
            bool(r["linked"]),
        )
        for r in rows
    ]


def select_passages(hits: list[Hit], top_k: int, per_linked: int, cap: int) -> list[Hit]:
    """The top_k nearest chunks overall, plus the best per_linked chunks of every accepted linked document, so
    evidence a person linked is always read. Ordered by document and position for the prompt."""
    chosen: dict[uuid.UUID, Hit] = {hit.chunk_id: hit for hit in hits[:top_k]}
    per_document: dict[uuid.UUID, int] = {}
    for hit in hits:
        if hit.linked and per_document.get(hit.document_id, 0) < per_linked:
            per_document[hit.document_id] = per_document.get(hit.document_id, 0) + 1
            chosen.setdefault(hit.chunk_id, hit)
    ranked = sorted(chosen.values(), key=lambda hit: -hit.score)[:cap]
    return sorted(ranked, key=lambda hit: (hit.document_code, hit.page or 0))
