""" "Delete my data" (EVD-3, rule 3.4 "deletion must cover files, text, embeddings and backups").

Carried out at once, in one transaction, by the erase_user() database function (migration 0005):
- documents the person created, with every version, extracted text chunk, vector, link and verdict quoting them
- their name wherever it was copied (audit log, reviews, version uploader, marks imports, course-file
  checklist and approval), replaced by "Deleted user"
- the account itself, with its sign-in links and sessions

The API removes the files after commit. Backups are kept BACKUP_RETENTION_DAYS (3), so the data has left every
backup by backups_clear_by, inside the 7-day promise.
"""

from datetime import datetime, timedelta

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import RIGHTS, Right
from app.core.principal import Principal
from app.models import DeletionRequest, Document, User
from app.schemas.privacy import DeletionOut
from app.services import audit

ADMIN_ROLES = sorted(role.value for role in RIGHTS[Right.ADMINISTER])

# Matches erase_user() in migration 0005.
DELETED_LABEL = "Deleted user"


async def _is_last_administrator(session: AsyncSession, actor: Principal) -> bool:
    if actor.role.value not in ADMIN_ROLES:
        return False
    others = await session.scalar(
        select(func.count())
        .select_from(User)
        .where(User.id != actor.user_id, User.role.in_(ADMIN_ROLES), User.status != "suspended")
    )
    return not others


async def erase_me(
    session: AsyncSession, actor: Principal, current: datetime, retention_days: int
) -> tuple[DeletionOut, list[str]]:
    """Returns the result and the file keys to remove once the transaction has committed."""
    if await _is_last_administrator(session, actor):
        # Someone must be able to manage the university; invite another administrator first.
        raise ApiError(409, "last_administrator")
    documents = await session.scalar(
        select(func.count()).select_from(Document).where(Document.created_by == actor.user_id)
    )
    # Names copied into outcome and course-file records (migration 0007); the records themselves stay.
    for statement in (
        "UPDATE mark_imports SET imported_by_label = :label WHERE imported_by = :id",
        "UPDATE course_file_items SET done_by_label = :label WHERE done_by = :id",
        "UPDATE course_files SET approved_by_label = :label WHERE approved_by = :id",
        # QA review (migration 0023): who reopened a file, and the instructor name copied onto their courses. Both
        # must run before erase_user(), whose ON DELETE SET NULL clears the account columns they match on.
        "UPDATE course_files SET reopened_by_label = :label WHERE reopened_by = :id",
        "UPDATE courses SET instructor = :label WHERE instructor_id = :id",
        # Phase 8 (migration 0008): self-study, KPI values, findings, actions and the closing-the-loop history.
        "UPDATE self_study_sections SET updated_by_label = :label WHERE updated_by = :id",
        "UPDATE self_study_sections SET approved_by_label = :label WHERE approved_by = :id",
        "UPDATE kpi_values SET recorded_by_label = :label WHERE recorded_by = :id",
        "UPDATE findings SET raised_by_label = :label WHERE raised_by = :id",
        "UPDATE findings SET closed_by_label = :label WHERE closed_by = :id",
        "UPDATE corrective_actions SET completed_by_label = :label WHERE completed_by = :id",
        # Phase 11: action owners and risk owners linked to the account, and who added a risk.
        "UPDATE corrective_actions SET owner_name = :label WHERE owner_id = :id",
        "UPDATE risks SET owner_name = :label WHERE owner_id = :id",
        "UPDATE risks SET created_by_label = :label WHERE created_by = :id",
        "UPDATE strategic_goals SET owner_name = :label WHERE owner_id = :id",
        "UPDATE strategic_goals SET created_by_label = :label WHERE created_by = :id",
        "UPDATE saved_reports SET created_by_label = :label WHERE created_by = :id",
        "UPDATE workflow_templates SET created_by_label = :label WHERE created_by = :id",
        "UPDATE workflow_runs SET started_by_label = :label WHERE started_by = :id",
        "UPDATE workflow_run_steps SET decided_by_label = :label WHERE decided_by = :id",
        "UPDATE moodle_connections SET updated_by_label = :label WHERE updated_by = :id",
        "UPDATE moodle_course_links SET linked_by_label = :label WHERE linked_by = :id",
        "UPDATE moodle_sync_runs SET requested_by_label = :label WHERE requested_by = :id",
        "UPDATE finding_events SET actor_label = :label WHERE actor_id = :id",
        # Phase 10 academics (migration 0012). The faculty profile goes with the account (ON DELETE CASCADE).
        "UPDATE curriculum_versions SET created_by_label = :label WHERE created_by = :id",
        "UPDATE curriculum_steps SET done_by_label = :label WHERE done_by = :id",
        "UPDATE bank_questions SET author_label = :label WHERE author_id = :id",
        "UPDATE bank_questions SET reviewed_by_label = :label WHERE reviewed_by = :id",
        "UPDATE bank_questions SET approved_by_label = :label WHERE approved_by = :id",
        "UPDATE rubrics SET updated_by_label = :label WHERE updated_by = :id",
        # Governance and vendors (migration 0013). The account links clear themselves (ON DELETE SET NULL). Names
        # typed into minutes text are not found here (docs/features/governance.md, Known limits).
        "UPDATE committees SET published_by_label = :label WHERE published_by = :id",
        "UPDATE committee_members SET name = :label WHERE user_id = :id",
        "UPDATE meetings SET created_by_label = :label WHERE created_by = :id",
        "UPDATE meetings SET approved_by_label = :label WHERE approved_by = :id",
        "UPDATE meeting_actions SET owner_name = :label WHERE owner_id = :id",
        "UPDATE meeting_actions SET done_by_label = :label WHERE done_by = :id",
        "UPDATE policies SET owner_name = :label WHERE owner_id = :id",
        "UPDATE policies SET published_by_label = :label WHERE published_by = :id",
        "UPDATE policies SET created_by_label = :label WHERE created_by = :id",
        "UPDATE policy_versions SET drafted_by_label = :label WHERE drafted_by = :id",
        "UPDATE policy_versions SET approved_by_label = :label WHERE approved_by = :id",
        "UPDATE decisions SET recorded_by_label = :label WHERE recorded_by = :id",
        "UPDATE vendors SET owner_name = :label WHERE owner_id = :id",
        "UPDATE transparency_settings SET updated_by_label = :label WHERE updated_by = :id",
    ):
        await session.execute(text(statement), {"label": DELETED_LABEL, "id": actor.user_id})
    rows = await session.execute(text("SELECT storage_key FROM erase_user(:id)"), {"id": actor.user_id})
    keys = [key for (key,) in rows]
    # Carried out within the request, so requested and completed share the request time.
    result = DeletionOut(
        requested_at=current,
        completed_at=current,
        backups_clear_by=current + timedelta(days=retention_days),
        documents_deleted=documents or 0,
        files_deleted=len(keys),
    )
    session.add(
        DeletionRequest(
            university_id=actor.university_id,
            user_id=actor.user_id,
            role=actor.role.value,
            documents_deleted=result.documents_deleted,
            files_deleted=result.files_deleted,
            requested_at=result.requested_at,
            completed_at=result.completed_at,
            backups_clear_by=result.backups_clear_by,
        )
    )
    # The actor is gone: the entry names no one, only the pseudonymous id and the counts.
    await audit.record(
        session,
        "deletionRequested",
        university_id=actor.university_id,
        actor_id=None,
        actor_label=DELETED_LABEL,
        target_type="user",
        target_id=str(actor.user_id),
        details={
            "documents": result.documents_deleted,
            "files": result.files_deleted,
            "backupsClearBy": result.backups_clear_by.date().isoformat(),
        },
    )
    return result, keys
