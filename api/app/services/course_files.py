"""Course files (CRS-1): a completeness checklist per course offering, the course report, and approval.

The report draft is generated from the course's attainment figures, not by a language model: every number in
it comes from app/services/attainment.py, and nothing is saved until the editor saves it. Approval needs the
Approve right, every required item done and a saved report; it locks the checklist, the report and the marks.
"""

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import Course, CourseFile, Document, Program
from app.schemas.course_files import ChecklistItemOut, CourseFileDetail, CourseFileSummary, ReportDraft
from app.schemas.outcomes import CourseOut
from app.services import audit
from app.services.marks import lock_course

# (key, required). Keys are translated on screen (courseFiles.items.<key>); the order is the order shown.
CHECKLIST: tuple[tuple[str, bool], ...] = (
    ("courseOutline", True),
    ("weeklyPlan", True),
    ("attendanceRecord", True),
    ("assessmentInstruments", True),
    ("answerKeys", True),
    ("studentWorkSamples", True),
    ("resultSheet", True),
    ("cloAttainment", True),
    ("studentFeedback", False),
    ("improvementPlan", False),
)
Locale = Literal["en", "ar"]


async def _file(session: AsyncSession, course_id: uuid.UUID) -> tuple[Course, CourseFile]:
    course = await session.get(Course, course_id)
    course_file = (
        await session.execute(
            select(CourseFile).where(CourseFile.course_id == course_id).options(selectinload(CourseFile.items))
        )
    ).scalar_one_or_none()
    if course is None or course_file is None:
        raise ApiError(404, "course_file_not_found")
    return course, course_file


def _unlocked(course_file: CourseFile) -> None:
    if course_file.report_status == "approved":
        raise ApiError(409, "course_file_locked")


def _summary(course: Course, program: Program, course_file: CourseFile) -> CourseFileSummary:
    items = course_file.items
    return CourseFileSummary(
        id=str(course.id),
        code=course.code,
        title=course.title,
        term=course.term,
        program=program.code,
        instructor=course.instructor,
        items_done=sum(item.done for item in items),
        items_total=len(items),
        required_remaining=sum(item.required and not item.done for item in items),
        report_status=course_file.report_status,
    )


async def list_course_files(session: AsyncSession) -> list[CourseFileSummary]:
    rows = await session.execute(
        select(Course, Program, CourseFile)
        .join(Program, Program.id == Course.program_id)
        .join(CourseFile, CourseFile.course_id == Course.id)
        .options(selectinload(CourseFile.items))
        .order_by(Program.code, Course.position)
    )
    return [_summary(course, program, course_file) for course, program, course_file in rows.all()]


async def detail(session: AsyncSession, course_id: uuid.UUID, outcomes: CourseOut) -> CourseFileDetail:
    course, course_file = await _file(session, course_id)
    program = await session.get(Program, course.program_id)
    assert program is not None
    return CourseFileDetail(
        **_summary(course, program, course_file).model_dump(),
        items=[
            ChecklistItemOut(
                key=item.item_key,
                required=item.required,
                done=item.done,
                done_by=item.done_by_label,
                done_at=item.done_at,
                evidence_code=item.evidence_code,
            )
            for item in course_file.items
        ],
        outcomes=outcomes,
        narrative=course_file.narrative,
        sources=list(course_file.sources),
        approved_by=course_file.approved_by_label,
        approved_at=course_file.approved_at,
        reopened_by=course_file.reopened_by_label,
        reopened_at=course_file.reopened_at,
        reopen_note=course_file.reopen_note,
    )


async def set_item(
    session: AsyncSession,
    editor: Principal,
    course_id: uuid.UUID,
    key: str,
    done: bool | None,
    now: datetime,
    evidence_code: str | None = None,
) -> None:
    """Ticks or unticks a checklist item, and (phase 11) links the evidence that shows it ("" removes the link)."""
    course, course_file = await _file(session, course_id)
    _unlocked(course_file)
    item = next((item for item in course_file.items if item.item_key == key), None)
    if item is None:
        raise ApiError(404, "checklist_item_not_found")
    details: dict[str, object] = {"item": key}
    if evidence_code is not None and (evidence_code or None) != item.evidence_code:
        if (
            evidence_code
            and (await session.execute(select(Document.id).where(Document.code == evidence_code))).first() is None
        ):
            raise ApiError(404, "evidence_not_found")
        item.evidence_code = evidence_code or None
        details["evidence"] = item.evidence_code
    if done is not None and item.done != done:
        item.done = done
        item.done_by, item.done_by_label, item.done_at = (
            (editor.user_id, editor.name, now) if done else (None, None, None)
        )
        details["done"] = done
    if len(details) == 1:
        return
    course_file.updated_at = now
    await session.flush()
    await audit.record(
        session,
        "courseFileUpdated",
        university_id=editor.university_id,
        actor_id=editor.user_id,
        actor_label=editor.name,
        target_type="courseFile",
        target_id=f"{course.code} {course.term}",
        details=details,
    )


async def save_report(
    session: AsyncSession, editor: Principal, course_id: uuid.UUID, narrative: str, sources: list[str], now: datetime
) -> None:
    course, course_file = await _file(session, course_id)
    _unlocked(course_file)
    course_file.narrative = narrative.strip()
    course_file.sources = sources
    course_file.report_status = "drafted" if course_file.narrative else "empty"
    course_file.updated_at = now
    await session.flush()
    await audit.record(
        session,
        "courseReportSaved",
        university_id=editor.university_id,
        actor_id=editor.user_id,
        actor_label=editor.name,
        target_type="courseFile",
        target_id=f"{course.code} {course.term}",
        details={"characters": len(course_file.narrative), "sources": len(sources)},
    )


async def approve(session: AsyncSession, approver: Principal, course_id: uuid.UUID, now: datetime) -> None:
    # The same per-course lock as every marks change (marks.lock_course): a Moodle pull that fetched before this
    # approval either finishes first or sees the approval and leaves the marks alone.
    await lock_course(session, course_id, check=False)
    course, course_file = await _file(session, course_id)
    _unlocked(course_file)
    if any(item.required and not item.done for item in course_file.items):
        raise ApiError(409, "required_items_remaining")
    if course_file.report_status != "drafted" or not course_file.narrative:
        raise ApiError(409, "report_not_saved")
    course_file.report_status = "approved"
    course_file.approved_by, course_file.approved_by_label, course_file.approved_at = (
        approver.user_id,
        approver.name,
        now,
    )
    course_file.updated_at = now
    await session.flush()
    await audit.record(
        session,
        "courseReportApproved",
        university_id=approver.university_id,
        actor_id=approver.user_id,
        actor_label=approver.name,
        target_type="courseFile",
        target_id=f"{course.code} {course.term}",
    )


async def reopen(session: AsyncSession, approver: Principal, course_id: uuid.UUID, note: str, now: datetime) -> None:
    """Phase 11: an approver reopens an approved file, with a note. The checklist, the report and the marks can
    change again; the report goes back to drafted and needs a new approval. Audited as courseFileReopened."""
    course, course_file = await _file(session, course_id)
    if course_file.report_status != "approved":
        raise ApiError(409, "course_file_not_approved")
    course_file.report_status = "drafted" if course_file.narrative else "empty"
    course_file.approved_by = course_file.approved_by_label = course_file.approved_at = None
    course_file.reopened_by, course_file.reopened_by_label = approver.user_id, approver.name
    course_file.reopened_at, course_file.reopen_note = now, note.strip()
    course_file.updated_at = now
    await session.flush()
    await audit.record(
        session,
        "courseFileReopened",
        university_id=approver.university_id,
        actor_id=approver.user_id,
        actor_label=approver.name,
        target_type="courseFile",
        target_id=f"{course.code} {course.term}",
        details={"noteLength": len(course_file.reopen_note)},
    )


_COPY = {
    "en": {
        "intro": (
            "Course report for {code} {title} ({term}). "
            "Figures are from the marks imported on {date}; {students} students were assessed."
        ),
        "none": (
            "Course report for {code} {title} ({term}). "
            "No marks have been imported yet, so there are no attainment figures."
        ),
        "clo": "{clo}: {percent}% of {students} students achieved it (target {target}%): {verdict}.",
        "clo_empty": "{clo}: no marks yet.",
        "met": "attained",
        "unmet": "not attained",
        "plo": "Contribution to programme outcomes: {plos}.",
        "actions": "Actions for next term: [write what will change for each outcome that was not attained].",
    },
    "ar": {
        "intro": (
            "تقرير المقرر {code} {title} ({term}). "
            "الأرقام من الدرجات المستوردة بتاريخ {date}؛ تم تقييم {students} طالبًا."
        ),
        "none": "تقرير المقرر {code} {title} ({term}). لم تُستورد أي درجات بعد، لذا لا توجد أرقام للتحصيل.",
        "clo": "{clo}: حققه {percent}% من {students} طالبًا (المستهدف {target}%): {verdict}.",
        "clo_empty": "{clo}: لا توجد درجات بعد.",
        "met": "متحقق",
        "unmet": "غير متحقق",
        "plo": "الإسهام في مخرجات البرنامج: {plos}.",
        "actions": "إجراءات الفصل القادم: [اكتب ما سيتغير لكل مخرج لم يتحقق].",
    },
}


def draft(course: CourseOut, locale: Locale) -> ReportDraft:
    """A starting point built only from computed figures. The editor revises it; nothing is stored here."""
    copy = _COPY[locale]
    fields = {"code": course.code, "title": course.title, "term": course.term}
    if course.last_import is None:
        return ReportDraft(narrative=copy["none"].format(**fields), sources=[])
    lines = [copy["intro"].format(**fields, date=course.last_import.date().isoformat(), students=course.students), ""]
    for clo in course.clos:
        if clo.attainment is None:
            lines.append(copy["clo_empty"].format(clo=clo.code))
        else:
            verdict = copy["met"] if clo.attained else copy["unmet"]
            lines.append(
                copy["clo"].format(
                    clo=clo.code, percent=clo.attainment, students=clo.students, target=clo.target, verdict=verdict
                )
            )
    if course.plo_attainment:
        plos = ", ".join(f"{code} {value}%" for code, value in course.plo_attainment.items())
        lines += ["", copy["plo"].format(plos=plos)]
    lines += ["", copy["actions"]]
    sources = [f"marks:{course.last_import.date().isoformat()}"] + [
        clo.code for clo in course.clos if clo.attainment is not None
    ]
    return ReportDraft(narrative="\n".join(lines), sources=sources)
