"""Academics (phase 10, ACD-1): curriculum versions, the question bank, rubrics, faculty profiles and early warnings.

Rules (docs/features/academics.md):
- Curriculum: the Edit right writes a draft and submits it; the Approve right completes the approval steps in
  order, or returns the version to draft with a note (which clears the steps). The last step approves it. An
  approved version is final: changes are a new version.
- Questions belong to one CLO of their course. The Edit right adds them; the author or the Review right edits
  them (back to draft); someone with the Review right other than the author marks them reviewed; the Approve
  right approves a reviewed question. External Reviewers do not see the bank (exam security).
- Rubric criteria add up to 100 and may each point at a CLO of the rubric's course.
- Faculty profiles: one per user account, written by its owner; administrators set the workload limit.
- Early warnings are computed from imported marks; students appear only by their pseudonymous reference.
"""

import uuid
from collections import defaultdict
from datetime import date, datetime
from fractions import Fraction

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import Right, Role, has_right
from app.core.principal import Principal
from app.models import (
    AcademicTerm,
    AttendanceRecord,
    BankQuestion,
    Clo,
    Course,
    CurriculumStep,
    CurriculumVersion,
    FacultyProfile,
    LmsActivity,
    Mark,
    Program,
    Rubric,
    User,
)
from app.schemas.academics import (
    CurriculumIn,
    CurriculumOut,
    CurriculumStepOut,
    EarlyWarningOut,
    EarlyWarningsOut,
    FacultyProfileIn,
    FacultyProfileOut,
    QuestionIn,
    QuestionOut,
    ResearchItem,
    RubricCriterionOut,
    RubricIn,
    RubricOut,
    TaughtCourse,
    TermAverage,
    WarningCourse,
    WarningFlag,
    WarningLevel,
)
from app.services import attainment, audit
from app.services.marks import student_ref

# A student's average in their latest term this many points below the term before raises "fallingMarks".
FALLING_POINTS = 10
# LMS signals (phase 11, slice 10): attendance below this percentage in any course raises "lowAttendance"; no access to
# a linked Moodle course, or none for more than INACTIVE_DAYS before the last read, raises "inactive".
LOW_ATTENDANCE_PERCENT = 75
INACTIVE_DAYS = 14


def _uuid(value: str, error: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError:
        raise ApiError(404, error) from None


async def _audit(
    session: AsyncSession,
    actor: Principal,
    action: audit.AuditAction,
    kind: str,
    target: uuid.UUID,
    details: dict[str, object] | None = None,
) -> None:
    await audit.record(
        session,
        action,
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type=kind,
        target_id=str(target),
        details=details,
    )


async def _program(session: AsyncSession, program_id: uuid.UUID) -> Program:
    program = await session.get(Program, program_id)
    if program is None:
        raise ApiError(404, "program_not_found")
    return program


async def _course(session: AsyncSession, course_id: uuid.UUID) -> Course:
    course = await session.get(Course, course_id)
    if course is None:
        raise ApiError(404, "course_not_found")
    return course


# Curriculum versions


async def _steps(session: AsyncSession, version_id: uuid.UUID) -> list[CurriculumStep]:
    rows = await session.scalars(
        select(CurriculumStep).where(CurriculumStep.version_id == version_id).order_by(CurriculumStep.position)
    )
    return list(rows)


def _curriculum_out(version: CurriculumVersion, steps: list[CurriculumStep], current: bool) -> CurriculumOut:
    return CurriculumOut(
        id=str(version.id),
        program_id=str(version.program_id),
        version=version.version,
        effective_from=version.effective_from,
        changes=version.changes,
        status=version.status,
        current=current,
        return_note=version.return_note,
        created_by=version.created_by_label,
        created_at=version.created_at,
        submitted_at=version.submitted_at,
        approved_at=version.approved_at,
        steps=[
            CurriculumStepOut(name=s.name, done=s.done_at is not None, done_by=s.done_by_label, done_at=s.done_at)
            for s in steps
        ],
    )


async def list_curriculum(session: AsyncSession, program_id: uuid.UUID, today: date) -> list[CurriculumOut]:
    await _program(session, program_id)
    versions = list(
        await session.scalars(
            select(CurriculumVersion)
            .where(CurriculumVersion.program_id == program_id)
            .order_by(CurriculumVersion.effective_from.desc(), CurriculumVersion.created_at.desc())
        )
    )
    in_force = [v for v in versions if v.status == "approved" and v.effective_from <= today]
    current_id = in_force[0].id if in_force else None
    steps: dict[uuid.UUID, list[CurriculumStep]] = defaultdict(list)
    if versions:
        rows = await session.scalars(
            select(CurriculumStep)
            .where(CurriculumStep.version_id.in_([v.id for v in versions]))
            .order_by(CurriculumStep.position)
        )
        for step in rows:
            steps[step.version_id].append(step)
    return [_curriculum_out(v, steps[v.id], v.id == current_id) for v in versions]


async def _version(session: AsyncSession, version_id: uuid.UUID, lock: bool = False) -> CurriculumVersion:
    """lock: every change holds the version's row (like workflows._get_run), so two people acting at once are
    taken one after the other and the second sees the first's result (for example 409 curriculum_not_submitted)."""
    version = await session.get(CurriculumVersion, version_id, with_for_update=lock)
    if version is None:
        raise ApiError(404, "curriculum_not_found")
    return version


async def _version_taken(session: AsyncSession, program_id: uuid.UUID, name: str, own: uuid.UUID | None) -> bool:
    query = (
        select(func.count())
        .select_from(CurriculumVersion)
        .where(CurriculumVersion.program_id == program_id, func.lower(CurriculumVersion.version) == name.lower())
    )
    if own is not None:
        query = query.where(CurriculumVersion.id != own)
    return bool(await session.scalar(query))


def _new_steps(actor: Principal, version_id: uuid.UUID, names: list[str]) -> list[CurriculumStep]:
    return [
        CurriculumStep(university_id=actor.university_id, version_id=version_id, position=i, name=name)
        for i, name in enumerate(names)
    ]


async def create_curriculum(
    session: AsyncSession, editor: Principal, program_id: uuid.UUID, body: CurriculumIn
) -> uuid.UUID:
    await _program(session, program_id)
    if await _version_taken(session, program_id, body.version, None):
        raise ApiError(409, "curriculum_version_exists")
    version = CurriculumVersion(
        university_id=editor.university_id,
        program_id=program_id,
        version=body.version,
        effective_from=body.effective_from,
        changes=body.changes,
        status="draft",
        created_by=editor.user_id,
        created_by_label=editor.name,
    )
    session.add(version)
    await session.flush()
    session.add_all(_new_steps(editor, version.id, body.steps))
    await _audit(session, editor, "curriculumCreated", "curriculum", version.id, {"version": body.version})
    return version.id


async def update_curriculum(
    session: AsyncSession, editor: Principal, version_id: uuid.UUID, body: CurriculumIn
) -> CurriculumVersion:
    version = await _version(session, version_id, lock=True)
    if version.status != "draft":
        raise ApiError(409, "curriculum_not_draft")
    if await _version_taken(session, version.program_id, body.version, version.id):
        raise ApiError(409, "curriculum_version_exists")
    version.version, version.effective_from, version.changes = body.version, body.effective_from, body.changes
    await session.execute(delete(CurriculumStep).where(CurriculumStep.version_id == version.id))
    session.add_all(_new_steps(editor, version.id, body.steps))
    await _audit(session, editor, "curriculumUpdated", "curriculum", version.id, {"version": body.version})
    return version


async def delete_curriculum(session: AsyncSession, editor: Principal, version_id: uuid.UUID) -> None:
    version = await _version(session, version_id, lock=True)
    if version.status != "draft":
        raise ApiError(409, "curriculum_not_draft")
    await _audit(session, editor, "curriculumDeleted", "curriculum", version.id, {"version": version.version})
    await session.delete(version)


async def submit_curriculum(
    session: AsyncSession, editor: Principal, version_id: uuid.UUID, now: datetime
) -> CurriculumVersion:
    version = await _version(session, version_id, lock=True)
    if version.status != "draft":
        raise ApiError(409, "curriculum_not_draft")
    version.status, version.submitted_at, version.return_note = "submitted", now, None
    await _audit(session, editor, "curriculumSubmitted", "curriculum", version.id, {"version": version.version})
    return version


async def approve_step(
    session: AsyncSession, approver: Principal, version_id: uuid.UUID, now: datetime
) -> CurriculumVersion:
    version = await _version(session, version_id, lock=True)
    if version.status != "submitted":
        raise ApiError(409, "curriculum_not_submitted")
    if version.created_by == approver.user_id:
        raise ApiError(409, "own_curriculum")  # separation of duties, as with workflows (own_workflow)
    steps = await _steps(session, version.id)
    if any(step.done_by == approver.user_id for step in steps):
        raise ApiError(409, "already_decided")  # one person decides one step of a version
    pending = [step for step in steps if step.done_at is None]
    step = pending[0]  # a submitted version always has a step left: the last one approves it
    step.done_by, step.done_by_label, step.done_at = approver.user_id, approver.name, now
    await _audit(
        session,
        approver,
        "curriculumStepApproved",
        "curriculum",
        version.id,
        {"version": version.version, "step": step.name},
    )
    if len(pending) == 1:
        version.status, version.approved_at = "approved", now
        await _audit(session, approver, "curriculumApproved", "curriculum", version.id, {"version": version.version})
    return version


async def return_curriculum(
    session: AsyncSession, approver: Principal, version_id: uuid.UUID, note: str
) -> CurriculumVersion:
    version = await _version(session, version_id, lock=True)
    if version.status != "submitted":
        raise ApiError(409, "curriculum_not_submitted")
    for step in await _steps(session, version.id):
        step.done_by, step.done_by_label, step.done_at = None, None, None
    version.status, version.submitted_at, version.return_note = "draft", None, note.strip()
    # The note may name a problem in the curriculum; it is kept on the version, not in the audit log.
    await _audit(session, approver, "curriculumReturned", "curriculum", version.id, {"version": version.version})
    return version


async def curriculum_out(session: AsyncSession, version_id: uuid.UUID, today: date) -> CurriculumOut:
    version = await _version(session, version_id)
    return next(v for v in await list_curriculum(session, version.program_id, today) if v.id == str(version_id))


# Question bank


def _no_external(principal: Principal) -> None:
    if principal.role == Role.EXTERNAL_REVIEWER:
        raise ApiError(403, "forbidden")


async def list_questions(session: AsyncSession, principal: Principal, program_id: uuid.UUID) -> list[QuestionOut]:
    _no_external(principal)
    await _program(session, program_id)
    rows = await session.execute(
        select(BankQuestion, Course.code, Clo.code)
        .join(Course, Course.id == BankQuestion.course_id)
        .join(Clo, Clo.id == BankQuestion.clo_id)
        .where(Course.program_id == program_id)
        .order_by(Course.position, Clo.position, BankQuestion.created_at)
    )
    return [_question_out(question, course, clo) for question, course, clo in rows]


def _question_out(question: BankQuestion, course_code: str, clo_code: str) -> QuestionOut:
    return QuestionOut(
        id=str(question.id),
        course_id=str(question.course_id),
        course_code=course_code,
        clo_id=str(question.clo_id),
        clo_code=clo_code,
        text=question.text,
        bloom=question.bloom,
        marks=question.marks,
        status=question.status,
        author_id=str(question.author_id) if question.author_id else None,
        author=question.author_label,
        reviewed_by=question.reviewed_by_label,
        approved_by=question.approved_by_label,
        updated_at=question.updated_at,
    )


async def question_out(session: AsyncSession, question_id: uuid.UUID) -> QuestionOut:
    row = (
        await session.execute(
            select(BankQuestion, Course.code, Clo.code)
            .join(Course, Course.id == BankQuestion.course_id)
            .join(Clo, Clo.id == BankQuestion.clo_id)
            .where(BankQuestion.id == question_id)
        )
    ).one()
    return _question_out(*row)


async def _clo_of(session: AsyncSession, course: Course, clo_id: str) -> Clo:
    clo = await session.get(Clo, _uuid(clo_id, "clo_not_found"))
    if clo is None or clo.course_id != course.id:
        raise ApiError(404, "clo_not_found")
    return clo


async def _question(session: AsyncSession, question_id: uuid.UUID) -> BankQuestion:
    question = await session.get(BankQuestion, question_id)
    if question is None:
        raise ApiError(404, "question_not_found")
    return question


async def add_question(
    session: AsyncSession, editor: Principal, course_id: uuid.UUID, body: QuestionIn, now: datetime
) -> uuid.UUID:
    course = await _course(session, course_id)
    clo = await _clo_of(session, course, body.clo_id)
    question = BankQuestion(
        university_id=editor.university_id,
        course_id=course.id,
        clo_id=clo.id,
        text=body.text,
        bloom=body.bloom,
        marks=body.marks,
        status="draft",
        author_id=editor.user_id,
        author_label=editor.name,
        updated_at=now,
    )
    session.add(question)
    await session.flush()
    # Question text is exam content: the audit entry carries the course and CLO only.
    await _audit(session, editor, "questionAdded", "question", question.id, {"course": course.code, "clo": clo.code})
    return question.id


async def update_question(
    session: AsyncSession, editor: Principal, question_id: uuid.UUID, body: QuestionIn, now: datetime
) -> None:
    question = await _question(session, question_id)
    if question.author_id != editor.user_id and not has_right(editor.role, Right.REVIEW):
        raise ApiError(403, "forbidden")
    course = await _course(session, question.course_id)
    clo = await _clo_of(session, course, body.clo_id)
    question.clo_id, question.text, question.bloom, question.marks = clo.id, body.text, body.bloom, body.marks
    question.status, question.updated_at = "draft", now
    question.reviewed_by = question.approved_by = None
    question.reviewed_by_label = question.approved_by_label = None
    await _audit(session, editor, "questionUpdated", "question", question.id, {"course": course.code})


async def review_question(session: AsyncSession, reviewer: Principal, question_id: uuid.UUID, now: datetime) -> None:
    question = await _question(session, question_id)
    if question.status != "draft":
        raise ApiError(409, "question_not_draft")
    if question.author_id == reviewer.user_id:
        raise ApiError(409, "own_question")
    question.status, question.reviewed_by, question.reviewed_by_label = "reviewed", reviewer.user_id, reviewer.name
    question.updated_at = now
    await _audit(session, reviewer, "questionReviewed", "question", question.id)


async def approve_question(session: AsyncSession, approver: Principal, question_id: uuid.UUID, now: datetime) -> None:
    question = await _question(session, question_id)
    if question.status != "reviewed":
        raise ApiError(409, "question_not_reviewed")
    question.status, question.approved_by, question.approved_by_label = "approved", approver.user_id, approver.name
    question.updated_at = now
    await _audit(session, approver, "questionApproved", "question", question.id)


async def delete_question(session: AsyncSession, editor: Principal, question_id: uuid.UUID) -> None:
    question = await _question(session, question_id)
    own_draft = question.author_id == editor.user_id and question.status == "draft"
    if not own_draft and not has_right(editor.role, Right.APPROVE):
        raise ApiError(403, "forbidden")
    await _audit(session, editor, "questionDeleted", "question", question.id)
    await session.delete(question)


# Rubrics


async def list_rubrics(session: AsyncSession, program_id: uuid.UUID) -> list[RubricOut]:
    await _program(session, program_id)
    rows = await session.execute(
        select(Rubric, Course.code)
        .join(Course, Course.id == Rubric.course_id)
        .where(Course.program_id == program_id)
        .order_by(Course.position, Rubric.title)
    )
    rubrics = list(rows)
    clo_codes = await _clo_codes(session, [rubric.course_id for rubric, _ in rubrics])
    return [_rubric_out(rubric, course_code, clo_codes) for rubric, course_code in rubrics]


async def _clo_codes(session: AsyncSession, course_ids: list[uuid.UUID]) -> dict[str, str]:
    if not course_ids:
        return {}
    rows = await session.execute(select(Clo.id, Clo.code).where(Clo.course_id.in_(course_ids)))
    return {str(clo_id): code for clo_id, code in rows}


def _rubric_out(rubric: Rubric, course_code: str, clo_codes: dict[str, str]) -> RubricOut:
    return RubricOut(
        id=str(rubric.id),
        course_id=str(rubric.course_id),
        course_code=course_code,
        title=rubric.title,
        criteria=[
            RubricCriterionOut(
                name=c["name"],
                weight=c["weight"],
                clo_id=c.get("cloId"),
                clo_code=clo_codes.get(c["cloId"]) if c.get("cloId") else None,
                description=c.get("description", ""),
            )
            for c in rubric.criteria
        ],
        updated_by=rubric.updated_by_label,
        updated_at=rubric.updated_at,
    )


async def rubric_out(session: AsyncSession, rubric_id: uuid.UUID) -> RubricOut:
    rubric = await _rubric(session, rubric_id)
    course = await _course(session, rubric.course_id)
    return _rubric_out(rubric, course.code, await _clo_codes(session, [course.id]))


async def _criteria(session: AsyncSession, course: Course, body: RubricIn) -> list[dict[str, object]]:
    own = await _clo_codes(session, [course.id])
    criteria: list[dict[str, object]] = []
    for criterion in body.criteria:
        if criterion.clo_id is not None and criterion.clo_id not in own:
            raise ApiError(422, "clo_not_in_course")
        criteria.append(
            {
                "name": criterion.name,
                "weight": criterion.weight,
                "cloId": criterion.clo_id,
                "description": criterion.description,
            }
        )
    return criteria


async def _rubric(session: AsyncSession, rubric_id: uuid.UUID) -> Rubric:
    rubric = await session.get(Rubric, rubric_id)
    if rubric is None:
        raise ApiError(404, "rubric_not_found")
    return rubric


async def create_rubric(
    session: AsyncSession, editor: Principal, course_id: uuid.UUID, body: RubricIn, now: datetime
) -> uuid.UUID:
    course = await _course(session, course_id)
    rubric = Rubric(
        university_id=editor.university_id,
        course_id=course.id,
        title=body.title,
        criteria=await _criteria(session, course, body),
        updated_by=editor.user_id,
        updated_by_label=editor.name,
        updated_at=now,
    )
    session.add(rubric)
    await session.flush()
    await _audit(session, editor, "rubricSaved", "rubric", rubric.id, {"course": course.code})
    return rubric.id


async def update_rubric(
    session: AsyncSession, editor: Principal, rubric_id: uuid.UUID, body: RubricIn, now: datetime
) -> None:
    rubric = await _rubric(session, rubric_id)
    course = await _course(session, rubric.course_id)
    rubric.title, rubric.criteria = body.title, await _criteria(session, course, body)
    rubric.updated_by, rubric.updated_by_label, rubric.updated_at = editor.user_id, editor.name, now
    await _audit(session, editor, "rubricSaved", "rubric", rubric.id, {"course": course.code})


async def delete_rubric(session: AsyncSession, editor: Principal, rubric_id: uuid.UUID) -> None:
    rubric = await _rubric(session, rubric_id)
    await _audit(session, editor, "rubricDeleted", "rubric", rubric.id)
    await session.delete(rubric)


# Faculty profiles


async def _taught(session: AsyncSession) -> dict[uuid.UUID, list[TaughtCourse]]:
    """Offerings by their instructor's account (phase 11; courses.instructor_id), not by a typed name."""
    rows = await session.execute(
        select(Course.code, Course.title, Course.term, Course.instructor_id, Program.code)
        .join(Program, Program.id == Course.program_id)
        .where(Course.instructor_id.is_not(None))
        .order_by(Program.code, Course.position)
    )
    taught: dict[uuid.UUID, list[TaughtCourse]] = defaultdict(list)
    for code, title, term, instructor_id, program_code in rows:
        if instructor_id is None:
            continue
        taught[instructor_id].append(TaughtCourse(code=code, title=title, term=term, program_code=program_code))
    return taught


def _profile_out(
    user: User, profile: FacultyProfile | None, taught: dict[uuid.UUID, list[TaughtCourse]]
) -> FacultyProfileOut:
    return FacultyProfileOut(
        user_id=str(user.id),
        name=user.name,
        role=user.role,
        exists=profile is not None,
        rank=profile.rank if profile else "",
        qualification=profile.qualification if profile else "",
        specialisation=profile.specialisation if profile else "",
        teaching_hours=float(profile.teaching_hours) if profile else 0.0,
        workload_limit=float(profile.workload_limit) if profile else 12.0,
        advisees=profile.advisees if profile else 0,
        research=[ResearchItem.model_validate(item) for item in profile.research] if profile else [],
        courses=taught.get(user.id, []),
        updated_at=profile.updated_at if profile else None,
    )


async def list_faculty(session: AsyncSession) -> list[FacultyProfileOut]:
    rows = await session.execute(
        select(User, FacultyProfile)
        .join(FacultyProfile, FacultyProfile.user_id == User.id)
        .where(User.status != "suspended")
        .order_by(User.name)
    )
    taught = await _taught(session)
    return [_profile_out(user, profile, taught) for user, profile in rows]


async def my_profile(session: AsyncSession, principal: Principal) -> FacultyProfileOut:
    user = await session.get(User, principal.user_id)
    if user is None:
        raise ApiError(404, "user_not_found")
    profile = await session.scalar(select(FacultyProfile).where(FacultyProfile.user_id == user.id))
    return _profile_out(user, profile, await _taught(session))


async def save_my_profile(session: AsyncSession, principal: Principal, body: FacultyProfileIn, now: datetime) -> None:
    _no_external(principal)
    profile = await session.scalar(select(FacultyProfile).where(FacultyProfile.user_id == principal.user_id))
    if profile is None:
        profile = FacultyProfile(university_id=principal.university_id, user_id=principal.user_id, workload_limit=12)
        session.add(profile)
    profile.rank, profile.qualification, profile.specialisation = body.rank, body.qualification, body.specialisation
    profile.teaching_hours, profile.advisees = body.teaching_hours, body.advisees
    profile.research = [item.model_dump() for item in body.research]
    profile.updated_at = now
    await _audit(session, principal, "facultyProfileUpdated", "user", principal.user_id)


async def set_workload_limit(
    session: AsyncSession, admin: Principal, user_id: uuid.UUID, limit: object, now: datetime
) -> FacultyProfileOut:
    profile = await session.scalar(select(FacultyProfile).where(FacultyProfile.user_id == user_id))
    user = await session.get(User, user_id)
    if profile is None or user is None:
        raise ApiError(404, "profile_not_found")
    profile.workload_limit = limit  # type: ignore[assignment]
    profile.updated_at = now
    await _audit(session, admin, "workloadLimitChanged", "user", user_id, {"limit": str(limit)})
    return _profile_out(user, profile, await _taught(session))


# Early warnings


def _code(ref: str) -> str:
    return f"S-{ref[:8].upper()}"


def _level(flags: list[WarningFlag]) -> WarningLevel | None:
    if not flags:
        return None
    return "high" if len(flags) >= 3 else "medium" if len(flags) == 2 else "low"


async def _warnings(session: AsyncSession, program: Program) -> tuple[int, dict[str, EarlyWarningOut]]:
    courses = list(
        await session.scalars(select(Course).where(Course.program_id == program.id).order_by(Course.position))
    )
    by_id = {course.id: course for course in courses}
    # An empty IN list matches nothing, so a programme without courses needs no special case.
    rows = await session.execute(
        select(Mark.course_id, Mark.student_ref, Mark.assessment, Mark.mark_percent).where(
            Mark.course_id.in_(list(by_id))
        )
    )
    assessments: dict[uuid.UUID, set[str]] = defaultdict(set)
    marks: dict[str, dict[uuid.UUID, list[Fraction]]] = defaultdict(lambda: defaultdict(list))
    done: dict[str, dict[uuid.UUID, set[str]]] = defaultdict(lambda: defaultdict(set))
    for course_id, ref, assessment, percent in rows:
        assessments[course_id].add(assessment)
        marks[ref][course_id].append(Fraction(percent))
        done[ref][course_id].add(assessment)
    attendance: dict[str, dict[uuid.UUID, Fraction]] = defaultdict(dict)
    for record in await session.scalars(select(AttendanceRecord).where(AttendanceRecord.course_id.in_(list(by_id)))):
        attendance[record.student_ref][record.course_id] = Fraction(record.attended * 100, record.sessions)
    activity: dict[str, dict[uuid.UUID, LmsActivity]] = defaultdict(dict)
    for access in await session.scalars(select(LmsActivity).where(LmsActivity.course_id.in_(list(by_id)))):
        activity[access.student_ref][access.course_id] = access

    # As the outcomes trend (QA bug #5): dated terms by start date, then undated ones in import order, so "the term
    # before" is the one that ran before.
    dates = {name: starts for name, starts in await session.execute(select(AcademicTerm.name, AcademicTerm.starts_on))}
    imported = list(dict.fromkeys(course.term for course in courses))
    terms = sorted(imported, key=lambda name: (name not in dates, dates.get(name, date.min)))
    threshold = program.pass_threshold
    result: dict[str, EarlyWarningOut] = {}
    # A student is known from marks, attendance or Moodle activity: low attendance can show before any mark.
    refs = list(dict.fromkeys([*marks, *attendance, *activity]))
    for ref in refs:
        by_course = marks.get(ref, {})
        course_rows: list[WarningCourse] = []
        term_values: dict[str, list[Fraction]] = defaultdict(list)
        for course in courses:
            present = attendance.get(ref, {}).get(course.id)
            seen = activity.get(ref, {}).get(course.id)
            if course.id not in by_course and present is None and seen is None:
                continue
            average: Fraction | None = None
            missing = 0
            if course.id in by_course:
                average = sum(by_course[course.id], Fraction(0)) / len(by_course[course.id])
                missing = len(assessments[course.id] - done[ref][course.id])
                term_values[course.term].append(average)
            inactive = seen is not None and (
                seen.last_access_on is None or (seen.read_on - seen.last_access_on).days > INACTIVE_DAYS
            )
            course_rows.append(
                WarningCourse(
                    code=course.code,
                    term=course.term,
                    average=attainment.rounded(average) if average is not None else None,
                    failed=average is not None and average < threshold,
                    missing=missing,
                    attendance=attainment.rounded(present) if present is not None else None,
                    last_active=seen.last_access_on.isoformat() if seen and seen.last_access_on else None,
                    inactive=inactive,
                )
            )
        term_averages = [
            (term, sum(term_values[term], Fraction(0)) / len(term_values[term]))
            for term in terms
            if term in term_values
        ]
        flags: list[WarningFlag] = []
        if any(row.failed for row in course_rows):
            flags.append("failedCourse")
        if any(row.missing for row in course_rows):
            flags.append("missedAssessment")
        if len(term_averages) >= 2 and term_averages[-2][1] - term_averages[-1][1] >= FALLING_POINTS:
            flags.append("fallingMarks")
        # The exact share, not the one-decimal figure shown (QA bug #11): 500 of 667 is 74.96%, shown as 75.0.
        if any(share < LOW_ATTENDANCE_PERCENT for share in attendance.get(ref, {}).values()):
            flags.append("lowAttendance")
        if any(row.inactive for row in course_rows):
            flags.append("inactive")
        result[ref] = EarlyWarningOut(
            code=_code(ref),
            flags=flags,
            level=_level(flags),
            courses=course_rows,
            terms=[TermAverage(term=term, average=attainment.rounded(value) or 0.0) for term, value in term_averages],
        )
    return len(refs), result


LEVEL_ORDER = {"high": 0, "medium": 1, "low": 2}


async def early_warnings(session: AsyncSession, program_id: uuid.UUID) -> EarlyWarningsOut:
    program = await _program(session, program_id)
    students, by_ref = await _warnings(session, program)
    flagged = sorted(
        (w for w in by_ref.values() if w.level is not None),
        key=lambda w: (LEVEL_ORDER[w.level or "low"], -len(w.flags), w.code),
    )
    return EarlyWarningsOut(
        program_id=str(program.id), pass_threshold=program.pass_threshold, students=students, warnings=flagged
    )


async def lookup_student(
    session: AsyncSession, principal: Principal, program_id: uuid.UUID, student_id: str
) -> EarlyWarningOut:
    """An adviser types a student id; it is turned into the same reference as at import and never stored."""
    program = await _program(session, program_id)
    _, by_ref = await _warnings(session, program)
    found = by_ref.get(student_ref(principal.university_id, student_id))
    if found is None:
        raise ApiError(404, "student_not_found")
    return found
