"""Strategy (GOV-1, phase 11): strategic goals measured by linked KPIs. Progress is computed when read: how many
linked KPIs meet their target with their latest value."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import AwareDatetime, Field, model_validator

from app.schemas.auth import CamelModel

GoalStatus = Literal["active", "achieved", "dropped"]


class GoalIn(CamelModel):
    """owner_id links an account (its name becomes the label); otherwise owner_name is a typed label."""

    title: str = Field(min_length=1, max_length=300)
    description: str = Field(default="", max_length=4000)
    owner_id: uuid.UUID | None = None
    owner_name: str | None = Field(default=None, min_length=1, max_length=200)
    starts_on: date | None = None
    ends_on: date | None = None

    @model_validator(mode="after")
    def _valid(self) -> "GoalIn":
        if self.owner_id is None and not (self.owner_name or "").strip():
            raise ValueError("an owner is required")
        if self.starts_on and self.ends_on and self.ends_on <= self.starts_on:
            raise ValueError("the period must end after it starts")
        return self


class GoalPatch(GoalIn):
    """ownerName "" (with no ownerId) clears the owner. updatedAt, when sent, is the goal's updatedAt as last read:
    a goal changed since then is refused with 409 goal_changed instead of overwriting the other change."""

    status: GoalStatus = "active"
    owner_name: str | None = Field(default=None, max_length=200)
    # Send back the updatedAt string as read, unchanged. A time without a zone is refused (422): it could never
    # equal the stored one, so it would always look like a change made elsewhere (Emma, re-review).
    updated_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def _valid(self) -> "GoalPatch":
        if self.owner_id is None and self.owner_name is None:
            raise ValueError("an owner, or an empty ownerName to clear it, is required")
        if self.starts_on and self.ends_on and self.ends_on <= self.starts_on:
            raise ValueError("the period must end after it starts")
        return self


class GoalKpi(CamelModel):
    id: str
    code: str
    name: str
    unit: str
    direction: str
    target: float
    latest: float | None
    latest_period: str | None
    on_target: bool | None  # null until the KPI has a value
    retired: bool


class GoalOut(CamelModel):
    id: str
    code: str
    title: str
    description: str
    owner_name: str
    owner_id: str | None
    starts_on: date | None
    ends_on: date | None
    status: GoalStatus
    kpis: list[GoalKpi]
    on_target: int  # linked KPIs meeting their target now
    measured: int  # linked KPIs with at least one value
    created_by: str
    created_at: datetime
    updated_at: datetime
