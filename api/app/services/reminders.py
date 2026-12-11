"""Evidence expiry reminders by email (phase 6; notification setting "Remind me 30 days before evidence expires").

Run daily by the operator timer (deploy/vm/scripts/reminders.sh): for each university, the documents that expire
within the window and have not had a reminder for that expiry date. Each active uploader gets one email listing
their documents, and each document is marked with the date it was reminded for. Runs as eqms_app, one tenant
session per university, so row-level security applies throughout. Logs and the return value hold counts only.
"""

import uuid
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy import select, text

from app.adapters.notifier import Notifier, deliver
from app.db.session import system_session, tenant_session
from app.models import CorrectiveAction, Document, Finding, User
from app.services import emails, preferences


@dataclass
class ReminderRun:
    universities: int = 0
    documents: int = 0
    emails: int = 0
    skipped: int = 0  # due, but the uploader is gone or suspended
    opted_out: int = 0  # due, but the uploader switched evidence expiry emails off (phase 11)
    per_user: dict[uuid.UUID, int] = field(default_factory=dict)


async def send_expiry_reminders(notifier: Notifier, today: date, days: int, public_url: str) -> ReminderRun:
    run = ReminderRun()
    async with system_session() as session:
        universities = [row[0] for row in await session.execute(text("SELECT id FROM universities"))]
    for university_id in universities:
        run.universities += 1
        async with tenant_session(university_id) as session:
            rows = await session.execute(
                select(Document, User)
                .outerjoin(User, User.id == Document.created_by)
                .where(
                    Document.expires_on.is_not(None),
                    Document.expires_on >= today,
                    Document.expires_on <= today + timedelta(days=days),
                    Document.expiry_reminded_for.is_distinct_from(Document.expires_on),
                )
                .order_by(Document.expires_on, Document.code)
            )
            users: dict[uuid.UUID, User] = {}
            due: dict[uuid.UUID, list[Document]] = {}
            for document, user in rows:
                # Marked either way, so a document without a reachable uploader is not retried every day.
                document.expiry_reminded_for = document.expires_on
                run.documents += 1
                if user is None or user.status != "active":
                    run.skipped += 1
                    continue
                if not preferences.of(user).evidence_expiry:
                    run.opted_out += 1
                    continue
                users[user.id] = user
                due.setdefault(user.id, []).append(document)
            for user_id, documents in due.items():
                items = [(d.code, d.title, d.expires_on.isoformat()) for d in documents if d.expires_on]
                deliver(notifier, emails.expiry_reminder(users[user_id].email, items, f"{public_url}/evidence"))
                run.emails += 1
                run.per_user[user_id] = len(items)
    return run


ACTION_DAYS = 7


async def send_action_reminders(
    notifier: Notifier, today: date, public_url: str, days: int = ACTION_DAYS
) -> ReminderRun:
    """Phase 11, daily: each corrective action with an owner account, not done, due within `days` or overdue, and not
    yet reminded for its due date. The owner gets one email listing theirs, unless they switched "actions due" off
    (the `auditDue` preference) or are not active. Each action is marked with the due date it was reminded for,
    so changing the due date reminds again. Runs as eqms_app per university (row-level security); counts only."""
    run = ReminderRun()
    async with system_session() as session:
        universities = [row[0] for row in await session.execute(text("SELECT id FROM universities"))]
    for university_id in universities:
        run.universities += 1
        async with tenant_session(university_id) as session:
            rows = await session.execute(
                select(CorrectiveAction, Finding.code, User)
                .join(Finding, Finding.id == CorrectiveAction.finding_id)
                .outerjoin(User, User.id == CorrectiveAction.owner_id)
                .where(
                    CorrectiveAction.owner_id.is_not(None),
                    CorrectiveAction.status != "done",
                    Finding.status != "closed",
                    CorrectiveAction.due_on <= today + timedelta(days=days),
                    CorrectiveAction.reminded_for.is_distinct_from(CorrectiveAction.due_on),
                )
                .order_by(CorrectiveAction.due_on, Finding.code)
            )
            owners: dict[uuid.UUID, User] = {}
            due: dict[uuid.UUID, list[tuple[str, str, str]]] = {}
            for action, finding_code, owner in rows:
                action.reminded_for = action.due_on
                run.documents += 1
                if owner is None or owner.status != "active":
                    run.skipped += 1
                    continue
                if not preferences.of(owner).audit_due:
                    run.opted_out += 1
                    continue
                owners[owner.id] = owner
                due.setdefault(owner.id, []).append((finding_code, action.title, action.due_on.isoformat()))
            for owner_id, items in due.items():
                deliver(notifier, emails.action_reminder(owners[owner_id].email, items, f"{public_url}/audits"))
                run.emails += 1
                run.per_user[owner_id] = len(items)
    return run
