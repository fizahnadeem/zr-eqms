"""Configurable workflows (GOV-1, phase 11, slice 9) under /v1/governance/workflows, with the rest of governance
(GOVERNANCE_FEATURE). Everyone reads; the Administer right defines templates; the Edit right starts a chain; the
current step's role decides it (not the starter); the starter or the Administer right cancels."""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends

from app.core.permissions import Right
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import Administrator, CurrentPrincipal, Now, csrf_protect, require, require_governance
from app.schemas.workflows import DecisionIn, RunIn, RunOut, TemplateIn, TemplateOut
from app.services import workflows

router = APIRouter(
    prefix="/v1/governance/workflows",
    tags=["governance"],
    dependencies=[Depends(csrf_protect), Depends(require_governance)],
)
Editor = Annotated[Principal, Depends(require(Right.EDIT))]


@router.get("/templates", response_model=list[TemplateOut], response_model_by_alias=True)
async def list_templates(principal: CurrentPrincipal) -> list[TemplateOut]:
    async with tenant_session(principal.university_id) as session:
        return await workflows.list_templates(session)


@router.post("/templates", status_code=201, response_model=list[TemplateOut], response_model_by_alias=True)
async def add_template(body: TemplateIn, admin: Administrator, current: Now) -> list[TemplateOut]:
    async with tenant_session(admin.university_id) as session:
        await workflows.save_template(session, admin, body, current)
        return await workflows.list_templates(session)


@router.put("/templates/{template_id}", response_model=list[TemplateOut], response_model_by_alias=True)
async def update_template(
    template_id: uuid.UUID, body: TemplateIn, admin: Administrator, current: Now
) -> list[TemplateOut]:
    async with tenant_session(admin.university_id) as session:
        await workflows.save_template(session, admin, body, current, template_id)
        return await workflows.list_templates(session)


@router.get("/runs", response_model=list[RunOut], response_model_by_alias=True)
async def list_runs(
    principal: CurrentPrincipal,
    waiting: bool = False,
    status: Literal["running", "approved", "returned", "cancelled"] | None = None,
) -> list[RunOut]:
    async with tenant_session(principal.university_id) as session:
        return await workflows.list_runs(session, principal, waiting=waiting, status=status)


@router.post("/runs", status_code=201, response_model=RunOut, response_model_by_alias=True)
async def start_run(body: RunIn, editor: Editor, current: Now) -> RunOut:
    async with tenant_session(editor.university_id) as session:
        run_id = await workflows.start(session, editor, body, current)
        return await workflows.one(session, editor, run_id)


@router.post("/runs/{run_id}/decision", response_model=RunOut, response_model_by_alias=True)
async def decide(run_id: uuid.UUID, body: DecisionIn, principal: CurrentPrincipal, current: Now) -> RunOut:
    async with tenant_session(principal.university_id) as session:
        await workflows.decide(session, principal, run_id, body, current)
        return await workflows.one(session, principal, run_id)


@router.post("/runs/{run_id}/cancel", response_model=RunOut, response_model_by_alias=True)
async def cancel(run_id: uuid.UUID, principal: CurrentPrincipal, current: Now) -> RunOut:
    async with tenant_session(principal.university_id) as session:
        await workflows.cancel(session, principal, run_id, current)
        return await workflows.one(session, principal, run_id)
