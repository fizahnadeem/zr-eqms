"""Mock reviewer (ACC-4, phase 11). Rule-based: each question points at a weakness the records show, so a team can
fix it before the real visit. No AI and nothing stored; computed per request from the same state as the standards
screen (criterion_states), the evidence links and their expiry, and the self-study sections."""

import uuid
from datetime import date

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SelfStudySection
from app.schemas.mock_review import CriterionReview, MockReviewOut, ReviewQuestion, Rule, Severity
from app.services.evaluation import criterion_states
from app.services.frameworks import get_framework

SEVERITY: dict[Rule, Severity] = {
    "notMet": "major",
    "noEvidence": "major",
    "partlyMet": "minor",
    "expiredEvidence": "minor",
    "noNarrative": "minor",
    "undecided": "observation",
    "narrativeDraft": "observation",
    "narrativeUncited": "observation",
    "verdictWaiting": "observation",
    "newEvidence": "observation",
}
RANK: dict[Severity, int] = {"major": 0, "minor": 1, "observation": 2}
STATUS_RULE: dict[str, Rule] = {"missing": "notMet", "partial": "partlyMet", "unclear": "undecided"}


async def _expired(session: AsyncSession, ids: list[uuid.UUID], today: date) -> dict[uuid.UUID, list[str]]:
    rows = await session.execute(
        text(
            "SELECT l.criterion_id, d.code FROM evidence_links l JOIN documents d ON d.id = l.document_id "
            "WHERE l.criterion_id = ANY(:ids) AND l.status = 'accepted' AND d.expires_on < :today ORDER BY d.code"
        ),
        {"ids": ids, "today": today},
    )
    expired: dict[uuid.UUID, list[str]] = {}
    for criterion_id, code in rows:
        expired.setdefault(criterion_id, []).append(code)
    return expired


async def review(session: AsyncSession, framework_id: uuid.UUID, today: date) -> MockReviewOut:
    framework = await get_framework(session, framework_id)
    ids = [c.id for c in framework.criteria]
    states = await criterion_states(session, ids)
    expired = await _expired(session, ids, today) if ids else {}
    sections = {
        s.criterion_id: s
        for s in (
            await session.execute(select(SelfStudySection).where(SelfStudySection.criterion_id.in_(ids)))
        ).scalars()
    }
    findings: list[CriterionReview] = []
    for criterion in framework.criteria:
        state = states[criterion.id]
        rules: list[tuple[Rule, list[str]]] = []
        if state.status in STATUS_RULE:
            rules.append((STATUS_RULE[state.status], []))
        if not state.evidence_ids:
            rules.append(("noEvidence", []))
        if criterion.id in expired:
            rules.append(("expiredEvidence", expired[criterion.id]))
        section = sections.get(criterion.id)
        if section is None or not section.content.strip():
            rules.append(("noNarrative", []))
        else:
            if section.status != "approved":
                rules.append(("narrativeDraft", []))
            if not section.citations:
                rules.append(("narrativeUncited", []))
        if state.awaiting_review:
            rules.append(("verdictWaiting", []))
        if state.new_evidence:
            rules.append(("newEvidence", []))
        questions = [ReviewQuestion(rule=rule, severity=SEVERITY[rule], codes=codes) for rule, codes in rules]
        if questions:
            questions.sort(key=lambda q: RANK[q.severity])
            findings.append(
                CriterionReview(
                    criterion_id=str(criterion.id),
                    code=criterion.code,
                    standard=criterion.standard,
                    title=criterion.title,
                    severity=questions[0].severity,
                    questions=questions,
                )
            )
    findings.sort(key=lambda f: (RANK[f.severity], f.code))
    count = {s: sum(1 for f in findings if f.severity == s) for s in RANK}
    return MockReviewOut(
        framework_id=str(framework.id),
        criteria=len(ids),
        major=count["major"],
        minor=count["minor"],
        observation=count["observation"],
        ready=count["major"] == 0,
        findings=findings,
    )
