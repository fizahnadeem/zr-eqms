"""Report builder (GOV-1, phase 11, slice 9) under /v1/reports. The Review right (QA Director, Dean, Programme
Coordinator) runs, exports and saves reports; datasets outside the plan answer 402. Exports are audited."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.core.permissions import Right
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import Now, csrf_protect, require
from app.schemas.reports import DatasetInfo, ReportDefinition, ReportResult, SavedReportIn, SavedReportOut
from app.services import reports
from app.services import scope as scope_service

router = APIRouter(prefix="/v1/reports", tags=["reports"], dependencies=[Depends(csrf_protect)])
Reviewer = Annotated[Principal, Depends(require(Right.REVIEW))]


@router.get("/datasets", response_model=list[DatasetInfo], response_model_by_alias=True)
async def datasets(reviewer: Reviewer) -> list[DatasetInfo]:
    return reports.catalogue(reviewer)


@router.post("/run", response_model=ReportResult, response_model_by_alias=True)
async def run(body: ReportDefinition, reviewer: Reviewer, current: Now) -> ReportResult:
    async with tenant_session(reviewer.university_id) as session:
        scope = await scope_service.load(session, reviewer)
        return await reports.run(session, reviewer, scope, body, current.date())


@router.post("/export")
async def export(body: ReportDefinition, reviewer: Reviewer, current: Now) -> Response:
    """The whole result as CSV (formula-safe, up to 20,000 rows). Audited as dataExported."""
    async with tenant_session(reviewer.university_id) as session:
        scope = await scope_service.load(session, reviewer)
        text = await reports.export(session, reviewer, scope, body, current.date())
    filename = f"report-{body.dataset}-{current.date().isoformat()}.csv"
    return Response(
        content=text.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"},
    )


@router.get("/saved", response_model=list[SavedReportOut], response_model_by_alias=True)
async def list_saved(reviewer: Reviewer) -> list[SavedReportOut]:
    async with tenant_session(reviewer.university_id) as session:
        return await reports.list_saved(session, reviewer)


@router.post("/saved", status_code=201, response_model=SavedReportOut, response_model_by_alias=True)
async def save(body: SavedReportIn, reviewer: Reviewer, current: Now) -> SavedReportOut:
    async with tenant_session(reviewer.university_id) as session:
        return await reports.save(session, reviewer, body, current)


@router.put("/saved/{report_id}", response_model=SavedReportOut, response_model_by_alias=True)
async def update(report_id: uuid.UUID, body: SavedReportIn, reviewer: Reviewer, current: Now) -> SavedReportOut:
    async with tenant_session(reviewer.university_id) as session:
        return await reports.save(session, reviewer, body, current, report_id)


@router.delete("/saved/{report_id}", status_code=204)
async def delete(report_id: uuid.UUID, reviewer: Reviewer) -> Response:
    async with tenant_session(reviewer.university_id) as session:
        await reports.delete(session, reviewer, report_id)
    return Response(status_code=204)
