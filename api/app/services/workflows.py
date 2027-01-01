"""Configurable workflows (GOV-1, phase 11, slice 9).

A University Admin or QA Director (Administer right) defines templates: a record type and one to six steps, each
decided by one role. Anyone with the Edit right starts a template on a record of that type (its code must exist,
except for "other"); the steps are copied, so a later template edit does not change a running chain. The current
step is decided by a person holding its role, never by the person who started the run (separation of duties):
approving moves to the next step or approves the run; returning ends it, and a new run is started after changes.
The starter or the Administer right cancels a running chain. Templates are deactivated, never deleted; decided
steps are kept. Audited with codes, roles, positions and decisions, never notes or titles.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import Right, Role, has_right
from app.core.principal import Principal
from app.models import Course, Document, Finding, Policy, Risk, WorkflowRun, WorkflowRunStep, WorkflowTemplate
from app.schemas.workflows import DecisionIn, RunIn, RunOut, RunStepOut, StepIn, TemplateIn, TemplateOut
from app.services import audit
from app.services import scope as scope_service
from app.services.scope import Scope
from app.services.sequence import lock_sequence

CODE_COLUMNS: dict[str, Any] = {
    "evidence": Document.code,
    "policy": Policy.code,
    "risk": Risk.code,
    "finding": Finding.code,
    "course": Course.code,
}


async def _record(
    session: AsyncSession, actor: Principal, action: Any, target_type: str, target_id: str, details: dict[str, Any]
) -> None:
    await audit.record(
        session,
        action,
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type=target_type,
        target_id=target_id,
        details=details,
    )


# Templates


async def list_templates(session: AsyncSession) -> list[TemplateOut]:
    counts = dict(
        (await session.execute(select(WorkflowRun.template_id, func.count()).group_by(WorkflowRun.template_id))).all()
    )
    templates = (
        await session.execute(select(WorkflowTemplate).order_by(WorkflowTemplate.active.desc(), WorkflowTemplate.name))
    ).scalars()
    return [
        TemplateOut(
            id=str(t.id),
            name=t.name,
            target_type=t.target_type,
            steps=[StepIn.model_validate(step) for step in t.steps],
            active=t.active,
            runs=counts.get(t.id, 0),
            created_by=t.created_by_label,
            updated_at=t.updated_at,
        )
        for t in templates
    ]


async def save_template(
    session: AsyncSession, admin: Principal, body: TemplateIn, now: datetime, template_id: uuid.UUID | None = None
) -> uuid.UUID:
    steps = [{"name": s.name.strip(), "role": s.role} for s in body.steps]
    if template_id is None:
        template = WorkflowTemplate(
            university_id=admin.university_id,
            name=body.name.strip(),
            target_type=body.target_type,
            steps=steps,
            active=body.active,
            created_by=admin.user_id,
            created_by_label=admin.name,
            updated_at=now,
        )
        session.add(template)
    else:
        found = await session.get(WorkflowTemplate, template_id)
        if found is None:
            raise ApiError(404, "template_not_found")
        template = found
        template.name, template.target_type, template.steps, template.active, template.updated_at = (
            body.name.strip(),
            body.target_type,
            steps,
            body.active,
            now,
        )
    try:
        await session.flush()
    except IntegrityError:
        raise ApiError(409, "template_name_taken") from None
    await _record(
        session,
        admin,
        "workflowTemplateSaved",
        "workflowTemplate",
        str(template.id),
        {"targetType": body.target_type, "steps": len(steps), "active": body.active, "new": template_id is None},
    )
    return template.id


# Runs


def in_scope(scope: Scope, target_type: str, program_id: uuid.UUID | None, course_id: uuid.UUID | None) -> bool:
    """AUTH-2 for chains: whether the record a chain is about is in the person's scope. A course chain needs the
    course (or, when the code names several offerings of one programme, the programme); a course chain whose code
    spans programmes is for whole-university roles only. Evidence follows check_evidence: a programme's evidence
    needs that programme among those the person sees. A finding from a programme's audit
    needs that programme, as for changing the finding. Records without a programme are university-wide."""
    if scope.whole:
        return True
    if target_type == "course":
        if course_id is not None:
            return scope.changes_course(course_id)
        return program_id is not None and scope.changes_program(program_id)
    if target_type == "evidence" and program_id is not None:
        return scope.sees_program(program_id)
    if target_type == "finding" and program_id is not None:
        return scope.changes_program(program_id)  # as check_record for the finding itself
    return True


def takes_step(run: WorkflowRun, step_role: str, principal: Principal) -> bool:
    """The step's role decides it. A course chain migration 0023 could not pin to a course (legacy_unfixed,
    migration 0025) is in no scoped person's scope, so a QA Director (whole university) decides it on the step's
    behalf (Emma, re-review); the decision is audited with onBehalfOf. A chain whose course was deleted later was
    pinned once: it keeps its step roles (Oscar L-2), and an administrator cancels it if nobody can decide it."""
    if step_role == principal.role:
        return True
    return run.target_type == "course" and run.legacy_unfixed and principal.role == Role.QA_DIRECTOR


def _run_out(run: WorkflowRun, steps: list[WorkflowRunStep], principal: Principal, scope: Scope) -> RunOut:
    current = next((s for s in steps if s.position == run.current_step), None)
    can_decide = (
        run.status == "running"
        and current is not None
        and takes_step(run, current.role, principal)
        and run.started_by != principal.user_id
        and all(step.decided_by != principal.user_id for step in steps)
        and in_scope(scope, run.target_type, run.program_id, run.course_id)
    )
    return RunOut(
        id=str(run.id),
        code=run.code,
        template_id=str(run.template_id),
        template_name=run.template_name,
        target_type=run.target_type,
        target_code=run.target_code,
        title=run.title,
        status=run.status,
        current_step=run.current_step,
        steps=[
            RunStepOut(
                position=s.position,
                name=s.name,
                role=s.role,
                decision=s.decision,
                decided_by=s.decided_by_label,
                note=s.note,
                decided_at=s.decided_at,
            )
            for s in sorted(steps, key=lambda s: s.position)
        ],
        started_by=run.started_by_label,
        started_by_id=str(run.started_by) if run.started_by else None,
        started_at=run.started_at,
        finished_at=run.finished_at,
        can_decide=can_decide,
        can_cancel=run.status == "running"
        and (run.started_by == principal.user_id or has_right(principal.role, Right.ADMINISTER)),
    )


async def _steps(session: AsyncSession, run_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[WorkflowRunStep]]:
    found: dict[uuid.UUID, list[WorkflowRunStep]] = {run_id: [] for run_id in run_ids}
    if run_ids:
        for step in (
            await session.execute(select(WorkflowRunStep).where(WorkflowRunStep.run_id.in_(run_ids)))
        ).scalars():
            found[step.run_id].append(step)
    return found


async def list_runs(
    session: AsyncSession, principal: Principal, *, waiting: bool = False, status: str | None = None
) -> list[RunOut]:
    query = select(WorkflowRun).order_by(WorkflowRun.status != "running", WorkflowRun.started_at.desc())
    if status:
        query = query.where(WorkflowRun.status == status)
    runs = list((await session.execute(query)).scalars())
    steps = await _steps(session, [r.id for r in runs])
    scope = await scope_service.load(session, principal)
    result = [_run_out(r, steps[r.id], principal, scope) for r in runs]
    return [r for r in result if r.can_decide] if waiting else result


async def one(session: AsyncSession, principal: Principal, run_id: uuid.UUID) -> RunOut:
    run = await _get_run(session, run_id)
    scope = await scope_service.load(session, principal)
    return _run_out(run, (await _steps(session, [run.id]))[run.id], principal, scope)


async def _get_run(session: AsyncSession, run_id: uuid.UUID, lock: bool = False) -> WorkflowRun:
    """lock: decisions and cancelling hold the run's row, so two people acting at once cannot both pass."""
    run = await session.get(WorkflowRun, run_id, with_for_update=lock)
    if run is None:
        raise ApiError(404, "workflow_not_found")
    return run


async def _next_code(session: AsyncSession) -> str:
    await lock_sequence(session, "workflow_runs")
    codes = (await session.execute(select(WorkflowRun.code))).scalars()
    highest = max((int(code[3:]) for code in codes if code[3:].isdigit()), default=0)
    return f"WF-{highest + 1:03d}"


async def _course_target(
    session: AsyncSession, scope: Scope, code: str, course_id: uuid.UUID | None
) -> tuple[uuid.UUID | None, uuid.UUID | None]:
    """A course code names one course per term, so a chain is pinned to one offering (Emma, re-review: a chain
    with no course could never be decided by a faculty step). courseId picks it; without one, the code must name
    exactly one offering the starter changes (422 course_offering_required otherwise)."""
    found = await session.execute(select(Course.id, Course.program_id).where(func.upper(Course.code) == code))
    rows: list[tuple[uuid.UUID, uuid.UUID]] = [(cid, pid) for cid, pid in found]
    if course_id is not None:
        rows = [(cid, pid) for cid, pid in rows if cid == course_id]
        if not rows:
            raise ApiError(404, "target_not_found")
    mine = [(cid, pid) for cid, pid in rows if scope.changes_course(cid)]
    if not mine:
        raise scope_service.out_of_scope()
    if len(mine) > 1:
        raise ApiError(422, "course_offering_required", fields=["courseId"])
    return mine[0][1], mine[0][0]


async def _target_scope(
    session: AsyncSession, editor: Principal, target_type: str, code: str, course_id: uuid.UUID | None
) -> tuple[uuid.UUID | None, uuid.UUID | None]:
    """The programme and course of the record, fixed on the run (AUTH-2). The starter needs the record in their
    change scope (404, which start() answers as target_not_found): evidence by the evidence rule, a finding by its
    audit's programme (as for changing the finding), a course by its one offering (_course_target). Policies,
    risks and "other" are university-wide."""
    scope = await scope_service.load(session, editor)
    if target_type == "evidence":
        document = (await session.execute(select(Document).where(func.upper(Document.code) == code))).scalars().first()
        if document is None:
            raise ApiError(404, "target_not_found")
        scope.check_evidence(document)
        return document.program_id, None
    if target_type == "finding":
        finding = (await session.execute(select(Finding).where(func.upper(Finding.code) == code))).scalars().first()
        if finding is None:
            raise ApiError(404, "target_not_found")
        program_id = await scope_service.program_of_finding(session, finding.id)
        scope.check_record(program_id)
        return program_id, None
    if target_type == "course":
        return await _course_target(session, scope, code, course_id)
    return None, None


async def start(session: AsyncSession, editor: Principal, body: RunIn, now: datetime) -> uuid.UUID:
    template = await session.get(WorkflowTemplate, body.template_id)
    if template is None:
        raise ApiError(404, "template_not_found")
    if not template.active:
        raise ApiError(409, "template_inactive")
    code = body.target_code.strip().upper()
    program_id: uuid.UUID | None = None
    course_id: uuid.UUID | None = None
    if template.target_type != "other":
        column = CODE_COLUMNS[template.target_type]
        if not code or await session.scalar(select(func.count()).where(func.upper(column) == code)) == 0:
            raise ApiError(404, "target_not_found")
        try:
            program_id, course_id = await _target_scope(session, editor, template.target_type, code, body.course_id)
        except ApiError as refused:
            if refused.status_code != 404:
                raise
            # One 404 (services/scope.py): a record outside the starter's scope answers exactly as a code that
            # does not exist, so codes cannot be probed (QA bug #9).
            raise ApiError(404, "target_not_found") from None
    run = WorkflowRun(
        university_id=editor.university_id,
        code=await _next_code(session),
        template_id=template.id,
        template_name=template.name,
        target_type=template.target_type,
        target_code=code,
        title=body.title.strip(),
        status="running",
        current_step=0,
        started_by=editor.user_id,
        started_by_label=editor.name,
        started_at=now,
        program_id=program_id,
        course_id=course_id,
    )
    session.add(run)
    await session.flush()
    for position, step in enumerate(template.steps):
        session.add(
            WorkflowRunStep(
                university_id=editor.university_id,
                run_id=run.id,
                position=position,
                name=step["name"],
                role=step["role"],
                note="",
            )
        )
    await session.flush()
    await _record(
        session,
        editor,
        "workflowStarted",
        "workflowRun",
        run.code,
        {"targetType": run.target_type, "target": code, "steps": len(template.steps)},
    )
    return run.id


async def decide(
    session: AsyncSession, principal: Principal, run_id: uuid.UUID, body: DecisionIn, now: datetime
) -> None:
    run = await _get_run(session, run_id, lock=True)
    if run.status != "running":
        raise ApiError(409, "workflow_finished")
    steps = (await _steps(session, [run.id]))[run.id]
    current = next(s for s in steps if s.position == run.current_step)
    if not in_scope(await scope_service.load(session, principal), run.target_type, run.program_id, run.course_id):
        raise scope_service.out_of_scope()  # AUTH-2: as if the chain were not there
    if not takes_step(run, current.role, principal):
        raise ApiError(403, "not_your_step")
    if run.started_by == principal.user_id:
        raise ApiError(409, "own_workflow")
    if any(step.decided_by == principal.user_id for step in steps):
        # Two steps for the same role are meant for two people (segregation of duties).
        raise ApiError(409, "already_decided")
    current.decision, current.decided_by, current.decided_by_label = body.decision, principal.user_id, principal.name
    current.note, current.decided_at = body.note.strip(), now
    if body.decision == "returned":
        run.status, run.finished_at = "returned", now
    elif run.current_step + 1 >= len(steps):
        run.status, run.finished_at = "approved", now
    else:
        run.current_step += 1
    await session.flush()
    await _record(
        session,
        principal,
        "workflowStepDecided",
        "workflowRun",
        run.code,
        {
            "position": current.position,
            "role": current.role,
            "decision": body.decision,
            "status": run.status,
            **({"onBehalfOf": current.role} if current.role != principal.role else {}),
        },
    )


async def cancel(session: AsyncSession, principal: Principal, run_id: uuid.UUID, now: datetime) -> None:
    run = await _get_run(session, run_id, lock=True)
    if run.status != "running":
        raise ApiError(409, "workflow_finished")
    if run.started_by != principal.user_id and not has_right(principal.role, Right.ADMINISTER):
        raise ApiError(403, "forbidden")
    run.status, run.finished_at = "cancelled", now
    await session.flush()
    await _record(session, principal, "workflowCancelled", "workflowRun", run.code, {"step": run.current_step})


async def waiting(session: AsyncSession, principal: Principal) -> list[RunOut]:
    """Running chains whose current step waits for the caller (the bell)."""
    return await list_runs(session, principal, waiting=True, status="running")
