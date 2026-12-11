"""Risk register (RSK-1, phase 11): plan feature `quality`. Everyone in the university reads; the Edit right adds,
changes and links risks to findings. University-wide, like KPIs (no programme scope)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.permissions import Right
from app.core.plans import Feature
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, Now, csrf_protect, require, require_feature
from app.schemas.risks import RiskIn, RiskOut, RiskPatch
from app.services import risks as risks_service

router = APIRouter(
    prefix="/v1/risks",
    tags=["risks"],
    dependencies=[Depends(csrf_protect), Depends(require_feature(Feature.QUALITY))],
)
Editor = Annotated[Principal, Depends(require(Right.EDIT))]


@router.get("", response_model=list[RiskOut], response_model_by_alias=True)
async def list_risks(principal: CurrentPrincipal, current: Now) -> list[RiskOut]:
    async with tenant_session(principal.university_id) as session:
        return await risks_service.list_risks(session, current.date())


@router.post("", status_code=201, response_model=RiskOut, response_model_by_alias=True)
async def add_risk(body: RiskIn, editor: Editor, current: Now) -> RiskOut:
    async with tenant_session(editor.university_id) as session:
        risk = await risks_service.add(session, editor, body, current)
        return await risks_service.one(session, risk.id, current.date())


@router.patch("/{risk_id}", response_model=RiskOut, response_model_by_alias=True)
async def update_risk(risk_id: uuid.UUID, body: RiskPatch, editor: Editor, current: Now) -> RiskOut:
    async with tenant_session(editor.university_id) as session:
        await risks_service.update(session, editor, risk_id, body, current)
        return await risks_service.one(session, risk_id, current.date())


@router.put("/{risk_id}/findings/{finding_id}", response_model=RiskOut, response_model_by_alias=True)
async def link_finding(risk_id: uuid.UUID, finding_id: uuid.UUID, editor: Editor, current: Now) -> RiskOut:
    async with tenant_session(editor.university_id) as session:
        await risks_service.link(session, editor, risk_id, finding_id, current)
        return await risks_service.one(session, risk_id, current.date())


@router.delete("/{risk_id}/findings/{finding_id}", response_model=RiskOut, response_model_by_alias=True)
async def unlink_finding(risk_id: uuid.UUID, finding_id: uuid.UUID, editor: Editor, current: Now) -> RiskOut:
    async with tenant_session(editor.university_id) as session:
        await risks_service.unlink(session, editor, risk_id, finding_id)
        return await risks_service.one(session, risk_id, current.date())
