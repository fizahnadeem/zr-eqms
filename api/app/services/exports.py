"""CSV exports of users and the audit log (phase 11, slice 4). Administer right; each export is audited
(`dataExported`, with the dataset and the row count). Built per request and never stored.

Spreadsheet formula injection: a cell that starts with = + - @, a tab or a carriage return is run as a formula by
Excel and LibreOffice. Such cells get a leading apostrophe, so they open as text. Files start with a UTF-8 byte order
mark so Excel shows Arabic names correctly.
"""

import csv
import io
from collections.abc import Iterable, Sequence
from datetime import datetime
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.principal import Principal
from app.services import audit, users

Dataset = Literal["users", "audit-log"]
AUDIT_EXPORT_LIMIT = 50_000
_FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


def safe_cell(value: object) -> str:
    text = "" if value is None else str(value)
    return "'" + text if text.startswith(_FORMULA_START) else text


def to_csv(header: Sequence[str], rows: Iterable[Sequence[object]]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(header)
    for row in rows:
        writer.writerow([safe_cell(value) for value in row])
    return "﻿" + buffer.getvalue()


async def export(
    session: AsyncSession, actor: Principal, dataset: Dataset, now: datetime, where: users.AuditFilter | None = None
) -> tuple[str, int]:
    if dataset == "users":
        people = await users.list_users(session, now)
        header = ["name", "email", "role", "status", "last_active", "access_expires_on", "sso_linked"]
        rows: list[list[object]] = [
            [
                p.name,
                p.email,
                p.role.value,
                p.status,
                p.last_active.isoformat(),
                p.access_expires_on.isoformat() if p.access_expires_on else "",
                "yes" if p.sso_linked else "no",
            ]
            for p in people
        ]
    else:
        entries = await users.audit_entries(session, where, limit=AUDIT_EXPORT_LIMIT)
        header = ["at", "actor", "action", "target_type", "target"]
        rows = [[e.at.isoformat(), e.actor, e.action, e.target_type, e.target] for e in entries]
    await audit.record(
        session,
        "dataExported",
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type="dataset",
        target_id=dataset,
        details={"dataset": dataset, "rows": len(rows)},
    )
    return to_csv(header, rows), len(rows)
