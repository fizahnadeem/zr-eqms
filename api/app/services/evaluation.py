"""Criterion status, AI verdicts and human reviews (ACC-2, AI-2, AI-3). Runs in tenant_session(): row-level
security keeps every query inside the caller's university.

A criterion's status is the final status of its latest review, and "unclear" until a person has decided: an AI
verdict alone never counts (rule 3.2.8).
"""

import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import Chunk, Criterion, CriterionReview, Document, Job, LlmUsage, Verdict
from app.schemas.evaluation import (
    CriterionDetail,
    EvaluateOut,
    EvaluationState,
    FrameworkRef,
    ReviewIn,
    ReviewOut,
    UsageOut,
    UsageRow,
    VerdictOut,
)
from app.schemas.frameworks import CriterionOut
from app.services import audit

EVALUATE_JOB = "evaluate_criterion"


@dataclass
class CriterionState:
    status: str = "unclear"
    evidence_ids: list[str] = field(default_factory=list)
    awaiting_review: bool = False
    evaluating: bool = False
    new_evidence: bool = False  # phase 11: accepted evidence added or updated since the latest AI evaluation


async def criterion_states(session: AsyncSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, CriterionState]:
    states = {criterion_id: CriterionState() for criterion_id in ids}
    if not ids:
        return states
    params = {"ids": ids, "keys": [str(i) for i in ids]}
    reviews = await session.execute(
        text(
            "SELECT DISTINCT ON (criterion_id) criterion_id, final_status, created_at FROM criterion_reviews "
            "WHERE criterion_id = ANY(:ids) ORDER BY criterion_id, created_at DESC"
        ),
        params,
    )
    reviewed: dict[uuid.UUID, datetime] = {}
    for criterion_id, final_status, created_at in reviews:
        states[criterion_id].status = final_status
        reviewed[criterion_id] = created_at
    verdicts = await session.execute(
        text("SELECT criterion_id, max(created_at) FROM verdicts WHERE criterion_id = ANY(:ids) GROUP BY criterion_id"),
        params,
    )
    evaluated: dict[uuid.UUID, datetime] = {}
    for criterion_id, latest in verdicts:
        states[criterion_id].awaiting_review = criterion_id not in reviewed or reviewed[criterion_id] < latest
        evaluated[criterion_id] = latest
    # Phase 11: an accepted link decided after the latest verdict, or a new version of a linked document that became
    # ready after it. Only for criteria evaluated before; nothing is evaluated automatically.
    if evaluated:
        fresh = await session.execute(
            text(
                """
                SELECT DISTINCT l.criterion_id FROM evidence_links l
                JOIN (SELECT criterion_id, max(created_at) AS at FROM verdicts WHERE criterion_id = ANY(:ids)
                      GROUP BY criterion_id) v ON v.criterion_id = l.criterion_id
                WHERE l.status = 'accepted' AND (
                  COALESCE(l.decided_at, l.created_at) > v.at
                  OR EXISTS (SELECT 1 FROM document_versions dv WHERE dv.document_id = l.document_id
                             AND dv.status = 'ready' AND dv.processed_at > v.at)
                )
                """
            ),
            params,
        )
        for (criterion_id,) in fresh:
            states[criterion_id].new_evidence = True
    links = await session.execute(
        text(
            "SELECT l.criterion_id, d.code FROM evidence_links l JOIN documents d ON d.id = l.document_id "
            "WHERE l.criterion_id = ANY(:ids) AND l.status = 'accepted' ORDER BY d.code"
        ),
        params,
    )
    for criterion_id, code in links:
        states[criterion_id].evidence_ids.append(code)
    running = await session.execute(
        text(
            "SELECT DISTINCT payload->>'criterion_id' FROM jobs WHERE kind = :kind "
            "AND status IN ('queued', 'running') AND payload->>'criterion_id' = ANY(:keys)"
        ),
        {**params, "kind": EVALUATE_JOB},
    )
    for (key,) in running:
        states[uuid.UUID(key)].evaluating = True
    return states


def criterion_out(criterion: Criterion, state: CriterionState) -> CriterionOut:
    return CriterionOut(
        id=str(criterion.id),
        code=criterion.code,
        standard=criterion.standard,
        title=criterion.title,
        weight=criterion.weight,
        new_evidence=state.new_evidence,
        status=state.status,
        evidence_ids=state.evidence_ids,
        awaiting_review=state.awaiting_review,
        evaluating=state.evaluating,
    )


async def get_criterion(session: AsyncSession, criterion_id: uuid.UUID) -> Criterion:
    criterion = await session.get(Criterion, criterion_id, options=[joinedload(Criterion.framework)])
    if criterion is None:
        raise ApiError(404, "criterion_not_found")
    return criterion


async def _verdict_out(session: AsyncSession, verdict: Verdict) -> VerdictOut:
    document = await session.get(Document, verdict.document_id) if verdict.document_id else None
    chunk = await session.get(Chunk, verdict.chunk_id) if verdict.chunk_id else None
    return VerdictOut(
        id=str(verdict.id),
        status=verdict.status,
        suggested_status=verdict.suggested_status,
        verified=verdict.verified,
        quote=verdict.quote,
        rationale=verdict.rationale,
        confidence=float(verdict.confidence),
        evidence_id=document.code if document else None,
        evidence_title=document.title if document else None,
        page=verdict.page,
        source_text=chunk.text if chunk else None,
        passages=verdict.passages,
        provider=verdict.provider,
        model=verdict.model,
        flags=list(verdict.flags or []),
        chunks_embedded=verdict.chunks_embedded or 0,
        chunks_pending=verdict.chunks_pending or 0,
        created_at=verdict.created_at,
    )


def _review_out(review: CriterionReview) -> ReviewOut:
    return ReviewOut(
        id=str(review.id),
        decision=review.decision,
        final_status=review.final_status,
        ai_status=review.ai_status,
        note=review.note,
        reviewer=review.reviewer_label,
        reviewer_role=review.reviewer_role,
        verdict_id=str(review.verdict_id) if review.verdict_id else None,
        at=review.created_at,
    )


async def _latest_verdict(session: AsyncSession, criterion_id: uuid.UUID) -> Verdict | None:
    row = await session.execute(
        select(Verdict).where(Verdict.criterion_id == criterion_id).order_by(Verdict.created_at.desc()).limit(1)
    )
    return row.scalar_one_or_none()


async def _evaluation_state(session: AsyncSession, criterion_id: uuid.UUID, verdict: Verdict | None) -> EvaluationState:
    row = await session.execute(
        select(Job.status, Job.error_code, Job.created_at)
        .where(Job.kind == EVALUATE_JOB, Job.payload["criterion_id"].astext == str(criterion_id))
        .order_by(Job.created_at.desc())
        .limit(1)
    )
    job = row.one_or_none()
    if job is None:
        return EvaluationState(status="idle")
    status, error_code, created_at = job
    if status in ("queued", "running"):
        return EvaluationState(status=status)
    if status == "failed" and (verdict is None or verdict.created_at < created_at):
        return EvaluationState(status="failed", error_code=error_code)
    return EvaluationState(status="idle")


async def detail(session: AsyncSession, criterion_id: uuid.UUID) -> CriterionDetail:
    criterion = await get_criterion(session, criterion_id)
    state = (await criterion_states(session, [criterion.id]))[criterion.id]
    verdict = await _latest_verdict(session, criterion.id)
    reviews = await session.execute(
        select(CriterionReview)
        .where(CriterionReview.criterion_id == criterion.id)
        .order_by(CriterionReview.created_at.desc())
    )
    framework = criterion.framework
    return CriterionDetail(
        criterion=criterion_out(criterion, state),
        framework=FrameworkRef(
            id=str(framework.id), name=framework.name, body=framework.body, version=framework.version
        ),
        verdict=await _verdict_out(session, verdict) if verdict else None,
        reviews=[_review_out(review) for review in reviews.scalars()],
        evaluation=await _evaluation_state(session, criterion.id, verdict),
    )


async def queue_evaluation(
    session: AsyncSession, actor: Principal, criteria: list[Criterion], target: str
) -> EvaluateOut:
    """One job per criterion, identifiers only; a criterion already queued or running is skipped."""
    states = await criterion_states(session, [criterion.id for criterion in criteria])
    pending = [criterion for criterion in criteria if not states[criterion.id].evaluating]
    for criterion in pending:
        session.add(
            Job(university_id=actor.university_id, kind=EVALUATE_JOB, payload={"criterion_id": str(criterion.id)})
        )
    await session.flush()
    if pending:
        await audit.record(
            session,
            "evaluationRequested",
            university_id=actor.university_id,
            actor_id=actor.user_id,
            actor_label=actor.name,
            target_type="criterion" if len(criteria) == 1 else "framework",
            target_id=target,
            details={"criteria": len(pending)},
        )
    return EvaluateOut(queued=len(pending), already_running=len(criteria) - len(pending))


async def review(session: AsyncSession, actor: Principal, criterion_id: uuid.UUID, body: ReviewIn) -> CriterionDetail:
    criterion = await get_criterion(session, criterion_id)
    verdict = await _latest_verdict(session, criterion.id)
    if body.decision in ("accepted", "rejected") and verdict is None:
        raise ApiError(409, "no_verdict")
    if verdict is not None and body.verdict_id is not None and body.verdict_id != verdict.id:
        raise ApiError(409, "verdict_outdated")
    current = (await criterion_states(session, [criterion.id]))[criterion.id].status
    if body.decision == "accepted":
        assert verdict is not None
        final_status = verdict.status
    elif body.decision == "changed":
        assert body.final_status is not None
        final_status = body.final_status
    else:
        final_status = current
    session.add(
        CriterionReview(
            university_id=actor.university_id,
            criterion_id=criterion.id,
            verdict_id=verdict.id if verdict else None,
            decision=body.decision,
            final_status=final_status,
            ai_status=verdict.status if verdict else None,
            note=body.note.strip(),
            reviewer_id=actor.user_id,
            reviewer_label=actor.name,
            reviewer_role=actor.role.value,
        )
    )
    await session.flush()
    # Identifiers and statuses only; the note and the quote stay out of the audit log.
    await audit.record(
        session,
        "verdictReviewed",
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type="criterion",
        target_id=f"{criterion.framework.name} {criterion.framework.version} {criterion.code}"[:120],
        details={
            "decision": body.decision,
            "finalStatus": final_status,
            "aiStatus": verdict.status if verdict else None,
            "verified": verdict.verified if verdict else None,
        },
    )
    return await detail(session, criterion.id)


async def usage(session: AsyncSession, today: date, days: int = 30) -> UsageOut:
    since = today - timedelta(days=days)
    rows = await session.execute(
        select(
            LlmUsage.task,
            LlmUsage.provider,
            LlmUsage.model,
            func.count(),
            func.count().filter(LlmUsage.success.is_(False)),
            func.coalesce(func.sum(LlmUsage.input_tokens), 0),
            func.coalesce(func.sum(LlmUsage.output_tokens), 0),
            func.coalesce(func.avg(LlmUsage.latency_ms), 0),
        )
        .where(LlmUsage.created_at >= since)
        .group_by(LlmUsage.task, LlmUsage.provider, LlmUsage.model)
        .order_by(LlmUsage.task, LlmUsage.model)
    )
    return UsageOut(
        since=since,
        rows=[
            UsageRow(
                task=task,
                provider=provider,
                model=model,
                calls=calls,
                failures=failures,
                input_tokens=int(input_tokens),
                output_tokens=int(output_tokens),
                average_latency_ms=round(float(latency)),
            )
            for task, provider, model, calls, failures, input_tokens, output_tokens, latency in rows
        ],
    )
