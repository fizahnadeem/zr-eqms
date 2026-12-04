"""Self-study sections (ACC-3): the university's narrative per criterion, citing evidence by code (EV-001).

Anyone with the Edit right saves a draft; the Approve right approves. Saving changed text after approval returns
the section to draft, so an approved section is always the text that was approved. Both are audited.
"""

import re
import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import Criterion, Document, Framework, SelfStudySection
from app.schemas.quality import SectionOut, SectionSummary
from app.services import audit

CITATION = re.compile(r"\bEV-\d{3,6}\b")


def citations(content: str) -> list[str]:
    """Evidence codes in order of first mention, each once."""
    return list(dict.fromkeys(CITATION.findall(content)))


async def _criterion(session: AsyncSession, criterion_id: uuid.UUID) -> Criterion:
    criterion = await session.get(Criterion, criterion_id)
    if criterion is None:
        raise ApiError(404, "criterion_not_found")
    return criterion


async def _section(session: AsyncSession, criterion_id: uuid.UUID) -> SelfStudySection | None:
    return (
        await session.execute(select(SelfStudySection).where(SelfStudySection.criterion_id == criterion_id))
    ).scalar_one_or_none()


async def _missing(session: AsyncSession, codes: list[str]) -> list[str]:
    if not codes:
        return []
    found = set((await session.execute(select(Document.code).where(Document.code.in_(codes)))).scalars())
    return [code for code in codes if code not in found]


async def section_out(session: AsyncSession, criterion_id: uuid.UUID) -> SectionOut:
    await _criterion(session, criterion_id)
    section = await _section(session, criterion_id)
    if section is None:
        return SectionOut(
            criterion_id=str(criterion_id),
            content="",
            citations=[],
            missing_citations=[],
            status="empty",
            updated_by=None,
            updated_at=None,
            approved_by=None,
            approved_at=None,
        )
    cited = list(section.citations)
    return SectionOut(
        criterion_id=str(criterion_id),
        content=section.content,
        citations=cited,
        missing_citations=await _missing(session, cited),
        status="approved" if section.status == "approved" else "draft",
        updated_by=section.updated_by_label,
        updated_at=section.updated_at,
        approved_by=section.approved_by_label,
        approved_at=section.approved_at,
    )


async def framework_sections(session: AsyncSession, framework_id: uuid.UUID) -> list[SectionSummary]:
    if await session.get(Framework, framework_id) is None:
        raise ApiError(404, "framework_not_found")
    rows = (
        await session.execute(
            select(SelfStudySection)
            .join(Criterion, Criterion.id == SelfStudySection.criterion_id)
            .where(Criterion.framework_id == framework_id)
        )
    ).scalars()
    return [
        SectionSummary(
            criterion_id=str(row.criterion_id),
            status="approved" if row.status == "approved" else "draft",
            citations=len(row.citations),
            updated_at=row.updated_at,
        )
        for row in rows
    ]


async def save(session: AsyncSession, editor: Principal, criterion_id: uuid.UUID, content: str, now: datetime) -> None:
    criterion = await _criterion(session, criterion_id)
    text = content.strip()
    section = await _section(session, criterion_id)
    if section is not None and section.content == text:
        return
    if section is None:
        section = SelfStudySection(
            university_id=editor.university_id, criterion_id=criterion_id, content="", citations=[], status="draft"
        )
        session.add(section)
    reopened = section.status == "approved"
    section.content, section.citations, section.status = text, citations(text), "draft"
    section.updated_by, section.updated_by_label, section.updated_at = editor.user_id, editor.name, now
    section.approved_by, section.approved_by_label, section.approved_at = None, None, None
    await session.flush()
    await audit.record(
        session,
        "sectionSaved",
        university_id=editor.university_id,
        actor_id=editor.user_id,
        actor_label=editor.name,
        target_type="criterion",
        target_id=criterion.code,
        details={"characters": len(text), "citations": len(section.citations), "reopened": reopened},
    )


async def approve(session: AsyncSession, approver: Principal, criterion_id: uuid.UUID, now: datetime) -> None:
    criterion = await _criterion(session, criterion_id)
    section = await _section(session, criterion_id)
    if section is None or not section.content:
        raise ApiError(409, "section_empty")
    if section.status == "approved":
        return
    missing = await _missing(session, list(section.citations))
    if missing:
        raise ApiError(409, "citation_missing", [f"citation:{code}" for code in missing])
    section.status = "approved"
    section.approved_by, section.approved_by_label, section.approved_at = approver.user_id, approver.name, now
    await session.flush()
    await audit.record(
        session,
        "sectionApproved",
        university_id=approver.university_id,
        actor_id=approver.user_id,
        actor_label=approver.name,
        target_type="criterion",
        target_id=criterion.code,
        details={"citations": len(section.citations)},
    )
