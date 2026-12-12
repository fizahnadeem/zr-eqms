"""Risk register (RSK-1, phase 11). University-wide like KPIs: everyone reads, the Edit right adds and changes risks
and links them to findings. Audited with codes, scores and statuses, never the title, description or mitigation."""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import Finding, Risk, RiskFinding
from app.schemas.risks import LinkedFinding, RiskIn, RiskOut, RiskPatch, level
from app.services import audit
from app.services.findings import owner_account
from app.services.sequence import lock_sequence


async def _get(session: AsyncSession, risk_id: uuid.UUID) -> Risk:
    risk = await session.get(Risk, risk_id)
    if risk is None:
        raise ApiError(404, "risk_not_found")
    return risk


async def _record(session: AsyncSession, actor: Principal, action: Any, risk: Risk, details: dict[str, Any]) -> None:
    await audit.record(
        session,
        action,
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type="risk",
        target_id=risk.code,
        details=details,
    )


async def list_risks(session: AsyncSession, today: date) -> list[RiskOut]:
    risks = list((await session.execute(select(Risk))).scalars())
    links: dict[uuid.UUID, list[LinkedFinding]] = {}
    rows = await session.execute(
        select(RiskFinding.risk_id, Finding).join(Finding, Finding.id == RiskFinding.finding_id).order_by(Finding.code)
    )
    for risk_id, finding in rows:
        links.setdefault(risk_id, []).append(
            LinkedFinding(id=str(finding.id), code=finding.code, statement=finding.statement, status=finding.status)
        )
    out = [_out(risk, links.get(risk.id, []), today) for risk in risks]
    # Highest score first; closed risks last.
    return sorted(out, key=lambda r: (r.status == "closed", -r.score, r.code))


def _out(risk: Risk, findings: list[LinkedFinding], today: date) -> RiskOut:
    score = risk.likelihood * risk.impact
    return RiskOut(
        id=str(risk.id),
        code=risk.code,
        title=risk.title,
        description=risk.description,
        category=risk.category,
        likelihood=risk.likelihood,
        impact=risk.impact,
        score=score,
        level=level(score),
        owner_name=risk.owner_name,
        owner_id=str(risk.owner_id) if risk.owner_id else None,
        mitigation=risk.mitigation,
        status=risk.status,
        review_on=risk.review_on,
        review_due=risk.review_on is not None and risk.review_on <= today and risk.status != "closed",
        findings=findings,
        created_by=risk.created_by_label,
        created_at=risk.created_at,
        updated_at=risk.updated_at,
    )


async def _next_code(session: AsyncSession) -> str:
    await lock_sequence(session, "risks")
    codes = (await session.execute(select(Risk.code))).scalars()
    highest = max((int(code[2:]) for code in codes if code[2:].isdigit()), default=0)
    return f"R-{highest + 1:03d}"


async def add(session: AsyncSession, editor: Principal, body: RiskIn, now: datetime) -> Risk:
    owner = await owner_account(session, body.owner_id)
    risk = Risk(
        university_id=editor.university_id,
        code=await _next_code(session),
        title=body.title.strip(),
        description=body.description.strip(),
        category=body.category,
        likelihood=body.likelihood,
        impact=body.impact,
        owner_id=owner.id if owner else None,
        owner_name=owner.name if owner else (body.owner_name or "").strip(),
        mitigation=body.mitigation.strip(),
        status="open",
        review_on=body.review_on,
        created_by=editor.user_id,
        created_by_label=editor.name,
        created_at=now,
        updated_at=now,
    )
    session.add(risk)
    await session.flush()
    score = risk.likelihood * risk.impact
    await _record(session, editor, "riskAdded", risk, {"category": risk.category, "score": score})
    return risk


async def update(session: AsyncSession, editor: Principal, risk_id: uuid.UUID, body: RiskPatch, now: datetime) -> None:
    risk = await _get(session, risk_id)
    details: dict[str, Any] = {}
    for field in ("likelihood", "impact", "status", "category"):
        new = getattr(body, field)
        if new is not None and new != getattr(risk, field):
            details[field] = {"from": getattr(risk, field), "to": new}
            setattr(risk, field, new)
    changed: list[str] = []
    for field in ("title", "description", "mitigation"):
        new = getattr(body, field)
        if new is not None and new.strip() != getattr(risk, field):
            setattr(risk, field, new.strip())
            changed.append(field)
    if body.owner_id is not None:
        owner = await owner_account(session, body.owner_id)
        if owner and owner.id != risk.owner_id:
            risk.owner_id, risk.owner_name = owner.id, owner.name
            changed.append("owner")
    elif body.owner_name is not None and body.owner_name.strip() != risk.owner_name:
        risk.owner_id, risk.owner_name = None, body.owner_name.strip()
        changed.append("owner")
    new_review = None if body.clear_review_on else body.review_on if body.review_on is not None else risk.review_on
    if new_review != risk.review_on:
        details["reviewOn"] = new_review.isoformat() if new_review else None
        risk.review_on = new_review
    if changed:
        details["changed"] = changed
    if not details:
        return
    risk.updated_at = now
    await session.flush()
    details["score"] = risk.likelihood * risk.impact
    await _record(session, editor, "riskUpdated", risk, details)


async def link(
    session: AsyncSession, editor: Principal, risk_id: uuid.UUID, finding_id: uuid.UUID, now: datetime
) -> None:
    risk = await _get(session, risk_id)
    finding = await session.get(Finding, finding_id)
    if finding is None:
        raise ApiError(404, "finding_not_found")
    exists = await session.scalar(
        select(func.count())
        .select_from(RiskFinding)
        .where(RiskFinding.risk_id == risk.id, RiskFinding.finding_id == finding.id)
    )
    if exists:
        return
    session.add(RiskFinding(university_id=editor.university_id, risk_id=risk.id, finding_id=finding.id, created_at=now))
    try:
        await session.flush()
    except IntegrityError:
        raise ApiError(404, "finding_not_found") from None
    await _record(session, editor, "riskFindingLinked", risk, {"finding": finding.code})


async def unlink(session: AsyncSession, editor: Principal, risk_id: uuid.UUID, finding_id: uuid.UUID) -> None:
    risk = await _get(session, risk_id)
    row = await session.get(RiskFinding, (risk.id, finding_id))
    if row is None:
        raise ApiError(404, "link_not_found")
    finding = await session.get(Finding, finding_id)
    await session.delete(row)
    await session.flush()
    await _record(session, editor, "riskFindingUnlinked", risk, {"finding": finding.code if finding else None})


async def one(session: AsyncSession, risk_id: uuid.UUID, today: date) -> RiskOut:
    await _get(session, risk_id)
    return next(r for r in await list_risks(session, today) if r.id == str(risk_id))
