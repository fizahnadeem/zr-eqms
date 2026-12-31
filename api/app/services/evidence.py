"""Evidence library (EVD-1, EVD-2, AI-3). Runs in tenant_session(), so row-level security keeps every query
inside the caller's university; another university's document is simply not found."""

import uuid
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import delete as sql_delete
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import Chunk, Criterion, Document, DocumentVersion, EvidenceLink, Job, Program
from app.schemas.evidence import (
    AnalysisOut,
    EvidenceOut,
    EvidenceText,
    TagOut,
    TextPage,
    UploadFields,
    VersionFields,
    VersionOut,
)
from app.services import audit, billing
from app.services.files import StoredFile
from app.services.scope import Scope

PROCESS_JOB = "process_document"


def _loaded() -> tuple[object, ...]:
    return (
        selectinload(Document.versions),
        selectinload(Document.links).joinedload(EvidenceLink.criterion).joinedload(Criterion.framework),
    )


def _analysis(version: DocumentVersion) -> AnalysisOut | None:
    if version.analysis_status is None:
        return None
    data = version.extraction or {}
    return AnalysisOut(
        status=version.analysis_status,
        error_code=version.analysis_error,
        title=data.get("title") or None,
        document_type=data.get("document_type") or None,
        academic_year=data.get("academic_year") or None,
        summary=data.get("summary") or None,
        topics=list(data.get("topics") or []),
    )


def to_out(document: Document) -> EvidenceOut:
    latest = document.versions[-1]
    return EvidenceOut(
        id=document.code,
        title=document.title,
        type=document.type,
        program=document.program,
        program_id=str(document.program_id) if document.program_id else None,
        file_name=latest.file_name,
        size_kb=max(1, round(latest.size_bytes / 1024)),
        owner=document.owner_name,
        expires_on=document.expires_on,
        uploaded_at=document.created_at.date(),
        processing=latest.status,
        processing_error=latest.error_code,
        language=latest.language,
        scanned=latest.scanned,
        page_count=latest.page_count,
        analysis=_analysis(latest),
        tags=[
            TagOut(
                id=str(link.id),
                criterion_id=link.criterion.code,
                criterion_title=link.criterion.title,
                framework=f"{link.criterion.framework.name} {link.criterion.framework.version}",
                status=link.status,
                confidence=float(link.confidence) if link.confidence is not None else 1.0,
                source=link.source,
            )
            # Links to a framework the university no longer uses are hidden with it (REG-1, row-level security).
            for link in sorted(
                (link for link in document.links if link.criterion is not None), key=lambda link: link.criterion.code
            )
        ],
        versions=[
            VersionOut(
                version=v.version,
                uploaded_at=v.created_at.date(),
                uploaded_by=v.uploaded_by_label,
                note=v.note,
                file_name=v.file_name,
            )
            for v in document.versions
        ],
    )


async def list_evidence(session: AsyncSession) -> list[EvidenceOut]:
    rows = await session.execute(select(Document).options(*_loaded()).order_by(Document.code))  # type: ignore[arg-type]
    return [to_out(document) for document in rows.scalars().unique()]


async def changeable_codes(session: AsyncSession, scope: Scope) -> set[str]:
    """The codes of the records the caller may change (services/scope.py: whole, university-wide records, own
    uploads, own programmes)."""
    query = select(Document.code)
    if not scope.whole:
        query = query.where(
            Document.program_id.is_(None)
            | (Document.created_by == scope.user_id)
            | Document.program_id.in_(scope.seen_programs or [uuid.uuid4()])
        )
    return set(await session.scalars(query))


async def get_document(session: AsyncSession, code: str) -> Document:
    row = await session.execute(select(Document).where(Document.code == code).options(*_loaded()))  # type: ignore[arg-type]
    document = row.scalars().unique().one_or_none()
    if document is None:
        raise ApiError(404, "evidence_not_found")
    return document


async def _next_code(session: AsyncSession, university_id: uuid.UUID) -> str:
    """A code is never given twice (QA bug #1): one more than the higher of the highest number ever given
    (evidence_code_counters, migration 0024) and the highest code still in use. A deleted record's code stays
    unused, so an old citation of it keeps reporting the record as missing instead of pointing at a new one."""
    # Serialises code allocation per university for the length of this transaction.
    await session.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": f"documents:{university_id}"})
    highest = await session.scalar(
        text("SELECT COALESCE(MAX(substring(code FROM '^EV-([0-9]+)$')::int), 0) FROM documents")
    )
    given = await session.scalar(
        text("SELECT last_number FROM evidence_code_counters WHERE university_id = :u"), {"u": university_id}
    )
    number = max(int(highest or 0), int(given or 0)) + 1
    await session.execute(
        text(
            "INSERT INTO evidence_code_counters (university_id, last_number) VALUES (:u, :n) "
            "ON CONFLICT (university_id) DO UPDATE SET last_number = EXCLUDED.last_number"
        ),
        {"u": university_id, "n": number},
    )
    return f"EV-{number:03d}"


def _version(document_id: uuid.UUID, number: int, actor: Principal, stored: StoredFile, note: str) -> DocumentVersion:
    return DocumentVersion(
        id=uuid.uuid4(),
        university_id=actor.university_id,
        document_id=document_id,
        version=number,
        file_name=stored.file_name,
        kind=stored.kind,
        size_bytes=stored.size_bytes,
        sha256=stored.sha256,
        storage_key=stored.key,
        uploaded_by=actor.user_id,
        uploaded_by_label=actor.name,
        note=note.strip(),
        status="queued",
        scanned=False,
    )


def _enqueue(session: AsyncSession, university_id: uuid.UUID, version_id: uuid.UUID) -> None:
    # Identifiers only: the worker reads the file and writes the text itself.
    session.add(Job(university_id=university_id, kind=PROCESS_JOB, payload={"version_id": str(version_id)}))


async def create(session: AsyncSession, actor: Principal, fields: UploadFields, stored: StoredFile) -> Document:
    await billing.check_storage(session, actor.university_id, actor.plan, stored.size_bytes)
    if fields.program_id is not None and await session.get(Program, fields.program_id) is None:
        raise ApiError(404, "program_not_found")
    document = Document(
        id=uuid.uuid4(),
        university_id=actor.university_id,
        code=await _next_code(session, actor.university_id),
        title=fields.title.strip(),
        type=fields.type,
        program=fields.program.strip(),
        program_id=fields.program_id,
        owner_name=fields.owner.strip(),
        expires_on=fields.expires_on,
        created_by=actor.user_id,
    )
    session.add(document)
    await session.flush()
    version = _version(document.id, 1, actor, stored, fields.note or "Initial upload")
    session.add(version)
    await session.flush()
    _enqueue(session, actor.university_id, version.id)
    await _audit(session, actor, "evidenceUploaded", document.code, {"version": 1, "kind": stored.kind})
    return await get_document(session, document.code)


async def add_version(
    session: AsyncSession, actor: Principal, code: str, fields: VersionFields, stored: StoredFile
) -> Document:
    document = await get_document(session, code)
    await billing.check_storage(session, actor.university_id, actor.plan, stored.size_bytes)
    number = document.versions[-1].version + 1
    version = _version(document.id, number, actor, stored, fields.note or "Replaced file")
    session.add(version)
    document.owner_name = fields.owner.strip()
    document.expires_on = fields.expires_on
    document.updated_at = datetime.now(UTC)
    await session.flush()
    _enqueue(session, actor.university_id, version.id)
    await _audit(session, actor, "evidenceVersioned", code, {"version": number, "kind": stored.kind})
    session.expunge(document)
    return await get_document(session, code)


async def delete(session: AsyncSession, actor: Principal, code: str) -> list[str]:
    """Deletes the document, every version, its text and its links (cascade). Returns the file keys to remove
    once the transaction has committed (EVD-3)."""
    document = await get_document(session, code)
    keys = [version.storage_key for version in document.versions]
    # One statement; versions, chunks and links go with it through ON DELETE CASCADE.
    await session.execute(sql_delete(Document).where(Document.id == document.id))
    await _audit(session, actor, "evidenceDeleted", code, {"versions": len(keys)})
    return keys


async def decide_tag(session: AsyncSession, actor: Principal, code: str, tag_id: uuid.UUID, status: str) -> Document:
    document = await get_document(session, code)
    link = next((link for link in document.links if link.id == tag_id and link.criterion is not None), None)
    if link is None:
        raise ApiError(404, "tag_not_found")
    link.status, link.decided_by, link.decided_at = status, actor.user_id, datetime.now(UTC)
    await session.flush()
    action: audit.AuditAction = "tagAccepted" if status == "accepted" else "tagRejected"
    await _audit(session, actor, action, f"{code} → {link.criterion.code}", {"source": link.source})
    session.expunge(document)
    return await get_document(session, code)


async def link(session: AsyncSession, actor: Principal, code: str, criterion_id: uuid.UUID) -> Document:
    document = await get_document(session, code)
    criterion = await session.get(Criterion, criterion_id)
    if criterion is None:
        # Another university's criterion is invisible here, exactly like a missing one.
        raise ApiError(404, "criterion_not_found")
    existing = next((link for link in document.links if link.criterion_id == criterion_id), None)
    if existing is not None:
        existing.status, existing.decided_by, existing.decided_at = "accepted", actor.user_id, datetime.now(UTC)
    else:
        session.add(
            EvidenceLink(
                university_id=actor.university_id,
                document_id=document.id,
                criterion_id=criterion_id,
                status="accepted",
                source="manual",
                confidence=Decimal("1.00"),
                decided_by=actor.user_id,
                decided_at=datetime.now(UTC),
            )
        )
    await session.flush()
    await _audit(session, actor, "evidenceLinked", f"{code} → {criterion.code}", None)
    session.expunge(document)
    return await get_document(session, code)


async def extracted_text(session: AsyncSession, code: str) -> EvidenceText:
    document = await get_document(session, code)
    latest = document.versions[-1]
    rows = await session.execute(select(Chunk).where(Chunk.version_id == latest.id).order_by(Chunk.ordinal))
    pages: list[TextPage] = []
    for chunk in rows.scalars():
        if pages and pages[-1].page == chunk.page:
            pages[-1] = TextPage(page=chunk.page, text=f"{pages[-1].text}\n{chunk.text}")
        else:
            pages.append(TextPage(page=chunk.page, text=chunk.text))
    return EvidenceText(version=latest.version, processing=latest.status, pages=pages)


async def _audit(
    session: AsyncSession, actor: Principal, action: audit.AuditAction, target: str, details: dict[str, object] | None
) -> None:
    await audit.record(
        session,
        action,
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type="evidence",
        target_id=target,
        details=details,
    )
