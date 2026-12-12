"""Audits, findings and corrective actions (AUD-1): the closing-the-loop cycle.

1. A finding is raised from an audit, a KPI that misses its target, or a survey result.
2. Someone records the root cause and plans corrective actions, each with an owner and a due date.
3. An action is done only with evidence: the code of an evidence record (EV-001) that shows it.
4. When every action is done the finding waits for verification. A finding raised from a KPI also needs proof that
   the actions worked: a value measured after the finding was raised that meets the target.
5. A person with the Approve right closes it with a verification note, or reopens a closed finding.

The status follows from the facts: open (no actions), actionPlanned, verifying (all actions done), closed. Every
step is written to finding_events, the history shown on screen, and to the audit log.
"""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import (
    CorrectiveAction,
    Document,
    Finding,
    FindingEvent,
    Kpi,
    KpiValue,
    Program,
    QualityAudit,
    Survey,
    User,
)
from app.schemas.quality import (
    ActionIn,
    ActionOut,
    ActionPatch,
    AuditIn,
    AuditOut,
    EventOut,
    FindingIn,
    FindingOut,
    FindingPatch,
    FindingSummary,
    OwnerOption,
    SourceOut,
)
from app.services import audit
from app.services.kpis import on_target
from app.services.sequence import lock_sequence

AUDIT_TRANSITIONS = {("planned", "inProgress"), ("inProgress", "completed"), ("planned", "completed")}


# --- Audits ---------------------------------------------------------------------------------------------------


async def list_audits(session: AsyncSession) -> list[AuditOut]:
    counts: dict[uuid.UUID, tuple[int, int]] = {}
    rows = await session.execute(
        select(Finding.audit_id, func.count(), func.count().filter(Finding.status != "closed"))
        .where(Finding.audit_id.is_not(None))
        .group_by(Finding.audit_id)
    )
    for audit_id, total, still_open in rows.all():
        if audit_id is not None:
            counts[audit_id] = (total, still_open)
    audits = (await session.execute(select(QualityAudit).order_by(QualityAudit.planned_on))).scalars()
    return [
        AuditOut(
            id=str(item.id),
            title=item.title,
            scope=item.scope,
            kind=item.kind,
            planned_on=item.planned_on,
            lead_name=item.lead_name,
            status=item.status,
            program_id=str(item.program_id) if item.program_id else None,
            findings=counts.get(item.id, (0, 0))[0],
            open_findings=counts.get(item.id, (0, 0))[1],
        )
        for item in audits
    ]


async def plan_audit(session: AsyncSession, editor: Principal, body: AuditIn, now: datetime) -> QualityAudit:
    if body.program_id is not None and await session.get(Program, body.program_id) is None:
        raise ApiError(404, "program_not_found")
    item = QualityAudit(
        university_id=editor.university_id,
        title=body.title.strip(),
        scope=body.scope.strip(),
        kind=body.kind,
        planned_on=body.planned_on,
        lead_name=body.lead_name.strip(),
        status="planned",
        created_by=editor.user_id,
        created_at=now,
        program_id=body.program_id,
    )
    session.add(item)
    await session.flush()
    await _audit(session, editor, "auditPlanned", "audit", item.title, {"plannedOn": body.planned_on.isoformat()})
    return item


async def set_audit_status(session: AsyncSession, editor: Principal, audit_id: uuid.UUID, status: str) -> None:
    item = await session.get(QualityAudit, audit_id)
    if item is None:
        raise ApiError(404, "audit_not_found")
    if item.status == status:
        return
    if (item.status, status) not in AUDIT_TRANSITIONS:
        raise ApiError(409, "invalid_transition")
    previous, item.status = item.status, status
    await session.flush()
    await _audit(session, editor, "auditUpdated", "audit", item.title, {"from": previous, "to": status})


# --- Findings -------------------------------------------------------------------------------------------------


async def _finding(session: AsyncSession, finding_id: uuid.UUID) -> Finding:
    finding = await session.get(Finding, finding_id)
    if finding is None:
        raise ApiError(404, "finding_not_found")
    return finding


def _not_closed(finding: Finding) -> None:
    if finding.status == "closed":
        raise ApiError(409, "finding_closed")


async def _actions(session: AsyncSession, finding_id: uuid.UUID) -> list[CorrectiveAction]:
    return list(
        (
            await session.execute(
                select(CorrectiveAction)
                .where(CorrectiveAction.finding_id == finding_id)
                .order_by(CorrectiveAction.created_at, CorrectiveAction.due_on)
            )
        ).scalars()
    )


def derived_status(actions: list[CorrectiveAction]) -> str:
    if not actions:
        return "open"
    return "verifying" if all(action.status == "done" for action in actions) else "actionPlanned"


async def _event(
    session: AsyncSession, actor: Principal, finding: Finding, kind: str, detail: dict[str, Any], now: datetime
) -> None:
    session.add(
        FindingEvent(
            university_id=actor.university_id,
            finding_id=finding.id,
            kind=kind,
            detail=detail,
            actor_id=actor.user_id,
            actor_label=actor.name,
            at=now,
        )
    )
    await session.flush()


async def _audit(
    session: AsyncSession,
    actor: Principal,
    action: audit.AuditAction,
    target_type: str,
    target_id: str,
    details: dict[str, Any],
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


async def _source_label(session: AsyncSession, source: str, source_id: uuid.UUID) -> str:
    if source == "audit":
        item = await session.get(QualityAudit, source_id)
        label = item.title if item else None
    elif source == "kpi":
        kpi = await session.get(Kpi, source_id)
        label = f"{kpi.code} {kpi.name}" if kpi else None
    else:
        survey = await session.get(Survey, source_id)
        label = survey.title.get("en") if survey else None
    if label is None:
        raise ApiError(404, "source_not_found")
    return label


async def _next_code(session: AsyncSession) -> str:
    await lock_sequence(session, "findings")
    count = (await session.execute(select(func.count()).select_from(Finding))).scalar_one()
    return f"F-{count + 1:03d}"


async def raise_finding(session: AsyncSession, editor: Principal, body: FindingIn, now: datetime) -> Finding:
    try:
        source_id = uuid.UUID(body.source_id)
    except ValueError:
        raise ApiError(404, "source_not_found") from None
    label = await _source_label(session, body.source, source_id)
    finding = Finding(
        university_id=editor.university_id,
        code=await _next_code(session),
        source=body.source,
        audit_id=source_id if body.source == "audit" else None,
        kpi_id=source_id if body.source == "kpi" else None,
        survey_id=source_id if body.source == "survey" else None,
        severity=body.severity,
        statement=body.statement.strip(),
        root_cause="",
        status="open",
        verification_note="",
        raised_by=editor.user_id,
        raised_by_label=editor.name,
        created_at=now,
    )
    session.add(finding)
    await session.flush()
    detail: dict[str, Any] = {"source": body.source, "label": label, "severity": body.severity}
    if body.source == "kpi":
        detail.update(await _kpi_position(session, source_id))
    await _event(session, editor, finding, "raised", detail, now)
    await _audit(session, editor, "findingRaised", "finding", finding.code, {"source": body.source})
    return finding


async def _kpi_position(session: AsyncSession, kpi_id: uuid.UUID) -> dict[str, Any]:
    kpi = await session.get(Kpi, kpi_id)
    latest = (
        await session.execute(
            select(KpiValue).where(KpiValue.kpi_id == kpi_id).order_by(KpiValue.position.desc()).limit(1)
        )
    ).scalar_one_or_none()
    if kpi is None or latest is None:
        return {}
    return {"period": latest.period, "value": float(latest.value), "target": float(kpi.target)}


async def update_finding(
    session: AsyncSession, editor: Principal, finding_id: uuid.UUID, body: FindingPatch, now: datetime
) -> None:
    finding = await _finding(session, finding_id)
    _not_closed(finding)
    changed: dict[str, Any] = {}
    if body.root_cause is not None and body.root_cause.strip() != finding.root_cause:
        finding.root_cause = body.root_cause.strip()
        await _event(session, editor, finding, "rootCause", {"text": finding.root_cause}, now)
        changed["rootCause"] = True
    if body.severity is not None and body.severity != finding.severity:
        await _event(session, editor, finding, "severity", {"from": finding.severity, "to": body.severity}, now)
        changed["severity"] = {"from": finding.severity, "to": body.severity}
        finding.severity = body.severity
    if changed:
        await session.flush()
        await _audit(session, editor, "findingUpdated", "finding", finding.code, changed)


async def add_action(
    session: AsyncSession, editor: Principal, finding_id: uuid.UUID, body: ActionIn, now: datetime
) -> None:
    finding = await _finding(session, finding_id)
    _not_closed(finding)
    owner = await owner_account(session, body.owner_id)
    if owner is None and not (body.owner_name or "").strip():
        raise ApiError(422, "invalid_request", ["ownerName"])
    action = CorrectiveAction(
        university_id=editor.university_id,
        finding_id=finding.id,
        title=body.title.strip(),
        owner_name=owner.name if owner else (body.owner_name or "").strip(),
        owner_id=owner.id if owner else None,
        due_on=body.due_on,
        status="todo",
        completion_note="",
        created_at=now,
    )
    session.add(action)
    await session.flush()
    finding.status = derived_status(await _actions(session, finding.id))
    detail = {"title": action.title, "owner": action.owner_name, "dueOn": body.due_on.isoformat()}
    await _event(session, editor, finding, "actionAdded", detail, now)
    await _audit(session, editor, "actionAdded", "finding", finding.code, {"dueOn": body.due_on.isoformat()})


async def owner_account(session: AsyncSession, owner_id: uuid.UUID | None) -> User | None:
    """An action owner account (phase 11): someone in this university who is not suspended."""
    if owner_id is None:
        return None
    owner = await session.get(User, owner_id)
    if owner is None or owner.status == "suspended":
        raise ApiError(404, "owner_not_found")
    return owner


async def owner_options(session: AsyncSession) -> list[OwnerOption]:
    rows = await session.execute(select(User.id, User.name).where(User.status != "suspended").order_by(User.name))
    return [OwnerOption(id=str(user_id), name=name) for user_id, name in rows]


async def update_action(
    session: AsyncSession, editor: Principal, action_id: uuid.UUID, body: ActionPatch, now: datetime
) -> None:
    action = await session.get(CorrectiveAction, action_id)
    if action is None:
        raise ApiError(404, "action_not_found")
    finding = await _finding(session, action.finding_id)
    _not_closed(finding)
    if body.evidence_code is not None:
        found = (await session.execute(select(Document.id).where(Document.code == body.evidence_code))).first()
        if found is None:
            raise ApiError(404, "evidence_not_found")
        action.evidence_code = body.evidence_code
    if body.completion_note is not None:
        action.completion_note = body.completion_note.strip()
    reassigned = False
    if body.owner_id is not None and body.owner_id != action.owner_id:
        owner = await owner_account(session, body.owner_id)
        assert owner is not None
        action.owner_id, action.owner_name, action.reminded_for = owner.id, owner.name, None
        reassigned = True
    previous = action.status
    if body.status is not None and body.status != previous:
        if body.status == "done" and not action.evidence_code:
            raise ApiError(409, "evidence_required")
        action.status = body.status
        if body.status == "done":
            action.completed_by, action.completed_by_label, action.completed_at = editor.user_id, editor.name, now
        else:
            action.completed_by, action.completed_by_label, action.completed_at = None, None, None
    await session.flush()
    finding.status = derived_status(await _actions(session, finding.id))
    detail: dict[str, Any] = {"title": action.title, "from": previous, "to": action.status}
    if body.evidence_code is not None:
        detail["evidenceCode"] = action.evidence_code
    if reassigned:
        detail["owner"] = action.owner_name
    if action.completion_note and body.completion_note is not None:
        detail["note"] = action.completion_note
    await _event(session, editor, finding, "actionUpdated", detail, now)
    completed = action.status == "done" and previous != "done"
    await _audit(
        session,
        editor,
        "actionCompleted" if completed else "actionUpdated",
        "finding",
        finding.code,
        {"from": previous, "to": action.status, "evidence": action.evidence_code},
    )


async def action_finding(session: AsyncSession, action_id: uuid.UUID) -> uuid.UUID:
    action = await session.get(CorrectiveAction, action_id)
    if action is None:
        raise ApiError(404, "action_not_found")
    return action.finding_id


async def _effectiveness(session: AsyncSession, finding: Finding) -> SourceOut | None:
    """For a KPI finding: the KPI's latest value against target, and whether it was measured after raising."""
    if finding.kpi_id is None:
        return None
    kpi = await session.get(Kpi, finding.kpi_id)
    if kpi is None:
        return None
    values = list(
        (await session.execute(select(KpiValue).where(KpiValue.kpi_id == kpi.id).order_by(KpiValue.position))).scalars()
    )
    latest = values[-1].value if values else None
    return SourceOut(
        type="kpi",
        id=str(kpi.id),
        label=f"{kpi.code} {kpi.name}",
        target=float(kpi.target),
        latest=float(latest) if latest is not None else None,
        on_target=on_target(kpi, latest),
        # Strictly later: the value that prompted the finding does not prove the actions worked.
        measured_since_raised=any(value.recorded_at > finding.created_at for value in values),
    )


async def close(session: AsyncSession, approver: Principal, finding_id: uuid.UUID, note: str, now: datetime) -> None:
    finding = await _finding(session, finding_id)
    _not_closed(finding)
    actions = await _actions(session, finding.id)
    if derived_status(actions) != "verifying":
        raise ApiError(409, "actions_open")
    effect = await _effectiveness(session, finding)
    if effect is not None and not (effect.measured_since_raised and effect.on_target):
        raise ApiError(409, "effectiveness_not_shown")
    finding.status, finding.verification_note = "closed", note.strip()
    finding.closed_by, finding.closed_by_label, finding.closed_at = approver.user_id, approver.name, now
    detail: dict[str, Any] = {"note": finding.verification_note}
    if effect is not None:
        detail.update({"value": effect.latest, "target": effect.target})
    await _event(session, approver, finding, "closed", detail, now)
    await _audit(session, approver, "findingClosed", "finding", finding.code, {"actions": len(actions)})


async def reopen(session: AsyncSession, approver: Principal, finding_id: uuid.UUID, note: str, now: datetime) -> None:
    finding = await _finding(session, finding_id)
    if finding.status != "closed":
        raise ApiError(409, "finding_not_closed")
    finding.status = derived_status(await _actions(session, finding.id))
    finding.closed_by, finding.closed_by_label, finding.closed_at = None, None, None
    await _event(session, approver, finding, "reopened", {"note": note.strip()}, now)
    await _audit(session, approver, "findingReopened", "finding", finding.code, {})


# --- Reading --------------------------------------------------------------------------------------------------


def _action_out(action: CorrectiveAction, finding_code: str, today: date) -> ActionOut:
    return ActionOut(
        id=str(action.id),
        finding_id=str(action.finding_id),
        finding_code=finding_code,
        title=action.title,
        owner_name=action.owner_name,
        owner_id=str(action.owner_id) if action.owner_id else None,
        due_on=action.due_on,
        status=action.status,
        evidence_code=action.evidence_code,
        completion_note=action.completion_note,
        completed_by=action.completed_by_label,
        completed_at=action.completed_at,
        overdue=action.status != "done" and action.due_on < today,
    )


async def list_findings(session: AsyncSession) -> list[FindingSummary]:
    findings = list((await session.execute(select(Finding).order_by(Finding.created_at.desc()))).scalars())
    tallies: dict[uuid.UUID, tuple[int, int]] = {}
    rows = await session.execute(
        select(
            CorrectiveAction.finding_id, func.count(), func.count().filter(CorrectiveAction.status == "done")
        ).group_by(CorrectiveAction.finding_id)
    )
    for finding_id, total, done in rows.all():
        tallies[finding_id] = (total, done)
    labels = {(finding.source, finding.audit_id or finding.kpi_id or finding.survey_id): "" for finding in findings}
    for source, source_id in labels:
        if source_id is not None:
            labels[(source, source_id)] = await _source_label(session, source, source_id)
    return [
        FindingSummary(
            id=str(finding.id),
            code=finding.code,
            severity=finding.severity,
            statement=finding.statement,
            status=finding.status,
            source=finding.source,
            source_label=labels[(finding.source, finding.audit_id or finding.kpi_id or finding.survey_id)],
            actions_done=tallies.get(finding.id, (0, 0))[1],
            actions_total=tallies.get(finding.id, (0, 0))[0],
            created_at=finding.created_at,
        )
        for finding in findings
    ]


async def finding_out(session: AsyncSession, finding_id: uuid.UUID, today: date) -> FindingOut:
    finding = await _finding(session, finding_id)
    source_id = finding.audit_id or finding.kpi_id or finding.survey_id
    assert source_id is not None  # the source_reference check constraint
    source = await _effectiveness(session, finding) or SourceOut(
        type=finding.source, id=str(source_id), label=await _source_label(session, finding.source, source_id)
    )
    events = (
        await session.execute(
            select(FindingEvent).where(FindingEvent.finding_id == finding.id).order_by(FindingEvent.seq)
        )
    ).scalars()
    return FindingOut(
        id=str(finding.id),
        code=finding.code,
        severity=finding.severity,
        statement=finding.statement,
        status=finding.status,
        source=source,
        root_cause=finding.root_cause,
        verification_note=finding.verification_note,
        raised_by=finding.raised_by_label,
        created_at=finding.created_at,
        closed_by=finding.closed_by_label,
        closed_at=finding.closed_at,
        actions=[_action_out(action, finding.code, today) for action in await _actions(session, finding.id)],
        events=[
            EventOut(kind=event.kind, detail=dict(event.detail), actor=event.actor_label, at=event.at)
            for event in events
        ],
    )


async def list_actions(session: AsyncSession, today: date) -> list[ActionOut]:
    rows = await session.execute(
        select(CorrectiveAction, Finding.code)
        .join(Finding, Finding.id == CorrectiveAction.finding_id)
        .order_by(CorrectiveAction.due_on)
    )
    return [_action_out(action, code, today) for action, code in rows.all()]
