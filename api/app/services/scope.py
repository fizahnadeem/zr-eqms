"""Role scoping (phase 11, AUTH-2, requirement 1.3): which programmes and courses a person may see and change.

| Role | Sees (programme-level data) | Changes |
|---|---|---|
| QA Director, University Admin | the whole university | the whole university (within their rights) |
| External Reviewer | the whole university | nothing (no Edit right) |
| Dean | the programmes of their college | those programmes and their courses |
| Programme Coordinator | the programmes assigned to them | those programmes and their courses |
| Faculty | the programmes they teach in | the courses they teach |

One rule for refusals: something outside a person's scope is answered ``404 not_found``, as if it did not exist,
for reads of a single item and for every change. Lists leave it out. A missing right is still ``403 forbidden``.
University-wide records (evidence or audits without a programme, findings from KPIs and surveys) are changed only by
whole-university roles, except that people always keep their own evidence uploads. Anyone with the Edit right may
upload evidence (university-wide, or under a programme they see), because evidence is on every plan.
"""

import uuid
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.principal import Principal
from app.models import (
    BankQuestion,
    Clo,
    CorrectiveAction,
    Course,
    CurriculumVersion,
    Document,
    Finding,
    Plo,
    Program,
    QualityAudit,
    Rubric,
    User,
    UserProgram,
)

WHOLE_UNIVERSITY = frozenset({Role.QA_DIRECTOR, Role.UNIVERSITY_ADMIN, Role.EXTERNAL_REVIEWER})
EMPTY: frozenset[uuid.UUID] = frozenset()


def out_of_scope() -> ApiError:
    return ApiError(404, "not_found")


@dataclass(frozen=True)
class Scope:
    user_id: uuid.UUID
    whole: bool
    programs: frozenset[uuid.UUID] = field(default=EMPTY)  # programmes they change (Dean, Coordinator)
    courses: frozenset[uuid.UUID] = field(default=EMPTY)  # courses they change
    seen_programs: frozenset[uuid.UUID] = field(default=EMPTY)  # programmes they see

    # --- Reads ---
    def sees_program(self, program_id: uuid.UUID) -> bool:
        return self.whole or program_id in self.seen_programs

    def sees_course(self, course_id: uuid.UUID) -> bool:
        return self.whole or course_id in self.courses

    def check_sees_program(self, program_id: uuid.UUID) -> None:
        if not self.sees_program(program_id):
            raise out_of_scope()

    def check_sees_course(self, course_id: uuid.UUID) -> None:
        if not self.sees_course(course_id):
            raise out_of_scope()

    # --- Changes ---
    def changes_program(self, program_id: uuid.UUID | None) -> bool:
        return self.whole or (program_id is not None and program_id in self.programs)

    def changes_course(self, course_id: uuid.UUID) -> bool:
        return self.whole or course_id in self.courses

    def check_program(self, program_id: uuid.UUID | None) -> None:
        if not self.changes_program(program_id):
            raise out_of_scope()

    def check_course(self, course_id: uuid.UUID) -> None:
        if not self.changes_course(course_id):
            raise out_of_scope()

    def check_record(self, program_id: uuid.UUID | None) -> None:
        """A record filed under a programme needs that programme; a university-wide record (no programme: an audit
        without one, a KPI or survey finding) stays open to everyone with the right, as before scoping."""
        if program_id is not None and not self.changes_program(program_id):
            raise out_of_scope()

    def check_evidence(self, document: Document) -> None:
        """University-wide records (no programme) are open to everyone with the right; a programme's record to
        whole-university roles, the uploader, and anyone whose programmes include it."""
        if self.whole or document.program_id is None or document.created_by == self.user_id:
            return
        if document.program_id not in self.seen_programs:
            raise out_of_scope()

    def check_evidence_program(self, program_id: uuid.UUID | None) -> None:
        """A new record may be university-wide or filed under a programme the person sees. Evidence is on every
        plan, including Basic, which has no programmes, so uploading itself is not scoped; changing is."""
        if program_id is not None and not self.sees_program(program_id):
            raise out_of_scope()


async def load(session: AsyncSession, principal: Principal) -> Scope:
    if principal.role in WHOLE_UNIVERSITY:
        return Scope(user_id=principal.user_id, whole=True)
    programs: set[uuid.UUID] = set()
    if principal.role == Role.DEAN:
        college_id = await session.scalar(select(User.college_id).where(User.id == principal.user_id))
        if college_id is not None:
            programs = set(await session.scalars(select(Program.id).where(Program.college_id == college_id)))
    elif principal.role == Role.PROGRAM_COORDINATOR:
        programs = set(
            await session.scalars(select(UserProgram.program_id).where(UserProgram.user_id == principal.user_id))
        )
    if principal.role == Role.FACULTY:
        rows = (
            await session.execute(select(Course.id, Course.program_id).where(Course.instructor_id == principal.user_id))
        ).all()
        return Scope(
            user_id=principal.user_id,
            whole=False,
            courses=frozenset(row[0] for row in rows),
            seen_programs=frozenset(row[1] for row in rows),
        )
    courses = (
        set(await session.scalars(select(Course.id).where(Course.program_id.in_(programs)))) if programs else set()
    )
    return Scope(
        user_id=principal.user_id,
        whole=False,
        programs=frozenset(programs),
        courses=frozenset(courses),
        seen_programs=frozenset(programs),
    )


# --- The programme or course an item belongs to (None when it does not exist in this university) ---


async def program_of_course(session: AsyncSession, course_id: uuid.UUID) -> uuid.UUID | None:
    return await session.scalar(select(Course.program_id).where(Course.id == course_id))


async def program_of_plo(session: AsyncSession, plo_id: uuid.UUID) -> uuid.UUID | None:
    return await session.scalar(select(Plo.program_id).where(Plo.id == plo_id))


async def course_of_clo(session: AsyncSession, clo_id: uuid.UUID) -> uuid.UUID | None:
    return await session.scalar(select(Clo.course_id).where(Clo.id == clo_id))


async def program_of_curriculum(session: AsyncSession, version_id: uuid.UUID) -> uuid.UUID | None:
    return await session.scalar(select(CurriculumVersion.program_id).where(CurriculumVersion.id == version_id))


async def course_of_question(session: AsyncSession, question_id: uuid.UUID) -> uuid.UUID | None:
    return await session.scalar(select(BankQuestion.course_id).where(BankQuestion.id == question_id))


async def course_of_rubric(session: AsyncSession, rubric_id: uuid.UUID) -> uuid.UUID | None:
    return await session.scalar(select(Rubric.course_id).where(Rubric.id == rubric_id))


async def program_of_audit(session: AsyncSession, audit_id: uuid.UUID) -> uuid.UUID | None:
    return await session.scalar(select(QualityAudit.program_id).where(QualityAudit.id == audit_id))


async def program_of_finding(session: AsyncSession, finding_id: uuid.UUID) -> uuid.UUID | None:
    """Findings from an audit follow its programme; findings from KPIs and surveys are university-wide."""
    return await session.scalar(
        select(QualityAudit.program_id)
        .join(Finding, Finding.audit_id == QualityAudit.id)
        .where(Finding.id == finding_id)
    )


async def program_of_action(session: AsyncSession, action_id: uuid.UUID) -> uuid.UUID | None:
    return await session.scalar(
        select(QualityAudit.program_id)
        .join(Finding, Finding.audit_id == QualityAudit.id)
        .join(CorrectiveAction, CorrectiveAction.finding_id == Finding.id)
        .where(CorrectiveAction.id == action_id)
    )


async def check_course_change(session: AsyncSession, scope: Scope, course_id: uuid.UUID | None) -> None:
    """Changes to a course's items (marks, course file, questions, rubrics). Unknown items stay the service's 404."""
    if course_id is not None and not scope.whole:
        scope.check_course(course_id)
