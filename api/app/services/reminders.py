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
from app.models import Document, User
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
