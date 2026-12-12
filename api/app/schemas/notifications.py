"""Notifications JSON (the top bar's bell). Matches frontend/features/notifications/types.ts."""

import datetime as dt
from typing import Literal

from app.schemas.auth import CamelModel

NotificationKind = Literal[
    "evidenceExpiring",
    "evidenceExpired",
    "tagsPending",
    "actionOverdue",
    "meetingActionOverdue",
    "policyReviewDue",
    "policyOverdue",
    "workflowWaiting",
]


class NotificationOut(CamelModel):
    # Stable while the thing it is about stays the same: the bell remembers which ids were read.
    id: str
    kind: NotificationKind
    code: str | None = None  # EV-001, F-001, POL-001, or a committee's name for a meeting action
    title: str | None = None
    date: dt.date | None = None
    count: int | None = None
    target: str | None = None  # the id the frontend links to (a finding's id for an overdue action)
