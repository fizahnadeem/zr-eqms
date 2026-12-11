"""Dashboard insights (phase 11). Signals computed per request from the live modules, within the caller's university
(row-level security), scope and plan; nothing stored. Each signal carries a count and the codes of the records it
came from, so every line on the card points at something a person can open. The AI digest is written from these
signals only (worker kind "digest"), and is withheld if it uses a number that is not in them."""

import uuid
from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.plans import Feature, has_feature, has_governance
from app.core.principal import Principal
from app.models import CorrectiveAction, Document, Finding, Kpi, KpiValue, Policy, PolicyVersion, QualityAudit, Risk
from app.schemas.insights import InsightKind, InsightOut, Severity
from app.services import frameworks, outcomes
from app.services.governance import review_state
from app.services.kpis import on_target
from app.services.scope import Scope

MAX_CODES = 5
EXPIRY_WINDOW_DAYS = 30
VISIT_WINDOW_DAYS = 30
HIGH_RISK_SCORE = 15  # the critical band of the risk register (15-25)
ORDER: dict[Severity, int] = {"high": 0, "medium": 1, "low": 2}


def _insight(
    kind: InsightKind, severity: Severity, codes: list[str], href: str, count: int | None = None
) -> InsightOut:
    return InsightOut(
        kind=kind, severity=severity, count=len(codes) if count is None else count, codes=codes[:MAX_CODES], href=href
    )


async def _evidence(session: AsyncSession, today: date) -> list[InsightOut]:
    rows = list(
        await session.execute(
            select(Document.code, Document.expires_on)
            .where(Document.expires_on.is_not(None), Document.expires_on <= today + timedelta(days=EXPIRY_WINDOW_DAYS))
            .order_by(Document.expires_on, Document.code)
        )
    )
    expired = [code for code, on in rows if on is not None and on < today]
    expiring = [code for code, on in rows if on is not None and on >= today]
    result = []
    if expired:
        result.append(_insight("evidenceExpired", "high", expired, "/evidence"))
    if expiring:
        result.append(_insight("evidenceExpiring", "medium", expiring, "/evidence"))
    return result


async def _criteria(session: AsyncSession) -> list[InsightOut]:
    missing: list[str] = []
    waiting: list[str] = []
    for framework in await frameworks.list_frameworks(session):
        for criterion in framework.criteria:
            if criterion.status in ("missing", "unclear"):
                missing.append(criterion.code)
            if criterion.awaiting_review:
                waiting.append(criterion.code)
    result = []
    if missing:
        result.append(_insight("criteriaMissing", "medium", missing, "/accreditation"))
    if waiting:
        result.append(_insight("criteriaAwaitingReview", "low", waiting, "/accreditation"))
    return result


async def _plos(session: AsyncSession, scope: Scope) -> list[InsightOut]:
    below: list[str] = []
    for summary in await outcomes.list_programs(session):
        if not scope.sees_program(uuid.UUID(summary.id)):
            continue
        detail = await outcomes.program_detail(session, uuid.UUID(summary.id))
        below += [f"{detail.code} {plo.code}" for plo in detail.plos if plo.attainment is not None and not plo.attained]
    return [_insight("plosBelowTarget", "medium", below, "/outcomes")] if below else []


async def _quality(session: AsyncSession, today: date) -> list[InsightOut]:
    result = []
    overdue = list(
        await session.execute(
            select(Finding.code)
            .join(CorrectiveAction, CorrectiveAction.finding_id == Finding.id)
            .where(CorrectiveAction.status != "done", CorrectiveAction.due_on < today)
            .order_by(CorrectiveAction.due_on)
        )
    )
    if overdue:
        codes = list(dict.fromkeys(code for (code,) in overdue))
        result.append(_insight("overdueActions", "high", codes, "/audits", count=len(overdue)))
    risks = list(
        await session.execute(
            select(Risk.code, Risk.likelihood * Risk.impact)
            .where(Risk.status != "closed", Risk.likelihood * Risk.impact >= HIGH_RISK_SCORE)
            .order_by((Risk.likelihood * Risk.impact).desc(), Risk.code)
        )
    )
    if risks:
        result.append(_insight("highRisks", "high", [code for code, _ in risks], "/audits?tab=risks"))
    values: dict[uuid.UUID, KpiValue] = {}
    for value in (await session.execute(select(KpiValue).order_by(KpiValue.position))).scalars():
        values[value.kpi_id] = value  # the last period wins
    kpis = (await session.execute(select(Kpi).where(Kpi.retired_at.is_(None)).order_by(Kpi.code))).scalars()
    off = [kpi.code for kpi in kpis if kpi.id in values and on_target(kpi, values[kpi.id].value) is False]
    if off:
        result.append(_insight("kpisOffTarget", "medium", off, "/kpis"))
    visits = list(
        await session.execute(
            select(QualityAudit.planned_on).where(
                QualityAudit.kind == "external",
                QualityAudit.status != "completed",
                QualityAudit.planned_on >= today,
                QualityAudit.planned_on <= today + timedelta(days=VISIT_WINDOW_DAYS),
            )
        )
    )
    if visits:
        days = min((on - today).days for (on,) in visits)
        result.append(_insight("visitSoon", "low", [], "/audits", count=days))
    return result


async def _policies(session: AsyncSession, today: date) -> list[InsightOut]:
    current: dict[uuid.UUID, PolicyVersion] = {}
    for version in (await session.execute(select(PolicyVersion).where(PolicyVersion.status == "approved"))).scalars():
        current[version.policy_id] = version
    by_code: dict[str, str] = defaultdict(str)
    for policy in (await session.execute(select(Policy).order_by(Policy.code))).scalars():
        by_code[policy.code] = review_state(current.get(policy.id), today)
    overdue = [code for code, state in by_code.items() if state == "overdue"]
    return [_insight("policiesOverdue", "medium", overdue, "/governance?tab=policies")] if overdue else []


async def insights(session: AsyncSession, principal: Principal, scope: Scope, today: date) -> list[InsightOut]:
    found = await _evidence(session, today) + await _criteria(session)
    if has_feature(principal.plan, Feature.OUTCOMES):
        found += await _plos(session, scope)
    if has_feature(principal.plan, Feature.QUALITY):
        found += await _quality(session, today)
    if has_governance(principal.plan):
        found += await _policies(session, today)
    return sorted(found, key=lambda item: ORDER[item.severity])  # stable: the order above within a severity


FACT_LABELS: dict[InsightKind, str] = {
    "overdueActions": "Corrective actions past their due date",
    "highRisks": "Open risks in the critical band (score 15 or more)",
    "evidenceExpired": "Evidence documents that have expired",
    "evidenceExpiring": "Evidence documents expiring within 30 days",
    "criteriaMissing": "Accreditation criteria with no evidence or an unclear status",
    "criteriaAwaitingReview": "AI verdicts waiting for a person's review",
    "plosBelowTarget": "Programme learning outcomes below target",
    "kpisOffTarget": "KPIs whose latest value misses the target",
    "policiesOverdue": "Policies past their review date",
    "visitSoon": "Days until the next external visit",
}


def facts(found: list[InsightOut]) -> str:
    """The signals as plain lines for the digest. Codes are listed so the model can name them, and every number the
    digest may use is here."""
    lines = []
    for item in found:
        codes = f" ({', '.join(item.codes)})" if item.codes else ""
        lines.append(f"{FACT_LABELS[item.kind]}: {item.count}{codes}. Severity: {item.severity}.")
    return "\n".join(lines)
