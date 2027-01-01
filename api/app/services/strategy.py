"""Strategy (GOV-1, phase 11). University-wide like KPIs: everyone reads, the Edit right adds and changes goals and
links them to KPIs. Audited with codes, statuses and counts, never the title or description."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import Kpi, KpiValue, StrategicGoal, StrategicGoalKpi
from app.schemas.strategy import GoalIn, GoalKpi, GoalOut, GoalPatch
from app.services import audit
from app.services.findings import owner_account
from app.services.kpis import on_target
from app.services.sequence import lock_sequence


async def _get(session: AsyncSession, goal_id: uuid.UUID, lock: bool = False) -> StrategicGoal:
    goal = await session.get(StrategicGoal, goal_id, with_for_update=lock)
    if goal is None:
        raise ApiError(404, "goal_not_found")
    return goal


async def _record(
    session: AsyncSession, actor: Principal, action: Any, goal: StrategicGoal, details: dict[str, Any]
) -> None:
    await audit.record(
        session,
        action,
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type="strategicGoal",
        target_id=goal.code,
        details=details,
    )


async def _latest(session: AsyncSession, kpi_ids: list[uuid.UUID]) -> dict[uuid.UUID, KpiValue]:
    latest: dict[uuid.UUID, KpiValue] = {}
    if kpi_ids:
        rows = await session.execute(select(KpiValue).where(KpiValue.kpi_id.in_(kpi_ids)).order_by(KpiValue.position))
        for value in rows.scalars():
            latest[value.kpi_id] = value  # the last period wins
    return latest


async def list_goals(session: AsyncSession) -> list[GoalOut]:
    goals = list((await session.execute(select(StrategicGoal))).scalars())
    rows = list(
        await session.execute(
            select(StrategicGoalKpi.goal_id, Kpi).join(Kpi, Kpi.id == StrategicGoalKpi.kpi_id).order_by(Kpi.code)
        )
    )
    latest = await _latest(session, list({kpi.id for _, kpi in rows}))
    linked: dict[uuid.UUID, list[GoalKpi]] = {}
    for goal_id, kpi in rows:
        value = latest.get(kpi.id)
        linked.setdefault(goal_id, []).append(
            GoalKpi(
                id=str(kpi.id),
                code=kpi.code,
                name=kpi.name,
                unit=kpi.unit,
                direction=kpi.direction,
                target=float(kpi.target),
                latest=float(value.value) if value else None,
                latest_period=value.period if value else None,
                on_target=on_target(kpi, value.value if value else None),
                retired=kpi.retired_at is not None,
            )
        )
    out = [_out(goal, linked.get(goal.id, [])) for goal in goals]
    # Active goals first, then by code.
    return sorted(out, key=lambda g: (g.status != "active", g.code))


def _out(goal: StrategicGoal, kpis: list[GoalKpi]) -> GoalOut:
    return GoalOut(
        id=str(goal.id),
        code=goal.code,
        title=goal.title,
        description=goal.description,
        owner_name=goal.owner_name,
        owner_id=str(goal.owner_id) if goal.owner_id else None,
        starts_on=goal.starts_on,
        ends_on=goal.ends_on,
        status=goal.status,
        kpis=kpis,
        on_target=sum(1 for k in kpis if k.on_target),
        measured=sum(1 for k in kpis if k.on_target is not None),
        created_by=goal.created_by_label,
        created_at=goal.created_at,
        updated_at=goal.updated_at,
    )


async def _next_code(session: AsyncSession) -> str:
    await lock_sequence(session, "strategic_goals")
    codes = (await session.execute(select(StrategicGoal.code))).scalars()
    highest = max((int(code[2:]) for code in codes if code[2:].isdigit()), default=0)
    return f"G-{highest + 1:02d}"


async def add(session: AsyncSession, editor: Principal, body: GoalIn, now: datetime) -> StrategicGoal:
    owner = await owner_account(session, body.owner_id)
    goal = StrategicGoal(
        university_id=editor.university_id,
        code=await _next_code(session),
        title=body.title.strip(),
        description=body.description.strip(),
        owner_id=owner.id if owner else None,
        owner_name=owner.name if owner else (body.owner_name or "").strip(),
        starts_on=body.starts_on,
        ends_on=body.ends_on,
        status="active",
        created_by=editor.user_id,
        created_by_label=editor.name,
        created_at=now,
        updated_at=now,
    )
    session.add(goal)
    await session.flush()
    await _record(session, editor, "goalAdded", goal, {})
    return goal


async def update(session: AsyncSession, editor: Principal, goal_id: uuid.UUID, body: GoalPatch, now: datetime) -> None:
    goal = await _get(session, goal_id, lock=True)
    if body.updated_at is not None and body.updated_at != goal.updated_at:
        raise ApiError(409, "goal_changed")  # someone saved it since this person read it
    details: dict[str, Any] = {}
    if body.status != goal.status:
        details["status"] = {"from": goal.status, "to": body.status}
        goal.status = body.status
    changed: list[str] = []
    for field in ("title", "description"):
        new = getattr(body, field).strip()
        if new != getattr(goal, field):
            setattr(goal, field, new)
            changed.append(field)
    if body.owner_id is not None:
        owner = await owner_account(session, body.owner_id)
        if owner and owner.id != goal.owner_id:
            goal.owner_id, goal.owner_name = owner.id, owner.name
            changed.append("owner")
    elif body.owner_name is not None and body.owner_name.strip() != goal.owner_name:
        # A typed name, or "" to clear the owner (also unlinks an account owner).
        goal.owner_id, goal.owner_name = None, body.owner_name.strip()
        changed.append("owner")
    for field in ("starts_on", "ends_on"):
        if getattr(body, field) != getattr(goal, field):
            setattr(goal, field, getattr(body, field))
            changed.append("period")
    if changed:
        details["changed"] = sorted(set(changed))
    if not details:
        return
    goal.updated_at = now
    await session.flush()
    await _record(session, editor, "goalUpdated", goal, details)


async def link(session: AsyncSession, editor: Principal, goal_id: uuid.UUID, kpi_id: uuid.UUID, now: datetime) -> None:
    goal = await _get(session, goal_id)
    kpi = await session.get(Kpi, kpi_id)
    if kpi is None:
        raise ApiError(404, "kpi_not_found")
    exists = await session.scalar(
        select(func.count())
        .select_from(StrategicGoalKpi)
        .where(StrategicGoalKpi.goal_id == goal.id, StrategicGoalKpi.kpi_id == kpi.id)
    )
    if exists:
        return
    session.add(StrategicGoalKpi(university_id=editor.university_id, goal_id=goal.id, kpi_id=kpi.id, created_at=now))
    try:
        await session.flush()
    except IntegrityError:
        raise ApiError(404, "kpi_not_found") from None
    await _record(session, editor, "goalKpiLinked", goal, {"kpi": kpi.code})


async def unlink(session: AsyncSession, editor: Principal, goal_id: uuid.UUID, kpi_id: uuid.UUID) -> None:
    goal = await _get(session, goal_id)
    row = await session.get(StrategicGoalKpi, (goal.id, kpi_id))
    if row is None:
        raise ApiError(404, "link_not_found")
    kpi = await session.get(Kpi, kpi_id)
    await session.delete(row)
    await session.flush()
    await _record(session, editor, "goalKpiUnlinked", goal, {"kpi": kpi.code if kpi else None})


async def one(session: AsyncSession, goal_id: uuid.UUID) -> GoalOut:
    await _get(session, goal_id)
    return next(g for g in await list_goals(session) if g.id == str(goal_id))
