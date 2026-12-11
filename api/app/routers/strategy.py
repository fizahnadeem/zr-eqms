"""Strategy (GOV-1, phase 11), under /v1/governance/strategy with the rest of governance (GOVERNANCE_FEATURE).
Everyone in the university reads; the Edit right adds and changes goals and links KPIs. University-wide."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.permissions import Right
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, Now, csrf_protect, require, require_governance
from app.schemas.strategy import GoalIn, GoalOut, GoalPatch
from app.services import strategy

router = APIRouter(
    prefix="/v1/governance/strategy",
    tags=["governance"],
    dependencies=[Depends(csrf_protect), Depends(require_governance)],
)
Editor = Annotated[Principal, Depends(require(Right.EDIT))]


@router.get("", response_model=list[GoalOut], response_model_by_alias=True)
async def list_goals(principal: CurrentPrincipal) -> list[GoalOut]:
    async with tenant_session(principal.university_id) as session:
        return await strategy.list_goals(session)


@router.post("", status_code=201, response_model=GoalOut, response_model_by_alias=True)
async def add_goal(body: GoalIn, editor: Editor, current: Now) -> GoalOut:
    async with tenant_session(editor.university_id) as session:
        goal = await strategy.add(session, editor, body, current)
        return await strategy.one(session, goal.id)


@router.put("/{goal_id}", response_model=GoalOut, response_model_by_alias=True)
async def update_goal(goal_id: uuid.UUID, body: GoalPatch, editor: Editor, current: Now) -> GoalOut:
    async with tenant_session(editor.university_id) as session:
        await strategy.update(session, editor, goal_id, body, current)
        return await strategy.one(session, goal_id)


@router.put("/{goal_id}/kpis/{kpi_id}", response_model=GoalOut, response_model_by_alias=True)
async def link_kpi(goal_id: uuid.UUID, kpi_id: uuid.UUID, editor: Editor, current: Now) -> GoalOut:
    async with tenant_session(editor.university_id) as session:
        await strategy.link(session, editor, goal_id, kpi_id, current)
        return await strategy.one(session, goal_id)


@router.delete("/{goal_id}/kpis/{kpi_id}", response_model=GoalOut, response_model_by_alias=True)
async def unlink_kpi(goal_id: uuid.UUID, kpi_id: uuid.UUID, editor: Editor) -> GoalOut:
    async with tenant_session(editor.university_id) as session:
        await strategy.unlink(session, editor, goal_id, kpi_id)
        return await strategy.one(session, goal_id)
