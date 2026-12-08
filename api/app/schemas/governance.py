"""Governance and vendors JSON (phase 10, GOV-1). Matches frontend/features/governance/types.ts and
frontend/features/vendors/types.ts. Details: docs/features/governance.md and docs/features/vendors.md."""

import re
from datetime import date, datetime
from typing import Literal

from pydantic import Field, field_validator, model_validator

from app.schemas.auth import CamelModel
from app.schemas.quality import EVIDENCE_CODE

Cadence = Literal["monthly", "quarterly", "annual"]
CommitteeStatus = Literal["active", "dormant"]
MemberRole = Literal["chair", "secretary", "member", "observer"]
MinutesStatus = Literal["draft", "approved"]
ActionStatus = Literal["todo", "done"]
VersionStatus = Literal["draft", "approved", "superseded"]
ReviewState = Literal["draft", "current", "reviewDue", "overdue"]
Risk = Literal["low", "medium", "high"]
DueDiligence = Literal["pending", "complete"]
DueDiligenceState = Literal["pending", "complete", "expired"]
ContractState = Literal["none", "active", "ending", "ended"]
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _strip(value: str) -> str:
    return value.strip()


def _strip_or_none(value: str | None) -> str | None:
    if value is None:
        return None
    return value.strip() or None


class Person(CamelModel):
    """Someone with an account in the university, for linking members and owners."""

    id: str
    name: str


# Committees


class CommitteeIn(CamelModel):
    name: str = Field(min_length=1, max_length=200)
    purpose: str = Field(default="", max_length=1000)
    cadence: Cadence
    status: CommitteeStatus = "active"
    chair_title: str = Field(default="", max_length=100)

    _strip = field_validator("name", "purpose", "chair_title")(_strip)


class MemberIn(CamelModel):
    name: str = Field(default="", max_length=200)  # ignored when user_id is given: the account's name is used
    member_role: MemberRole
    user_id: str | None = None

    _strip = field_validator("name")(_strip)

    @model_validator(mode="after")
    def named(self) -> "MemberIn":
        if not self.user_id and not self.name:
            raise ValueError("a member needs a name or an account")
        return self


class MemberOut(CamelModel):
    id: str
    name: str
    member_role: MemberRole
    has_account: bool


class CommitteeOut(CamelModel):
    id: str
    name: str
    purpose: str
    cadence: Cadence
    status: CommitteeStatus
    chair_title: str
    published: bool
    published_by: str | None
    published_at: datetime | None
    members: list[MemberOut]
    meetings: int
    last_meeting: date | None


# Meetings and actions


class MeetingIn(CamelModel):
    held_on: date
    attendees: int = Field(ge=0, le=500)
    minutes: str = Field(default="", max_length=20000)

    _strip = field_validator("minutes")(_strip)


class NewMeetingIn(MeetingIn):
    committee_id: str


class ActionIn(CamelModel):
    description: str = Field(min_length=1, max_length=500)
    owner_name: str = Field(default="", max_length=200)  # ignored when owner_id is given
    owner_id: str | None = None
    due_on: date

    _strip = field_validator("description", "owner_name")(_strip)

    @model_validator(mode="after")
    def owned(self) -> "ActionIn":
        if not self.owner_id and not self.owner_name:
            raise ValueError("an action needs an owner name or account")
        return self


class ActionPatch(CamelModel):
    """Status alone may be changed by the action's owner or the Edit right, at any time; the other fields need
    the Edit right and draft minutes."""

    description: str | None = Field(default=None, min_length=1, max_length=500)
    owner_name: str | None = Field(default=None, min_length=1, max_length=200)
    owner_id: str | None = None
    due_on: date | None = None
    status: ActionStatus | None = None

    _strip = field_validator("description", "owner_name")(_strip_or_none)


class ActionOut(CamelModel):
    id: str
    meeting_id: str
    committee_id: str
    committee_name: str
    held_on: date
    description: str
    owner_name: str
    mine: bool  # the caller is the linked owner, so may mark it done
    due_on: date
    status: ActionStatus
    overdue: bool
    done_by: str | None
    done_at: datetime | None


class MeetingOut(CamelModel):
    id: str
    committee_id: str
    committee_name: str
    held_on: date
    attendees: int
    minutes: str
    minutes_status: MinutesStatus
    created_by: str
    updated_at: datetime
    approved_by: str | None
    approved_at: datetime | None
    actions: list[ActionOut]


# Policies


class VersionIn(CamelModel):
    version: str = Field(min_length=1, max_length=20)
    summary: str = Field(default="", max_length=2000)
    evidence_code: str | None = Field(default=None, pattern=EVIDENCE_CODE)
    review_due: date

    _strip = field_validator("version", "summary")(_strip)

    @field_validator("evidence_code", mode="before")
    @classmethod
    def blank_code(cls, value: object) -> object:
        return None if isinstance(value, str) and not value.strip() else value


class PolicyFields(CamelModel):
    title: str = Field(min_length=1, max_length=200)
    owner_name: str = Field(default="", max_length=200)  # ignored when owner_id is given
    owner_id: str | None = None
    category: str = Field(default="", max_length=100)

    _strip = field_validator("title", "owner_name", "category")(_strip)

    @model_validator(mode="after")
    def owned(self) -> "PolicyFields":
        if not self.owner_id and not self.owner_name:
            raise ValueError("a policy needs an owner name or account")
        return self


class PolicyIn(PolicyFields):
    """A new policy with its first (draft) version."""

    first_version: VersionIn


class VersionOut(CamelModel):
    id: str
    version: str
    summary: str
    evidence_code: str | None
    review_due: date
    status: VersionStatus
    drafted_by: str
    created_at: datetime
    approved_by: str | None
    approved_at: datetime | None


class PolicyOut(CamelModel):
    id: str
    code: str
    title: str
    owner_name: str
    owner_id: str | None
    category: str
    published: bool
    published_by: str | None
    published_at: datetime | None
    review_state: ReviewState
    current: VersionOut | None  # the approved version in force
    draft: VersionOut | None
    versions: list[VersionOut]  # newest first


# Decisions


class DecisionIn(CamelModel):
    committee_id: str
    meeting_id: str | None = None
    decided_on: date
    summary: str = Field(min_length=1, max_length=1000)
    rationale: str = Field(default="", max_length=2000)

    _strip = field_validator("summary", "rationale")(_strip)


class DecisionOut(CamelModel):
    id: str
    code: str
    committee_id: str
    committee_name: str
    meeting_id: str | None
    meeting_date: date | None
    decided_on: date
    summary: str
    rationale: str
    recorded_by: str
    created_at: datetime


# Vendors


class VendorIn(CamelModel):
    name: str = Field(min_length=1, max_length=200)
    service: str = Field(min_length=1, max_length=200)
    owner_name: str = Field(default="", max_length=200)  # ignored when owner_id is given
    owner_id: str | None = None
    risk: Risk
    due_diligence: DueDiligence = "pending"
    due_diligence_on: date | None = None
    contract_end: date | None = None
    next_review: date
    notes: str = Field(default="", max_length=2000)

    _strip = field_validator("name", "service", "owner_name", "notes")(_strip)

    @model_validator(mode="after")
    def consistent(self) -> "VendorIn":
        if not self.owner_id and not self.owner_name:
            raise ValueError("a vendor needs an internal owner")
        if self.due_diligence == "complete" and self.due_diligence_on is None:
            raise ValueError("completed due diligence needs its date")
        return self


class VendorOut(CamelModel):
    id: str
    name: str
    service: str
    owner_name: str
    owner_id: str | None
    risk: Risk
    due_diligence: DueDiligenceState
    due_diligence_on: date | None
    due_diligence_expires_on: date | None
    contract_end: date | None
    contract_state: ContractState
    next_review: date
    review_overdue: bool
    notes: str
    updated_at: datetime


# The public transparency page


class TransparencyIn(CamelModel):
    enabled: bool
    contact: str | None = Field(default=None, max_length=320)

    @field_validator("contact")
    @classmethod
    def email(cls, value: str | None) -> str | None:
        value = _strip_or_none(value)
        if value is not None and not EMAIL.match(value):
            raise ValueError("not an email address")
        return value

    @model_validator(mode="after")
    def contact_when_on(self) -> "TransparencyIn":
        if self.enabled and not self.contact:
            raise ValueError("the public page needs a contact email")
        return self


class TransparencyOut(CamelModel):
    enabled: bool
    contact: str | None
    slug: str
    updated_by: str | None
    updated_at: datetime | None


class PublicPolicy(CamelModel):
    code: str
    title: str
    version: str
    approved_on: date


class PublicCommittee(CamelModel):
    name: str
    purpose: str
    cadence: Cadence
    chair_title: str


class PublicTransparencyOut(CamelModel):
    university: str
    contact: str
    policies: list[PublicPolicy]
    committees: list[PublicCommittee]
