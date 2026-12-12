"""Report builder (GOV-1, phase 11, slice 9). The Review right (QA Director, Dean, Programme Coordinator).

A report picks one dataset from a fixed catalogue, some of its columns, filters and an optional grouping. Rows are
read through the same row-level security as every screen, built in Python from a fixed set of loaders (no SQL is
assembled from the request), filtered, sorted and returned; nothing is stored but the definition. Evidence follows
the caller's programme scope; the other datasets are university-wide like their screens. Datasets of modules outside
the plan are refused (402). The CSV export is audited as dataExported, like the Administration exports.
"""

import uuid
from collections import Counter
from collections.abc import Awaitable, Callable
from datetime import date, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import Right, has_right
from app.core.plans import Feature, has_feature
from app.core.principal import Principal
from app.models import CorrectiveAction, Document, Finding, Kpi, KpiValue, Risk, SavedReport
from app.schemas.reports import (
    Cell,
    ColumnInfo,
    ColumnType,
    Dataset,
    DatasetInfo,
    GroupCount,
    ReportDefinition,
    ReportResult,
    SavedReportIn,
    SavedReportOut,
)
from app.schemas.risks import level
from app.services import audit, frameworks
from app.services.exports import to_csv
from app.services.kpis import on_target
from app.services.scope import Scope

MAX_ROWS = 500
MAX_EXPORT_ROWS = 20_000
Row = dict[str, Cell]
Loader = Callable[[AsyncSession, Scope, date], Awaitable[list[Row]]]

DOCUMENT_TYPES = ["policy", "minutes", "survey", "syllabus", "courseReport", "dataset", "certificate", "other"]
COLUMNS: dict[Dataset, list[ColumnInfo]] = {
    "evidence": [
        ColumnInfo(key="code", type="text"),
        ColumnInfo(key="title", type="text"),
        ColumnInfo(key="type", type="enum", options=DOCUMENT_TYPES),
        ColumnInfo(key="program", type="text"),
        ColumnInfo(key="owner", type="text"),
        ColumnInfo(key="expiresOn", type="date"),
        ColumnInfo(key="expired", type="bool"),
        ColumnInfo(key="updatedOn", type="date"),
    ],
    "criteria": [
        ColumnInfo(key="framework", type="text"),
        ColumnInfo(key="standard", type="text"),
        ColumnInfo(key="code", type="text"),
        ColumnInfo(key="title", type="text"),
        ColumnInfo(key="status", type="enum", options=["met", "partial", "missing", "unclear"]),
        ColumnInfo(key="awaitingReview", type="bool"),
    ],
    "findings": [
        ColumnInfo(key="code", type="text"),
        ColumnInfo(key="source", type="enum", options=["audit", "kpi", "survey"]),
        ColumnInfo(key="severity", type="enum", options=["major", "minor", "observation"]),
        ColumnInfo(key="status", type="enum", options=["open", "actionPlanned", "verifying", "closed"]),
        ColumnInfo(key="raisedBy", type="text"),
        ColumnInfo(key="raisedOn", type="date"),
        ColumnInfo(key="closedOn", type="date"),
    ],
    "actions": [
        ColumnInfo(key="finding", type="text"),
        ColumnInfo(key="title", type="text"),
        ColumnInfo(key="owner", type="text"),
        ColumnInfo(key="dueOn", type="date"),
        ColumnInfo(key="status", type="enum", options=["todo", "inProgress", "done"]),
        ColumnInfo(key="overdue", type="bool"),
    ],
    "risks": [
        ColumnInfo(key="code", type="text"),
        ColumnInfo(key="title", type="text"),
        ColumnInfo(
            key="category",
            type="enum",
            options=["academic", "compliance", "operational", "financial", "reputational", "strategic"],
        ),
        ColumnInfo(key="likelihood", type="number"),
        ColumnInfo(key="impact", type="number"),
        ColumnInfo(key="score", type="number"),
        ColumnInfo(key="level", type="enum", options=["low", "medium", "high", "critical"]),
        ColumnInfo(key="status", type="enum", options=["open", "mitigating", "accepted", "closed"]),
        ColumnInfo(key="owner", type="text"),
        ColumnInfo(key="reviewOn", type="date"),
    ],
    "kpis": [
        ColumnInfo(key="code", type="text"),
        ColumnInfo(key="name", type="text"),
        ColumnInfo(key="category", type="enum", options=["teaching", "research", "students", "governance"]),
        ColumnInfo(key="unit", type="enum", options=["percent", "number", "ratio"]),
        ColumnInfo(key="target", type="number"),
        ColumnInfo(key="latest", type="number"),
        ColumnInfo(key="latestPeriod", type="text"),
        ColumnInfo(key="onTarget", type="bool"),
        ColumnInfo(key="retired", type="bool"),
    ],
}
FEATURES: dict[Dataset, Feature | None] = {
    "evidence": None,
    "criteria": None,
    "findings": Feature.QUALITY,
    "actions": Feature.QUALITY,
    "risks": Feature.QUALITY,
    "kpis": Feature.QUALITY,
}
OPS: dict[ColumnType, set[str]] = {
    "text": {"eq", "contains"},
    "enum": {"eq", "ne"},
    "date": {"before", "after"},
    "number": {"min", "max"},
    "bool": {"is"},
}


def _day(value: date | datetime | None) -> str | None:
    if value is None:
        return None
    return (value.date() if isinstance(value, datetime) else value).isoformat()


async def _evidence(session: AsyncSession, scope: Scope, today: date) -> list[Row]:
    rows: list[Row] = []
    for doc in (await session.execute(select(Document).order_by(Document.code))).scalars():
        if doc.program_id is not None and not scope.sees_program(doc.program_id):
            continue
        rows.append(
            {
                "code": doc.code,
                "title": doc.title,
                "type": doc.type,
                "program": doc.program,
                "owner": doc.owner_name,
                "expiresOn": _day(doc.expires_on),
                "expired": doc.expires_on is not None and doc.expires_on < today,
                "updatedOn": _day(doc.updated_at),
            }
        )
    return rows


async def _criteria(session: AsyncSession, scope: Scope, today: date) -> list[Row]:
    return [
        {
            "framework": f"{framework.name} {framework.version}",
            "standard": criterion.standard,
            "code": criterion.code,
            "title": criterion.title,
            "status": criterion.status,
            "awaitingReview": criterion.awaiting_review,
        }
        for framework in await frameworks.list_frameworks(session)
        for criterion in framework.criteria
    ]


async def _findings(session: AsyncSession, scope: Scope, today: date) -> list[Row]:
    return [
        {
            "code": f.code,
            "source": f.source,
            "severity": f.severity,
            "status": f.status,
            "raisedBy": f.raised_by_label,
            "raisedOn": _day(f.created_at),
            "closedOn": _day(f.closed_at),
        }
        for f in (await session.execute(select(Finding).order_by(Finding.code))).scalars()
    ]


async def _actions(session: AsyncSession, scope: Scope, today: date) -> list[Row]:
    query = (
        select(CorrectiveAction, Finding.code)
        .join(Finding, Finding.id == CorrectiveAction.finding_id)
        .order_by(CorrectiveAction.due_on, Finding.code)
    )
    return [
        {
            "finding": code,
            "title": a.title,
            "owner": a.owner_name,
            "dueOn": _day(a.due_on),
            "status": a.status,
            "overdue": a.status != "done" and a.due_on < today,
        }
        for a, code in (await session.execute(query)).all()
    ]


async def _risks(session: AsyncSession, scope: Scope, today: date) -> list[Row]:
    return [
        {
            "code": r.code,
            "title": r.title,
            "category": r.category,
            "likelihood": r.likelihood,
            "impact": r.impact,
            "score": r.likelihood * r.impact,
            "level": level(r.likelihood * r.impact),
            "status": r.status,
            "owner": r.owner_name,
            "reviewOn": _day(r.review_on),
        }
        for r in (await session.execute(select(Risk).order_by(Risk.code))).scalars()
    ]


async def _kpis(session: AsyncSession, scope: Scope, today: date) -> list[Row]:
    latest: dict[uuid.UUID, KpiValue] = {}
    for value in (await session.execute(select(KpiValue).order_by(KpiValue.position))).scalars():
        latest[value.kpi_id] = value  # the last period wins
    rows: list[Row] = []
    for kpi in (await session.execute(select(Kpi).order_by(Kpi.code))).scalars():
        found = latest.get(kpi.id)
        rows.append(
            {
                "code": kpi.code,
                "name": kpi.name,
                "category": kpi.category,
                "unit": kpi.unit,
                "target": float(kpi.target),
                "latest": float(found.value) if found else None,
                "latestPeriod": found.period if found else None,
                "onTarget": on_target(kpi, found.value if found else None),
                "retired": kpi.retired_at is not None,
            }
        )
    return rows


LOADERS: dict[Dataset, Loader] = {
    "evidence": _evidence,
    "criteria": _criteria,
    "findings": _findings,
    "actions": _actions,
    "risks": _risks,
    "kpis": _kpis,
}


def catalogue(principal: Principal) -> list[DatasetInfo]:
    return [
        DatasetInfo(key=key, columns=columns, available=_available(principal, key)) for key, columns in COLUMNS.items()
    ]


def _available(principal: Principal, dataset: Dataset) -> bool:
    feature = FEATURES[dataset]
    return feature is None or has_feature(principal.plan, feature)


def validate(definition: ReportDefinition) -> None:
    """422 report_invalid with the offending parts in fields, e.g. "columns:owner", "filters:0:op"."""
    types = {c.key: c for c in COLUMNS[definition.dataset]}
    problems = [f"columns:{c}" for c in definition.columns if c not in types]
    if len(set(definition.columns)) != len(definition.columns):
        problems.append("columns:duplicate")
    for i, item in enumerate(definition.filters):
        column = types.get(item.column)
        if column is None:
            problems.append(f"filters:{i}:column")
        elif item.op not in OPS[column.type]:
            problems.append(f"filters:{i}:op")
        elif _parse(column, item.value) is None:
            problems.append(f"filters:{i}:value")
    for name, key in (("groupBy", definition.group_by), ("sortBy", definition.sort_by)):
        if key is not None and key not in types:
            problems.append(f"{name}:{key}")
    if problems:
        raise ApiError(422, "report_invalid", fields=problems)


def _parse(column: ColumnInfo, value: str) -> Any:
    text = value.strip()
    try:
        if column.type == "date":
            return date.fromisoformat(text).isoformat()
        if column.type == "number":
            return float(text)
        if column.type == "bool":
            return {"true": True, "false": False}[text.lower()]
    except (ValueError, KeyError):
        return None
    if column.type == "enum" and text not in column.options:
        return None
    return text or None


def _keep(row: Row, column: ColumnInfo, op: str, wanted: Any) -> bool:
    cell = row.get(column.key)
    if op == "eq":
        return bool(str(cell or "").casefold() == str(wanted).casefold() if column.type == "text" else cell == wanted)
    if op == "ne":
        return bool(cell != wanted)
    if op == "contains":
        return str(wanted).casefold() in str(cell or "").casefold()
    if op == "is":
        return cell is wanted
    if cell is None:
        return False
    if op == "before":
        return str(cell) < str(wanted)
    if op == "after":
        return str(cell) > str(wanted)
    if op == "min":
        return float(cell) >= float(wanted)
    return float(cell) <= float(wanted)  # max


def _sort_key(value: Cell) -> tuple[int, float, str]:
    """Numbers and booleans by value, everything else as text; mixed types never compare."""
    if isinstance(value, bool | int | float):
        return (0, float(value), "")
    return (1, 0.0, str(value).casefold())


async def _rows(
    session: AsyncSession, principal: Principal, scope: Scope, definition: ReportDefinition, today: date
) -> list[Row]:
    if not _available(principal, definition.dataset):
        raise ApiError(402, "plan_required")
    validate(definition)
    types = {c.key: c for c in COLUMNS[definition.dataset]}
    rows = await LOADERS[definition.dataset](session, scope, today)
    for item in definition.filters:
        column = types[item.column]
        wanted = _parse(column, item.value)
        rows = [row for row in rows if _keep(row, column, item.op, wanted)]
    if definition.sort_by:
        key = definition.sort_by
        present = sorted(
            (r for r in rows if r.get(key) is not None), key=lambda r: _sort_key(r[key]), reverse=definition.sort_desc
        )
        rows = present + [r for r in rows if r.get(key) is None]  # empty cells last either way
    return rows


async def run(
    session: AsyncSession, principal: Principal, scope: Scope, definition: ReportDefinition, today: date
) -> ReportResult:
    rows = await _rows(session, principal, scope, definition, today)
    groups = None
    if definition.group_by:
        counts = Counter(row.get(definition.group_by) for row in rows)
        groups = [GroupCount(value=value, count=count) for value, count in counts.most_common()]
    return ReportResult(
        dataset=definition.dataset,
        columns=definition.columns,
        rows=[[row.get(c) for c in definition.columns] for row in rows[:MAX_ROWS]],
        total=len(rows),
        truncated=len(rows) > MAX_ROWS,
        groups=groups,
    )


async def export(
    session: AsyncSession, principal: Principal, scope: Scope, definition: ReportDefinition, today: date
) -> str:
    rows = (await _rows(session, principal, scope, definition, today))[:MAX_EXPORT_ROWS]
    await audit.record(
        session,
        "dataExported",
        university_id=principal.university_id,
        actor_id=principal.user_id,
        actor_label=principal.name,
        target_type="dataset",
        target_id=f"report:{definition.dataset}",
        details={"dataset": f"report:{definition.dataset}", "rows": len(rows), "columns": len(definition.columns)},
    )
    return to_csv(
        definition.columns, [["" if row.get(c) is None else row.get(c) for c in definition.columns] for row in rows]
    )


# Saved reports: shared within the university; the author or the Administer right changes or removes one.


def _out(report: SavedReport, principal: Principal) -> SavedReportOut:
    return SavedReportOut(
        id=str(report.id),
        name=report.name,
        definition=ReportDefinition.model_validate(report.definition),
        created_by=report.created_by_label,
        created_by_id=str(report.created_by) if report.created_by else None,
        created_at=report.created_at,
        updated_at=report.updated_at,
        can_change=report.created_by == principal.user_id or has_right(principal.role, Right.ADMINISTER),
    )


async def list_saved(session: AsyncSession, principal: Principal) -> list[SavedReportOut]:
    reports = (await session.execute(select(SavedReport).order_by(SavedReport.name))).scalars()
    return [_out(r, principal) for r in reports]


async def _changeable(session: AsyncSession, principal: Principal, report_id: uuid.UUID) -> SavedReport:
    report = await session.get(SavedReport, report_id)
    if report is None:
        raise ApiError(404, "report_not_found")
    if report.created_by != principal.user_id and not has_right(principal.role, Right.ADMINISTER):
        raise ApiError(403, "forbidden")
    return report


async def _audit(session: AsyncSession, principal: Principal, action: Any, report: SavedReport) -> None:
    await audit.record(
        session,
        action,
        university_id=principal.university_id,
        actor_id=principal.user_id,
        actor_label=principal.name,
        target_type="savedReport",
        target_id=str(report.id),
        details={"dataset": report.dataset, "columns": len(report.definition.get("columns", []))},
    )


async def save(
    session: AsyncSession, principal: Principal, body: SavedReportIn, now: datetime, report_id: uuid.UUID | None = None
) -> SavedReportOut:
    validate(body.definition)
    definition = body.definition.model_dump(by_alias=True)
    if report_id is None:
        report = SavedReport(
            university_id=principal.university_id,
            name=body.name.strip(),
            dataset=body.definition.dataset,
            definition=definition,
            created_by=principal.user_id,
            created_by_label=principal.name,
            updated_at=now,
        )
        session.add(report)
    else:
        report = await _changeable(session, principal, report_id)
        report.name, report.dataset, report.definition, report.updated_at = (
            body.name.strip(),
            body.definition.dataset,
            definition,
            now,
        )
    try:
        await session.flush()
    except IntegrityError:
        raise ApiError(409, "report_name_taken") from None
    await session.refresh(report)
    await _audit(session, principal, "reportSaved", report)
    return _out(report, principal)


async def delete(session: AsyncSession, principal: Principal, report_id: uuid.UUID) -> None:
    report = await _changeable(session, principal, report_id)
    await _audit(session, principal, "reportDeleted", report)
    await session.delete(report)
