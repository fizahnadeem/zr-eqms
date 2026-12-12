"""Notifications for the top bar's bell, computed on request from the university's records and stored nowhere.

What a person sees follows what they may do and what the plan includes:
- evidence expiring within EVIDENCE_EXPIRY_WINDOW_DAYS, or expired: everyone
- AI tag suggestions waiting for a decision (a count): the Edit right, which decides them
- corrective actions not done and past due: plans with quality operations
- governance (plans with GOVERNANCE_FEATURE): meeting actions not done and past due (External Reviewers only from
  approved minutes); policies whose review is due or overdue (the Edit right, which drafts the next version);
  workflow steps waiting for the person's role (phase 11, slice 9), except on chains they started

Which items were read is remembered in the browser, by id; an id changes when what it is about changes (a new
expiry date, a new due date), so the item shows again.
"""

from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Right, has_right
from app.core.plans import Feature, has_feature, has_governance
from app.core.principal import Principal
from app.core.windows import EVIDENCE_EXPIRY_WINDOW_DAYS
from app.models import CorrectiveAction, Document, EvidenceLink, Finding
from app.schemas.notifications import NotificationOut
from app.services import governance, workflows

LIMIT = 20  # per kind; the bell is a pointer to the modules, not a list of everything


async def _evidence(session: AsyncSession, today: date) -> list[NotificationOut]:
    rows = await session.execute(
        select(Document.code, Document.title, Document.expires_on)
        .where(
            Document.expires_on.is_not(None),
            Document.expires_on <= today + timedelta(days=EVIDENCE_EXPIRY_WINDOW_DAYS),
        )
        .order_by(Document.expires_on, Document.code)
        .limit(LIMIT)
    )
    items = []
    for code, title, expires_on in rows.all():
        if expires_on is None:  # excluded by the query; narrows the type
            continue
        kind = "evidenceExpired" if expires_on < today else "evidenceExpiring"
        items.append(
            NotificationOut(id=f"{kind}:{code}:{expires_on}", kind=kind, code=code, title=title, date=expires_on)
        )
    return items


async def _tags(session: AsyncSession) -> list[NotificationOut]:
    count = await session.scalar(
        select(func.count()).select_from(EvidenceLink).where(EvidenceLink.status == "suggested")
    )
    return [NotificationOut(id=f"tagsPending:{count}", kind="tagsPending", count=count)] if count else []


async def _actions(session: AsyncSession, today: date) -> list[NotificationOut]:
    rows = await session.execute(
        select(CorrectiveAction.id, CorrectiveAction.title, CorrectiveAction.due_on, Finding.code, Finding.id)
        .join(Finding, Finding.id == CorrectiveAction.finding_id)
        .where(CorrectiveAction.status != "done", CorrectiveAction.due_on < today)
        .order_by(CorrectiveAction.due_on, Finding.code)
        .limit(LIMIT)
    )
    return [
        NotificationOut(
            id=f"actionOverdue:{action_id}:{due_on}",
            kind="actionOverdue",
            code=code,
            title=title,
            date=due_on,
            target=str(finding_id),
        )
        for action_id, title, due_on, code, finding_id in rows.all()
    ]


async def _meeting_actions(session: AsyncSession, principal: Principal, today: date) -> list[NotificationOut]:
    actions = await governance.list_actions(session, principal, today, overdue=True)
    return [
        NotificationOut(
            id=f"meetingActionOverdue:{a.id}:{a.due_on}",
            kind="meetingActionOverdue",
            code=a.committee_name,
            title=a.description,
            date=a.due_on,
        )
        for a in actions[:LIMIT]
    ]


async def _policies(session: AsyncSession, today: date) -> list[NotificationOut]:
    items = []
    for policy in await governance.list_policies(session, today):
        if policy.current is None or policy.review_state not in ("reviewDue", "overdue"):
            continue
        kind = "policyOverdue" if policy.review_state == "overdue" else "policyReviewDue"
        items.append(
            NotificationOut(
                id=f"{kind}:{policy.id}:{policy.current.review_due}",
                kind=kind,
                code=policy.code,
                title=policy.title,
                date=policy.current.review_due,
            )
        )
    return items[:LIMIT]


async def for_principal(session: AsyncSession, principal: Principal, today: date) -> list[NotificationOut]:
    items = await _evidence(session, today)
    if has_right(principal.role, Right.EDIT):
        items += await _tags(session)
    if has_feature(principal.plan, Feature.QUALITY):
        items += await _actions(session, today)
    if has_governance(principal.plan):
        items += await _meeting_actions(session, principal, today)
        if has_right(principal.role, Right.EDIT):
            items += await _policies(session, today)
        items += [
            NotificationOut(
                id=f"workflowWaiting:{run.id}:{run.current_step}",
                kind="workflowWaiting",
                code=run.code,
                title=run.title,
                target=run.id,
            )
            for run in (await workflows.waiting(session, principal))[:LIMIT]
        ]
    return items
