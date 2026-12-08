"""Governance and vendors (phase 10, GOV-1): committees and their members, meetings with minutes and actions,
policies with versions, decisions, vendors and the public transparency page's settings.

Child rows reference their parent by (university_id, id), as in migration 0003. Names copied into *_label columns,
and member and owner names linked to an account, are replaced by "Deleted user" when that person deletes their data
(services/privacy.py). Review and expiry states are computed (services/governance.py) and stored nowhere.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, ForeignKeyConstraint, SmallInteger, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin


def _same_university(column: str, parent: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["university_id", column], [f"{parent}.university_id", f"{parent}.id"], ondelete="CASCADE"
    )


class Committee(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """A standing committee. Shown on the public page only once someone with the Approve right publishes it."""

    __tablename__ = "committees"

    name: Mapped[str] = mapped_column(String(200))
    purpose: Mapped[str] = mapped_column(String(1000))
    cadence: Mapped[str] = mapped_column(String(10))  # monthly, quarterly, annual
    status: Mapped[str] = mapped_column(String(10))  # active, dormant
    chair_title: Mapped[str] = mapped_column(String(100))  # a title ("Vice Rector"), never a name, for the public page
    published: Mapped[bool] = mapped_column(Boolean, default=False)
    published_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    published_by_label: Mapped[str | None] = mapped_column(String(200))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CommitteeMember(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "committee_members"
    __table_args__ = (_same_university("committee_id", "committees"),)

    committee_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))  # set when the member has an account
    name: Mapped[str] = mapped_column(String(200))
    member_role: Mapped[str] = mapped_column(String(10))  # chair, secretary, member, observer
    position: Mapped[int] = mapped_column(SmallInteger)


class Meeting(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """One meeting of a committee. Minutes are a draft until approved; approved minutes are final."""

    __tablename__ = "meetings"
    __table_args__ = (_same_university("committee_id", "committees"),)

    committee_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    held_on: Mapped[date] = mapped_column(Date)
    attendees: Mapped[int] = mapped_column(SmallInteger)
    minutes: Mapped[str] = mapped_column(Text)
    minutes_status: Mapped[str] = mapped_column(String(10))  # draft, approved
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    approved_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    approved_by_label: Mapped[str | None] = mapped_column(String(200))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MeetingAction(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """An action agreed at a meeting. Overdue when not done and past its due date."""

    __tablename__ = "meeting_actions"
    __table_args__ = (_same_university("meeting_id", "meetings"),)

    meeting_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    description: Mapped[str] = mapped_column(String(500))
    owner_name: Mapped[str] = mapped_column(String(200))
    owner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))  # the owner may mark it done
    due_on: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(10))  # todo, done
    done_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    done_by_label: Mapped[str | None] = mapped_column(String(200))
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Policy(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """A policy in the register (POL-001). Its text lives in the evidence library; versions carry a summary."""

    __tablename__ = "policies"

    code: Mapped[str] = mapped_column(String(12))
    title: Mapped[str] = mapped_column(String(200))
    owner_name: Mapped[str] = mapped_column(String(200))
    owner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    category: Mapped[str] = mapped_column(String(100))
    published: Mapped[bool] = mapped_column(Boolean, default=False)
    published_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    published_by_label: Mapped[str | None] = mapped_column(String(200))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_by_label: Mapped[str] = mapped_column(String(200))


class PolicyVersion(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """draft -> approved (the one in force) -> superseded when a later version is approved."""

    __tablename__ = "policy_versions"
    __table_args__ = (_same_university("policy_id", "policies"),)

    policy_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    version: Mapped[str] = mapped_column(String(20))
    summary: Mapped[str] = mapped_column(Text)
    evidence_code: Mapped[str | None] = mapped_column(String(20))  # EV-001, checked to exist
    review_due: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(12))  # draft, approved, superseded
    drafted_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    drafted_by_label: Mapped[str] = mapped_column(String(200))
    approved_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    approved_by_label: Mapped[str | None] = mapped_column(String(200))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Decision(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """A decision (D-001) of a committee, optionally at one of its meetings."""

    __tablename__ = "decisions"
    __table_args__ = (
        _same_university("committee_id", "committees"),
        ForeignKeyConstraint(["university_id", "meeting_id"], ["meetings.university_id", "meetings.id"]),
    )

    code: Mapped[str] = mapped_column(String(12))
    committee_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    meeting_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    decided_on: Mapped[date] = mapped_column(Date)
    summary: Mapped[str] = mapped_column(String(1000))
    rationale: Mapped[str] = mapped_column(String(2000))
    recorded_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    recorded_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Vendor(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """A supplier the university depends on, with its risk, due diligence, contract end and next review."""

    __tablename__ = "vendors"

    name: Mapped[str] = mapped_column(String(200))
    service: Mapped[str] = mapped_column(String(200))
    owner_name: Mapped[str] = mapped_column(String(200))
    owner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    risk: Mapped[str] = mapped_column(String(10))  # low, medium, high
    due_diligence: Mapped[str] = mapped_column(String(10))  # pending, complete (expiry is computed)
    due_diligence_on: Mapped[date | None] = mapped_column(Date)
    contract_end: Mapped[date | None] = mapped_column(Date)
    next_review: Mapped[date] = mapped_column(Date)
    notes: Mapped[str] = mapped_column(String(2000))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TransparencySettings(IdMixin, TenantMixin, Base):
    """Whether the university's public /transparency/{slug} page is on (off by default), and its contact email."""

    __tablename__ = "transparency_settings"

    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    contact: Mapped[str | None] = mapped_column(String(320))
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    updated_by_label: Mapped[str] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
