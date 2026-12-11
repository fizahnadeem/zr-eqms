"""Dashboard aggregates (phase 11, slice 4): readiness per framework, PLO attainment by term and by programme, and
upcoming dates. Read-only and computed per request, within the caller's university (row-level security) and, for
programme-level data, their scope. Cards for modules outside the plan come back empty."""

import uuid
from collections import defaultdict
from datetime import date, timedelta
from fractions import Fraction

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.plans import Feature, has_feature
from app.core.principal import Principal
from app.models import CorrectiveAction, Document, QualityAudit, Survey
from app.schemas.dashboard import (
    DashboardOut,
    Deadline,
    FrameworkReadiness,
    ProgramAttainment,
    StandardReadiness,
    TermAttainment,
)
from app.schemas.frameworks import CriterionOut
from app.services import attainment, frameworks, outcomes
from app.services.scope import Scope

CREDIT = {"met": Fraction(1), "partial": Fraction(1, 2), "missing": Fraction(0), "unclear": Fraction(0)}
PLO_TARGET = 70  # the dashboard's reference line, as frontend/lib/constants.ts
HORIZON_DAYS = 90
MAX_DEADLINES = 12


def score(criteria: list[CriterionOut]) -> int:
    weight = sum(c.weight for c in criteria)
    if weight == 0:
        return 0
    return round(sum(c.weight * CREDIT[c.status] for c in criteria) / weight * 100)


async def _readiness(session: AsyncSession) -> list[FrameworkReadiness]:
    result: list[FrameworkReadiness] = []
    for framework in await frameworks.list_frameworks(session):
        groups: dict[str, list[CriterionOut]] = defaultdict(list)
        for criterion in framework.criteria:
            groups[criterion.standard].append(criterion)
        result.append(
            FrameworkReadiness(
                framework_id=framework.id,
                name=framework.name,
                version=framework.version,
                score=score(framework.criteria),
                met=sum(c.status == "met" for c in framework.criteria),
                total=len(framework.criteria),
                awaiting_review=sum(c.awaiting_review for c in framework.criteria),
                standards=[
                    StandardReadiness(
                        standard=standard,
                        score=score(items),
                        met=sum(c.status == "met" for c in items),
                        total=len(items),
                    )
                    for standard, items in groups.items()
                ],
            )
        )
    return result


async def _outcomes(session: AsyncSession, scope: Scope) -> tuple[list[TermAttainment], list[ProgramAttainment]]:
    programs: list[ProgramAttainment] = []
    by_term: dict[str, list[float]] = {}
    starts: dict[str, date | None] = {}
    for summary in await outcomes.list_programs(session):
        if not scope.sees_program(uuid.UUID(summary.id)):
            continue
        detail = await outcomes.program_detail(session, uuid.UUID(summary.id))
        values = [Fraction(str(p.attainment)) for p in detail.plos if p.attainment is not None]
        programs.append(
            ProgramAttainment(
                program_id=detail.id,
                code=detail.code,
                name=detail.name,
                attainment=attainment.rounded(attainment.mean(values)),
                plos_attained=sum(bool(p.attained) for p in detail.plos),
                plos=len(detail.plos),
            )
        )
        for point in detail.trend:
            by_term.setdefault(point.term, []).append(point.attainment)
            starts.setdefault(point.term, point.starts_on)
    # Dated terms by start date (phase 11), then the rest in the order programmes list them.
    terms = sorted(by_term, key=lambda term: (starts[term] is None, starts[term] or date.min))
    trend = [
        TermAttainment(
            term=term, attainment=round(sum(by_term[term]) / len(by_term[term]), 1), programs=len(by_term[term])
        )
        for term in terms
    ]
    return trend, programs


async def _deadlines(session: AsyncSession, today: date, quality: bool) -> list[Deadline]:
    until = today + timedelta(days=HORIZON_DAYS)
    items: list[Deadline] = []
    documents = await session.execute(
        select(Document.code, Document.title, Document.expires_on).where(
            Document.expires_on.is_not(None), Document.expires_on >= today, Document.expires_on <= until
        )
    )
    for code, title, expires_on in documents:
        items.append(Deadline(date=expires_on, kind="expiry", title=f"{code} · {title}", href=f"/evidence?id={code}"))
    if quality:
        audits = await session.execute(
            select(QualityAudit.title, QualityAudit.kind, QualityAudit.planned_on).where(
                QualityAudit.status != "completed", QualityAudit.planned_on >= today, QualityAudit.planned_on <= until
            )
        )
        for title, kind, planned_on in audits:
            items.append(
                Deadline(
                    date=planned_on,
                    kind="visit" if kind == "external" else "audit",
                    title=title,
                    href="/audits",
                )
            )
        actions = await session.execute(
            select(CorrectiveAction.finding_id, CorrectiveAction.title, CorrectiveAction.due_on).where(
                CorrectiveAction.status != "done", CorrectiveAction.due_on >= today, CorrectiveAction.due_on <= until
            )
        )
        for finding_id, title, due_on in actions:
            items.append(Deadline(date=due_on, kind="action", title=title, href=f"/audits?finding={finding_id}"))
        surveys = await session.execute(
            select(Survey.title, Survey.closes_on).where(
                Survey.status == "open",
                Survey.closes_on.is_not(None),
                Survey.closes_on >= today,
                Survey.closes_on <= until,
            )
        )
        for titles, survey_closes in surveys:
            label = titles.get("en") or next(iter(titles.values()), "")
            items.append(Deadline(date=survey_closes, kind="survey", title=label, href="/surveys"))
    items.sort(key=lambda item: (item.date, item.kind, item.title))
    return items[:MAX_DEADLINES]


async def dashboard(session: AsyncSession, principal: Principal, scope: Scope, today: date) -> DashboardOut:
    trend: list[TermAttainment] = []
    programs: list[ProgramAttainment] = []
    if has_feature(principal.plan, Feature.OUTCOMES):
        trend, programs = await _outcomes(session, scope)
    return DashboardOut(
        readiness=await _readiness(session),
        trend=trend,
        target=PLO_TARGET,
        programs=programs,
        deadlines=await _deadlines(session, today, has_feature(principal.plan, Feature.QUALITY)),
    )
