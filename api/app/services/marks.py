"""Marks import (OBE-2). One CSV per course offering, all or nothing: a file with any bad row is refused with the
line numbers and reasons, so a mistyped CLO code can never quietly change attainment.

Columns: student_id, course_code, assessment, clo_code, mark_percent (a header row is optional).
Student ids never reach the database or the logs: each becomes a keyed HMAC (`student_ref`), stable within the
university, so the same student is recognised across a course's assessments.
"""

import csv
import hashlib
import hmac
import io
import uuid
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import Clo, Course, CourseFile, Mark, MarkImport
from app.schemas.outcomes import MAX_MARK_ROWS
from app.services import audit

HEADER = ("student_id", "course_code", "assessment", "clo_code", "mark_percent")
MAX_ERRORS = 50


@dataclass(frozen=True)
class ParsedMark:
    student_ref: str
    assessment: str
    clo_id: uuid.UUID
    percent: Decimal


def student_ref(university_id: uuid.UUID, student_id: str) -> str:
    """Keyed so that a database copy alone cannot be matched back to student ids by guessing them."""
    key = hashlib.sha256(b"eqms-student-ref:" + get_settings().proxy_secret.get_secret_value().encode()).digest()
    message = f"{university_id}:{student_id.strip().upper()}".encode()
    return hmac.new(key, message, hashlib.sha256).hexdigest()[:32]


def _percent(text: str) -> Decimal | None:
    try:
        value = Decimal(text)
    except InvalidOperation:
        return None
    if not value.is_finite() or value < 0 or value > 100 or value != value.quantize(Decimal("0.01")):
        return None
    return value


def parse(text: str, university_id: uuid.UUID, course: Course, clos: list[Clo]) -> list[ParsedMark]:
    """Raises 422 invalid_marks with fields like "row:4:clo_unknown" (line numbers as in the file)."""
    clo_ids = {clo.code.upper(): clo.id for clo in clos}
    errors: list[str] = []
    marks: list[ParsedMark] = []
    seen: set[tuple[str, str, uuid.UUID]] = set()
    reader = csv.reader(io.StringIO(text.lstrip("﻿")))
    for line, cells in enumerate(reader, start=1):
        cells = [cell.strip() for cell in cells]
        if not any(cells):
            continue
        if line == 1 and cells and cells[0].lower() == HEADER[0]:
            continue
        problem = None
        if len(cells) != len(HEADER):
            problem = "columns"
        else:
            student, course_code, assessment, clo_code, mark_text = cells
            clo_id = clo_ids.get(clo_code.upper())
            percent = _percent(mark_text)
            if not student or len(student) > 64:
                problem = "student_id"
            elif course_code.upper() != course.code.upper():
                problem = "course_mismatch"
            elif not assessment or len(assessment) > 100:
                problem = "assessment"
            elif clo_id is None:
                problem = "clo_unknown"
            elif percent is None:
                problem = "mark_invalid"
            else:
                ref = student_ref(university_id, student)
                key = (ref, assessment.casefold(), clo_id)
                if key in seen:
                    problem = "duplicate"
                else:
                    seen.add(key)
                    marks.append(ParsedMark(ref, assessment, clo_id, percent))
        if problem:
            errors.append(f"row:{line}:{problem}")
            if len(errors) >= MAX_ERRORS:
                break
        if len(marks) > MAX_MARK_ROWS:
            raise ApiError(422, "too_many_rows")
    if errors:
        raise ApiError(422, "invalid_marks", errors)
    if not marks:
        raise ApiError(422, "no_rows")
    return marks


async def editable_course(session: AsyncSession, course_id: uuid.UUID) -> tuple[Course, list[Clo]]:
    """The course and its CLOs; refused once the course file is approved (approval locks the figures)."""
    course = await session.get(Course, course_id)
    if course is None:
        raise ApiError(404, "course_not_found")
    status = (
        await session.execute(select(CourseFile.report_status).where(CourseFile.course_id == course_id))
    ).scalar_one_or_none()
    if status == "approved":
        raise ApiError(409, "course_file_locked")
    clos = list((await session.execute(select(Clo).where(Clo.course_id == course_id))).scalars())
    return course, clos


async def course_file_approved(session: AsyncSession, course_id: uuid.UUID) -> bool:
    status = (
        await session.execute(select(CourseFile.report_status).where(CourseFile.course_id == course_id))
    ).scalar_one_or_none()
    return status == "approved"


async def lock_course(session: AsyncSession, course_id: uuid.UUID, check: bool = True) -> None:
    """Holds the course's marks until the transaction ends (a transaction-level advisory lock per course), then
    (check) makes sure again that the course file is not approved. Every change to marks and every approval takes
    it, so an approval and a Moodle pull that fetched before it, or two pulls at once, go one after the other.
    Taking it twice in one transaction is harmless."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended('eqms-course-marks:' || :course, 0))"),
        {"course": str(course_id)},
    )
    if check and await course_file_approved(session, course_id):
        raise ApiError(409, "course_file_locked")


def _key(ref: str, assessment: str, clo_id: uuid.UUID) -> tuple[str, str, uuid.UUID]:
    return ref, assessment.casefold(), clo_id


async def replace_marks(
    session: AsyncSession,
    course: Course,
    parsed: list[ParsedMark],
    actor_id: uuid.UUID | None,
    actor_label: str,
    source: str = "csv",
) -> tuple[int, int]:
    """Replaces the course's marks and returns what was stored (rows, students). Shared by the CSV import and
    Moodle (slice 10), which may run without a person (the nightly sync: actor_id None).

    A CSV import replaces every mark of the course. A Moodle source (moodle-api, moodle-nightly, moodle-xml) replaces
    only marks that came from Moodle: marks imported from a CSV are never removed by it, and a Moodle mark for the
    same student, assessment and CLO as a CSV mark is left out (the person's file wins)."""
    await lock_course(session, course.id)
    query = delete(Mark).where(Mark.course_id == course.id)
    if source != "csv":
        moodle_imports = select(MarkImport.id).where(
            MarkImport.course_id == course.id, MarkImport.source.like("moodle-%")
        )
        query = query.where(Mark.import_id.in_(moodle_imports))
    removed = int(getattr(await session.execute(query), "rowcount", 0) or 0)
    if source != "csv":
        kept = {
            _key(ref, assessment, clo_id)
            for ref, assessment, clo_id in await session.execute(
                select(Mark.student_ref, Mark.assessment, Mark.clo_id).where(Mark.course_id == course.id)
            )
        }
        parsed = [m for m in parsed if _key(m.student_ref, m.assessment, m.clo_id) not in kept]
    students = len({mark.student_ref for mark in parsed})
    if parsed:  # a Moodle pull whose every mark a CSV mark overrides stores nothing: no empty import record
        await _store(session, course, parsed, students, actor_id, actor_label, source)
    elif source != "csv" and not removed:
        return 0, 0  # nor an audit entry: nothing changed (Emma, round 4)
    details: dict[str, object] = {"rows": len(parsed), "students": students}
    if source != "csv":
        details["source"] = source
    await audit.record(
        session,
        "marksImported",
        university_id=course.university_id,
        actor_id=actor_id,
        actor_label=actor_label,
        target_type="course",
        target_id=f"{course.code} {course.term}",
        details=details,
    )
    return len(parsed), students


async def _store(
    session: AsyncSession,
    course: Course,
    parsed: list[ParsedMark],
    students: int,
    actor_id: uuid.UUID | None,
    actor_label: str,
    source: str,
) -> None:
    record = MarkImport(
        university_id=course.university_id,
        course_id=course.id,
        row_count=len(parsed),
        student_count=students,
        imported_by=actor_id,
        imported_by_label=actor_label,
        source=source,
    )
    session.add(record)
    await session.flush()
    session.add_all(
        Mark(
            university_id=course.university_id,
            course_id=course.id,
            import_id=record.id,
            clo_id=mark.clo_id,
            student_ref=mark.student_ref,
            assessment=mark.assessment,
            mark_percent=mark.percent,
        )
        for mark in parsed
    )
    await session.flush()


async def import_marks(session: AsyncSession, editor: Principal, course_id: uuid.UUID, text: str) -> tuple[int, int]:
    """Replaces the course's marks with the file's and returns (rows, students)."""
    course, clos = await editable_course(session, course_id)
    parsed = parse(text, editor.university_id, course, clos)
    return await replace_marks(session, course, parsed, editor.user_id, editor.name)
