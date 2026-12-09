""" "Download my data" (phase 11, slice 2): a person's own data, as JSON, generated on request and never stored.

Included: the profile and email choices; metadata of the evidence records they created (no files, no extracted
text: those are the university's record, and deleting the account erases them); their decisions on AI verdicts;
the audit entries of their own actions (action, target and time; details are left out because they can name
other people). The export itself is audited as ``personalDataExported``.
"""

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import AuditLog, Criterion, CriterionReview, Document, DocumentVersion, University, User
from app.schemas.privacy import ExportAuditEntry, ExportDocument, ExportProfile, ExportReview, PersonalExport
from app.services import audit, preferences

AUDIT_LIMIT = 5000


async def export_me(session: AsyncSession, principal: Principal, now: datetime) -> PersonalExport:
    user = await session.get(User, principal.user_id)
    if user is None:
        raise ApiError(404, "not_found")
    university = await session.scalar(select(University.name).where(University.id == principal.university_id))
    versions = (
        select(DocumentVersion.document_id, func.count().label("n")).group_by(DocumentVersion.document_id).subquery()
    )
    documents = await session.execute(
        select(Document, func.coalesce(versions.c.n, 0))
        .outerjoin(versions, versions.c.document_id == Document.id)
        .where(Document.created_by == user.id)
        .order_by(Document.code)
    )
    reviews = await session.execute(
        select(CriterionReview, Criterion.code)
        .join(Criterion, Criterion.id == CriterionReview.criterion_id)
        .where(CriterionReview.reviewer_id == user.id)
        .order_by(CriterionReview.created_at)
    )
    entries = await session.scalars(
        select(AuditLog).where(AuditLog.actor_id == user.id).order_by(AuditLog.created_at).limit(AUDIT_LIMIT)
    )
    result = PersonalExport(
        exported_at=now,
        university=university or "",
        profile=ExportProfile(
            name=user.name,
            email=user.email,
            role=user.role,
            status=user.status,
            program=user.program,
            created_at=user.created_at,
            last_login_at=user.last_login_at,
            access_expires_at=user.access_expires_at,
            notification_prefs=preferences.of(user),
        ),
        documents=[
            ExportDocument(
                code=d.code, title=d.title, type=d.type, program=d.program, created_at=d.created_at, versions=n
            )
            for d, n in documents
        ],
        reviews=[
            ExportReview(
                criterion=code,
                decision=r.decision,
                final_status=r.final_status,
                ai_status=r.ai_status,
                note=r.note,
                created_at=r.created_at,
            )
            for r, code in reviews
        ],
        audit_entries=[
            ExportAuditEntry(at=e.created_at, action=e.action, target_type=e.target_type, target_id=e.target_id)
            for e in entries
        ],
        notes=[
            "Evidence files and their extracted text are not included: they are the university's record. "
            "Ask your QA office for a copy, or use Delete my data to erase them with your account.",
            f"Audit entries: your own actions, at most {AUDIT_LIMIT}, without details that can name other people.",
        ],
    )
    await audit.record(
        session,
        "personalDataExported",
        university_id=principal.university_id,
        actor_id=user.id,
        actor_label=user.name,
        target_type="user",
        target_id=str(user.id),
        details={"documents": len(result.documents), "reviews": len(result.reviews)},
    )
    return result
