"""Programmes, outcomes and the CLO-to-PLO mapping (OBE-1), with attainment from stored marks (OBE-2).

Every attainment number comes from app/services/attainment.py. Step 1 (each student's CLO score) is computed
here in SQL as an exact sum and count per student and CLO, so no repeating decimal is ever rounded early.
"""

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from fractions import Fraction

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import Clo, CloPloLink, Course, CourseFile, CourseFileItem, Mark, MarkImport, Peo, Plo, Program
from app.schemas.outcomes import (
    CloOut,
    CourseOut,
    PeoOut,
    PloOut,
    ProgramDetail,
    ProgramImport,
    ProgramSummary,
    TrendPoint,
)
from app.services import attainment, audit
from app.services.course_files import CHECKLIST


@dataclass
class _Loaded:
    """Everything one programme's attainment needs, read once."""

    program: Program
    links: list[CloPloLink]
    results: dict[str, attainment.CloResult]  # clo id -> result
    rows: dict[uuid.UUID, int] = field(default_factory=dict)  # course id -> mark rows
    students: dict[uuid.UUID, int] = field(default_factory=dict)  # course id -> distinct students
    imports: dict[uuid.UUID, datetime] = field(default_factory=dict)  # course id -> last import


async def list_programs(session: AsyncSession) -> list[ProgramSummary]:
    rows = await session.execute(
        select(Program, func.count(Course.id))
        .outerjoin(Course, Course.program_id == Program.id)
        .group_by(Program.id)
        .order_by(Program.name)
    )
    return [ProgramSummary(id=str(p.id), code=p.code, name=p.name, course_count=count) for p, count in rows.all()]


async def get_program(session: AsyncSession, program_id: uuid.UUID) -> Program:
    # populate_existing: right after an import the Program is already in the session, without its children.
    program = (
        await session.execute(
            select(Program)
            .where(Program.id == program_id)
            .options(
                selectinload(Program.peos),
                selectinload(Program.plos),
                selectinload(Program.courses).selectinload(Course.clos),
            )
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if program is None:
        raise ApiError(404, "program_not_found")
    return program


async def _load(session: AsyncSession, program: Program) -> _Loaded:
    course_ids = [course.id for course in program.courses]
    clo_ids = [clo.id for course in program.courses for clo in course.clos]
    links = list((await session.execute(select(CloPloLink).where(CloPloLink.clo_id.in_(clo_ids)))).scalars())
    sums = await session.execute(
        select(Mark.clo_id, Mark.student_ref, func.sum(Mark.mark_percent), func.count())
        .where(Mark.course_id.in_(course_ids))
        .group_by(Mark.clo_id, Mark.student_ref)
    )
    scores: dict[str, dict[str, Fraction]] = defaultdict(dict)
    for clo_id, student, total, count in sums.all():
        scores[str(clo_id)][student] = Fraction(total) / count  # Fraction(Decimal) is exact
    loaded = _Loaded(program, links, attainment.clo_attainment_from_scores(scores, program.pass_threshold))
    counts = await session.execute(
        select(Mark.course_id, func.count(), func.count(func.distinct(Mark.student_ref)))
        .where(Mark.course_id.in_(course_ids))
        .group_by(Mark.course_id)
    )
    for course_id, count, students in counts.all():
        loaded.rows[course_id] = count
        loaded.students[course_id] = students
    latest = await session.execute(
        select(MarkImport.course_id, func.max(MarkImport.created_at))
        .where(MarkImport.course_id.in_(course_ids))
        .group_by(MarkImport.course_id)
    )
    loaded.imports = {course_id: at for course_id, at in latest.all()}
    return loaded


def _weighted(loaded: _Loaded, plo_id: uuid.UUID, clo_ids: set[uuid.UUID]) -> Fraction | None:
    links = [
        attainment.WeightedClo(str(link.clo_id), link.level)
        for link in loaded.links
        if link.plo_id == plo_id and link.clo_id in clo_ids
    ]
    return attainment.weighted_plo(loaded.results, links)


def _course_out(loaded: _Loaded, course: Course) -> CourseOut:
    plo_codes = {plo.id: plo.code for plo in loaded.program.plos}
    clos: list[CloOut] = []
    for clo in course.clos:
        result = loaded.results.get(str(clo.id))
        clos.append(
            CloOut(
                id=str(clo.id),
                code=clo.code,
                statement=clo.statement,
                target=clo.target,
                contributions={plo_codes[link.plo_id]: link.level for link in loaded.links if link.clo_id == clo.id},
                students=result.students if result else 0,
                attainment=attainment.rounded(result.percent) if result else None,
                attained=result.percent >= clo.target if result else None,
            )
        )
    clo_ids = {clo.id for clo in course.clos}
    plo_attainment: dict[str, float] = {}
    for plo in loaded.program.plos:
        value = attainment.rounded(_weighted(loaded, plo.id, clo_ids))
        if value is not None:
            plo_attainment[plo.code] = value
    return CourseOut(
        id=str(course.id),
        code=course.code,
        title=course.title,
        term=course.term,
        instructor=course.instructor,
        instructor_id=str(course.instructor_id) if course.instructor_id else None,
        clos=clos,
        plo_attainment=plo_attainment,
        last_import=loaded.imports.get(course.id),
        marks_rows=loaded.rows.get(course.id, 0),
        students=loaded.students.get(course.id, 0),
    )


def _trend(loaded: _Loaded) -> list[TrendPoint]:
    terms: dict[str, set[uuid.UUID]] = {}  # in import order
    for course in loaded.program.courses:
        terms.setdefault(course.term, set()).update(clo.id for clo in course.clos)
    points: list[TrendPoint] = []
    for term, clo_ids in terms.items():
        values = {plo.code: _weighted(loaded, plo.id, clo_ids) for plo in loaded.program.plos}
        present = {code: value for code, value in values.items() if value is not None}
        overall = attainment.rounded(attainment.mean(present.values()))
        if overall is not None:
            points.append(
                TrendPoint(
                    term=term,
                    attainment=overall,
                    plos={code: attainment.rounded(value) or 0.0 for code, value in present.items()},
                )
            )
    return points


async def course_out(session: AsyncSession, course_id: uuid.UUID) -> CourseOut:
    course = await session.get(Course, course_id)
    if course is None:
        raise ApiError(404, "course_not_found")
    loaded = await _load(session, await get_program(session, course.program_id))
    return _course_out(loaded, next(c for c in loaded.program.courses if c.id == course_id))


async def program_detail(session: AsyncSession, program_id: uuid.UUID) -> ProgramDetail:
    program = await get_program(session, program_id)
    loaded = await _load(session, program)
    all_clos = {clo.id for course in program.courses for clo in course.clos}
    plos: list[PloOut] = []
    for plo in program.plos:
        value = _weighted(loaded, plo.id, all_clos)
        plos.append(
            PloOut(
                id=str(plo.id),
                code=plo.code,
                statement=plo.statement,
                bloom=plo.bloom,
                target=plo.target,
                peos=list(plo.peo_codes),
                attainment=attainment.rounded(value),
                attained=value >= plo.target if value is not None else None,
            )
        )
    return ProgramDetail(
        id=str(program.id),
        code=program.code,
        name=program.name,
        pass_threshold=program.pass_threshold,
        peos=[PeoOut(code=peo.code, statement=peo.statement) for peo in program.peos],
        plos=plos,
        courses=[_course_out(loaded, course) for course in program.courses],
        trend=_trend(loaded),
    )


async def import_program(
    session: AsyncSession, university_id: uuid.UUID, actor: Principal | None, body: ProgramImport
) -> Program:
    """actor is None for operator imports (python -m app.cli import-program). Each course gets its course file."""
    program = Program(
        university_id=university_id, code=body.code, name=body.name.strip(), pass_threshold=body.pass_threshold
    )
    session.add(program)
    try:
        async with session.begin_nested():
            await session.flush()
    except IntegrityError:
        raise ApiError(409, "program_exists") from None
    for index, peo in enumerate(body.peos):
        session.add(
            Peo(
                university_id=university_id,
                program_id=program.id,
                code=peo.code,
                statement=peo.statement.strip(),
                position=index,
            )
        )
    plo_ids: dict[str, uuid.UUID] = {}
    for index, plo_in in enumerate(body.plos):
        plo = Plo(
            university_id=university_id,
            program_id=program.id,
            code=plo_in.code,
            statement=plo_in.statement.strip(),
            bloom=plo_in.bloom,
            target=plo_in.target,
            peo_codes=plo_in.peos,
            position=index,
        )
        session.add(plo)
        await session.flush()
        plo_ids[plo_in.code] = plo.id
    for index, course_in in enumerate(body.courses):
        course = Course(
            university_id=university_id,
            program_id=program.id,
            code=course_in.code.strip(),
            title=course_in.title.strip(),
            term=course_in.term.strip(),
            instructor=course_in.instructor.strip(),
            position=index,
        )
        session.add(course)
        await session.flush()
        for position, clo_in in enumerate(course_in.clos):
            clo = Clo(
                university_id=university_id,
                course_id=course.id,
                code=clo_in.code,
                statement=clo_in.statement.strip(),
                target=clo_in.target,
                position=position,
            )
            session.add(clo)
            await session.flush()
            for plo_code, level in clo_in.plos.items():
                if level > 0:
                    session.add(
                        CloPloLink(university_id=university_id, clo_id=clo.id, plo_id=plo_ids[plo_code], level=level)
                    )
        course_file = CourseFile(
            university_id=university_id, course_id=course.id, report_status="empty", narrative="", sources=[]
        )
        session.add(course_file)
        await session.flush()
        for position, (key, required) in enumerate(CHECKLIST):
            session.add(
                CourseFileItem(
                    university_id=university_id,
                    course_file_id=course_file.id,
                    item_key=key,
                    required=required,
                    done=False,
                    position=position,
                )
            )
    await session.flush()
    await audit.record(
        session,
        "programImported",
        university_id=university_id,
        actor_id=actor.user_id if actor else None,
        actor_label=actor.name if actor else "operator",
        target_type="program",
        target_id=program.code,
        details={"plos": len(body.plos), "courses": len(body.courses)},
    )
    return program


async def set_mapping(
    session: AsyncSession, editor: Principal, clo_id: uuid.UUID, plo_id: uuid.UUID, level: int
) -> None:
    """OBE-1: level 0 removes the link. The CLO and PLO must belong to the same programme."""
    clo = await session.get(Clo, clo_id)
    plo = await session.get(Plo, plo_id)
    course = await session.get(Course, clo.course_id) if clo else None
    if clo is None or plo is None or course is None or course.program_id != plo.program_id:
        raise ApiError(404, "outcome_not_found")
    link = (
        await session.execute(select(CloPloLink).where(CloPloLink.clo_id == clo_id, CloPloLink.plo_id == plo_id))
    ).scalar_one_or_none()
    previous = link.level if link else 0
    if previous == level:
        return
    if level == 0:
        await session.execute(delete(CloPloLink).where(CloPloLink.clo_id == clo_id, CloPloLink.plo_id == plo_id))
    elif link is None:
        session.add(CloPloLink(university_id=editor.university_id, clo_id=clo_id, plo_id=plo_id, level=level))
    else:
        link.level = level
    await session.flush()
    await audit.record(
        session,
        "mappingChanged",
        university_id=editor.university_id,
        actor_id=editor.user_id,
        actor_label=editor.name,
        target_type="mapping",
        target_id=f"{course.code} {clo.code} → {plo.code}",
        details={"from": previous, "to": level, "term": course.term},
    )
