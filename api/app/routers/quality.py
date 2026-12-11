"""Quality operations (phase 8): self-study (ACC-3), surveys (SUR-1), KPIs (KPI-1), audits, findings and actions
(AUD-1). Everyone in the university reads. Writing needs the Edit right; approving a self-study section and closing
or reopening a finding need the Approve right; defining KPIs needs the Administer right.

The public survey routes (no session) are in routers/public_surveys.py."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Right
from app.core.plans import Feature
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import Administrator, CurrentPrincipal, Now, csrf_protect, require, require_feature
from app.schemas.quality import (
    ActionIn,
    ActionOut,
    ActionPatch,
    AuditIn,
    AuditOut,
    AuditStatusIn,
    CloseIn,
    FindingIn,
    FindingOut,
    FindingPatch,
    FindingSummary,
    KpiIn,
    KpiOut,
    KpiPatch,
    KpiValueIn,
    OwnerOption,
    SectionIn,
    SectionOut,
    SectionSummary,
    SurveyIn,
    SurveyOut,
    SurveyResults,
    SurveyStatusIn,
)
from app.services import findings as findings_service
from app.services import kpis as kpis_service
from app.services import scope as scope_service
from app.services import self_study as self_study_service
from app.services import surveys as surveys_service

router = APIRouter(prefix="/v1", tags=["quality"], dependencies=[Depends(csrf_protect)])
# Surveys, KPIs, audits, findings and actions need a plan with quality operations; self-study is in every plan.
QUALITY = [Depends(require_feature(Feature.QUALITY))]
Editor = Annotated[Principal, Depends(require(Right.EDIT))]
Approver = Annotated[Principal, Depends(require(Right.APPROVE))]


# --- Self-study ---


@router.get("/criteria/{criterion_id}/self-study", response_model=SectionOut, response_model_by_alias=True)
async def get_section(criterion_id: uuid.UUID, principal: CurrentPrincipal) -> SectionOut:
    async with tenant_session(principal.university_id) as session:
        return await self_study_service.section_out(session, criterion_id)


@router.put("/criteria/{criterion_id}/self-study", response_model=SectionOut, response_model_by_alias=True)
async def save_section(criterion_id: uuid.UUID, body: SectionIn, editor: Editor, current: Now) -> SectionOut:
    async with tenant_session(editor.university_id) as session:
        await self_study_service.save(session, editor, criterion_id, body.content, current)
        return await self_study_service.section_out(session, criterion_id)


@router.post("/criteria/{criterion_id}/self-study/approve", response_model=SectionOut, response_model_by_alias=True)
async def approve_section(criterion_id: uuid.UUID, approver: Approver, current: Now) -> SectionOut:
    async with tenant_session(approver.university_id) as session:
        await self_study_service.approve(session, approver, criterion_id, current)
        return await self_study_service.section_out(session, criterion_id)


@router.get("/frameworks/{framework_id}/self-study", response_model=list[SectionSummary], response_model_by_alias=True)
async def framework_sections(framework_id: uuid.UUID, principal: CurrentPrincipal) -> list[SectionSummary]:
    async with tenant_session(principal.university_id) as session:
        return await self_study_service.framework_sections(session, framework_id)


# --- Surveys ---


@router.get("/surveys", response_model=list[SurveyOut], response_model_by_alias=True, dependencies=QUALITY)
async def list_surveys(principal: CurrentPrincipal) -> list[SurveyOut]:
    async with tenant_session(principal.university_id) as session:
        return await surveys_service.list_surveys(session)


@router.post("/surveys", status_code=201, response_model=SurveyOut, response_model_by_alias=True, dependencies=QUALITY)
async def create_survey(body: SurveyIn, editor: Editor, current: Now) -> SurveyOut:
    async with tenant_session(editor.university_id) as session:
        survey = await surveys_service.create(session, editor, body, current)
        return await surveys_service.survey_out(session, survey.id)


@router.put("/surveys/{survey_id}", response_model=SurveyOut, response_model_by_alias=True, dependencies=QUALITY)
async def update_survey(survey_id: uuid.UUID, body: SurveyIn, editor: Editor) -> SurveyOut:
    async with tenant_session(editor.university_id) as session:
        await surveys_service.update(session, editor, survey_id, body)
        return await surveys_service.survey_out(session, survey_id)


@router.post(
    "/surveys/{survey_id}/status", response_model=SurveyOut, response_model_by_alias=True, dependencies=QUALITY
)
async def set_survey_status(survey_id: uuid.UUID, body: SurveyStatusIn, editor: Editor) -> SurveyOut:
    async with tenant_session(editor.university_id) as session:
        await surveys_service.set_status(session, editor, survey_id, body.status)
        return await surveys_service.survey_out(session, survey_id)


@router.get(
    "/surveys/{survey_id}/results", response_model=SurveyResults, response_model_by_alias=True, dependencies=QUALITY
)
async def survey_results(survey_id: uuid.UUID, principal: CurrentPrincipal) -> SurveyResults:
    async with tenant_session(principal.university_id) as session:
        return await surveys_service.results(session, survey_id)


# --- KPIs ---


@router.get("/kpis", response_model=list[KpiOut], response_model_by_alias=True, dependencies=QUALITY)
async def list_kpis(
    principal: CurrentPrincipal,
    mine: bool = False,
    include_retired: Annotated[bool, Query(alias="includeRetired")] = False,
) -> list[KpiOut]:
    async with tenant_session(principal.university_id) as session:
        return await kpis_service.list_kpis(session, principal, mine, include_retired)


@router.post("/kpis", status_code=201, response_model=KpiOut, response_model_by_alias=True, dependencies=QUALITY)
async def create_kpi(body: KpiIn, admin: Administrator, current: Now) -> KpiOut:
    async with tenant_session(admin.university_id) as session:
        kpi = await kpis_service.create(session, admin, body, current)
        return await kpis_service.kpi_out(session, kpi.id)


@router.patch("/kpis/{kpi_id}", response_model=KpiOut, response_model_by_alias=True, dependencies=QUALITY)
async def update_kpi(kpi_id: uuid.UUID, body: KpiPatch, admin: Administrator) -> KpiOut:
    """Phase 11: edit name, category, direction, target, frequency or owner role. Audited as kpiUpdated."""
    async with tenant_session(admin.university_id) as session:
        await kpis_service.update(session, admin, kpi_id, body)
        return await kpis_service.kpi_out(session, kpi_id)


@router.post("/kpis/{kpi_id}/retire", response_model=KpiOut, response_model_by_alias=True, dependencies=QUALITY)
async def retire_kpi(kpi_id: uuid.UUID, admin: Administrator, current: Now) -> KpiOut:
    async with tenant_session(admin.university_id) as session:
        await kpis_service.set_retired(session, admin, kpi_id, True, current)
        return await kpis_service.kpi_out(session, kpi_id)


@router.post("/kpis/{kpi_id}/restore", response_model=KpiOut, response_model_by_alias=True, dependencies=QUALITY)
async def restore_kpi(kpi_id: uuid.UUID, admin: Administrator, current: Now) -> KpiOut:
    async with tenant_session(admin.university_id) as session:
        await kpis_service.set_retired(session, admin, kpi_id, False, current)
        return await kpis_service.kpi_out(session, kpi_id)


@router.post("/kpis/{kpi_id}/values", response_model=KpiOut, response_model_by_alias=True, dependencies=QUALITY)
async def record_kpi_value(kpi_id: uuid.UUID, body: KpiValueIn, editor: Editor, current: Now) -> KpiOut:
    async with tenant_session(editor.university_id) as session:
        await kpis_service.record_value(session, editor, kpi_id, body, current)
        return await kpis_service.kpi_out(session, kpi_id)


# --- Audits, findings and actions ---


async def _finding_source_scope(session: AsyncSession, principal: Principal, body: FindingIn) -> None:
    """A finding from an audit follows the audit's programme; from a KPI or a survey it is university-wide (open
    to everyone with the right)."""
    program_id = None
    if body.source == "audit":
        try:
            program_id = await scope_service.program_of_audit(session, uuid.UUID(body.source_id))
        except ValueError:
            program_id = None
    (await scope_service.load(session, principal)).check_record(program_id)


@router.get("/audits", response_model=list[AuditOut], response_model_by_alias=True, dependencies=QUALITY)
async def list_audits(principal: CurrentPrincipal) -> list[AuditOut]:
    async with tenant_session(principal.university_id) as session:
        return await findings_service.list_audits(session)


@router.post(
    "/audits", status_code=201, response_model=list[AuditOut], response_model_by_alias=True, dependencies=QUALITY
)
async def plan_audit(body: AuditIn, editor: Editor, current: Now) -> list[AuditOut]:
    async with tenant_session(editor.university_id) as session:
        (await scope_service.load(session, editor)).check_record(body.program_id)
        await findings_service.plan_audit(session, editor, body, current)
        return await findings_service.list_audits(session)


@router.patch("/audits/{audit_id}", response_model=list[AuditOut], response_model_by_alias=True, dependencies=QUALITY)
async def set_audit_status(audit_id: uuid.UUID, body: AuditStatusIn, editor: Editor) -> list[AuditOut]:
    async with tenant_session(editor.university_id) as session:
        (await scope_service.load(session, editor)).check_record(
            await scope_service.program_of_audit(session, audit_id)
        )
        await findings_service.set_audit_status(session, editor, audit_id, body.status)
        return await findings_service.list_audits(session)


@router.get("/findings", response_model=list[FindingSummary], response_model_by_alias=True, dependencies=QUALITY)
async def list_findings(principal: CurrentPrincipal) -> list[FindingSummary]:
    async with tenant_session(principal.university_id) as session:
        return await findings_service.list_findings(session)


@router.post(
    "/findings", status_code=201, response_model=FindingOut, response_model_by_alias=True, dependencies=QUALITY
)
async def raise_finding(body: FindingIn, editor: Editor, current: Now) -> FindingOut:
    async with tenant_session(editor.university_id) as session:
        await _finding_source_scope(session, editor, body)
        finding = await findings_service.raise_finding(session, editor, body, current)
        return await findings_service.finding_out(session, finding.id, current.date())


@router.get("/findings/{finding_id}", response_model=FindingOut, response_model_by_alias=True, dependencies=QUALITY)
async def get_finding(finding_id: uuid.UUID, principal: CurrentPrincipal, current: Now) -> FindingOut:
    async with tenant_session(principal.university_id) as session:
        return await findings_service.finding_out(session, finding_id, current.date())


@router.patch("/findings/{finding_id}", response_model=FindingOut, response_model_by_alias=True, dependencies=QUALITY)
async def update_finding(finding_id: uuid.UUID, body: FindingPatch, editor: Editor, current: Now) -> FindingOut:
    async with tenant_session(editor.university_id) as session:
        (await scope_service.load(session, editor)).check_record(
            await scope_service.program_of_finding(session, finding_id)
        )
        await findings_service.update_finding(session, editor, finding_id, body, current)
        return await findings_service.finding_out(session, finding_id, current.date())


@router.post(
    "/findings/{finding_id}/actions",
    status_code=201,
    response_model=FindingOut,
    response_model_by_alias=True,
    dependencies=QUALITY,
)
async def add_action(finding_id: uuid.UUID, body: ActionIn, editor: Editor, current: Now) -> FindingOut:
    async with tenant_session(editor.university_id) as session:
        (await scope_service.load(session, editor)).check_record(
            await scope_service.program_of_finding(session, finding_id)
        )
        await findings_service.add_action(session, editor, finding_id, body, current)
        return await findings_service.finding_out(session, finding_id, current.date())


@router.post(
    "/findings/{finding_id}/close", response_model=FindingOut, response_model_by_alias=True, dependencies=QUALITY
)
async def close_finding(finding_id: uuid.UUID, body: CloseIn, approver: Approver, current: Now) -> FindingOut:
    async with tenant_session(approver.university_id) as session:
        (await scope_service.load(session, approver)).check_record(
            await scope_service.program_of_finding(session, finding_id)
        )
        await findings_service.close(session, approver, finding_id, body.note, current)
        return await findings_service.finding_out(session, finding_id, current.date())


@router.post(
    "/findings/{finding_id}/reopen", response_model=FindingOut, response_model_by_alias=True, dependencies=QUALITY
)
async def reopen_finding(finding_id: uuid.UUID, body: CloseIn, approver: Approver, current: Now) -> FindingOut:
    async with tenant_session(approver.university_id) as session:
        (await scope_service.load(session, approver)).check_record(
            await scope_service.program_of_finding(session, finding_id)
        )
        await findings_service.reopen(session, approver, finding_id, body.note, current)
        return await findings_service.finding_out(session, finding_id, current.date())


@router.get("/action-owners", response_model=list[OwnerOption], response_model_by_alias=True, dependencies=QUALITY)
async def action_owners(editor: Editor) -> list[OwnerOption]:
    """Phase 11: accounts an action can be given to (not suspended), id and name only."""
    async with tenant_session(editor.university_id) as session:
        return await findings_service.owner_options(session)


@router.get("/actions", response_model=list[ActionOut], response_model_by_alias=True, dependencies=QUALITY)
async def list_actions(principal: CurrentPrincipal, current: Now) -> list[ActionOut]:
    async with tenant_session(principal.university_id) as session:
        return await findings_service.list_actions(session, current.date())


@router.patch("/actions/{action_id}", response_model=FindingOut, response_model_by_alias=True, dependencies=QUALITY)
async def update_action(action_id: uuid.UUID, body: ActionPatch, editor: Editor, current: Now) -> FindingOut:
    async with tenant_session(editor.university_id) as session:
        (await scope_service.load(session, editor)).check_record(
            await scope_service.program_of_action(session, action_id)
        )
        await findings_service.update_action(session, editor, action_id, body, current)
        action = await findings_service.action_finding(session, action_id)
        return await findings_service.finding_out(session, action, current.date())
