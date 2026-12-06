"""Legal gate for real data (requirements 1.6, phase 9).

A university holds real data only when both are true:
1. this installation is allowed real data (REAL_DATA_ALLOWED, after the legal and residency review; the API then
   refuses to start unless it is configured as a real site, Settings.real_data_problems), and
2. a written approval for that university is recorded (real_data_approvals): who approved, when, and the
   references of the signed data-processing agreement, the legal and residency review, the security review and the
   check of AI labels by an Arabic reader.

Only the operator records or withdraws an approval (app.cli approve-real-data, revoke-real-data); both are audited.
Until then the app says on every screen that the workspace holds synthetic data only. The operator also sets the
end of a university's access (app.cli set-access-end), for example the end of a pilot.
"""

import uuid
from datetime import date, datetime
from typing import Literal

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models import RealDataApproval, University
from app.schemas.pilot import ApprovalIn, ApprovalOut, PilotOut
from app.services import access, audit

DataMode = Literal["synthetic", "real"]
OPERATOR = "operator"


class GateError(Exception):
    """An operator command that the gate refuses; the message says why."""


def data_mode(settings: Settings, real_data_since: datetime | None) -> DataMode:
    return "real" if settings.real_data_allowed and real_data_since is not None else "synthetic"


async def university_by_slug(session: AsyncSession, slug: str) -> University:
    university = (await session.execute(select(University).where(University.slug == slug))).scalar_one_or_none()
    if university is None:
        raise GateError(f"no university with slug {slug!r}")
    return university


async def _current(session: AsyncSession, university_id: uuid.UUID) -> RealDataApproval | None:
    return (
        await session.execute(
            select(RealDataApproval).where(
                RealDataApproval.university_id == university_id, RealDataApproval.revoked_at.is_(None)
            )
        )
    ).scalar_one_or_none()


async def approve(session: AsyncSession, settings: Settings, slug: str, body: ApprovalIn, now: datetime) -> None:
    """Operator, as the schema owner. Records the written approval and switches the university to real data."""
    if not settings.real_data_allowed:
        raise GateError("this installation is not allowed real data (REAL_DATA_ALLOWED is false)")
    if body.approved_on > now.date():
        raise GateError("approvedOn is in the future")
    university = await university_by_slug(session, slug)
    if await _current(session, university.id) is not None:
        raise GateError("an approval is already in force; revoke it first to record a new one")
    session.add(RealDataApproval(university_id=university.id, recorded_at=now, **body.model_dump()))
    university.real_data_since = now
    await session.flush()
    await audit.record(
        session,
        "realDataApproved",
        university_id=university.id,
        actor_id=None,
        actor_label=OPERATOR,
        target_type="university",
        target_id=str(university.id),
        details={
            "approvedOn": body.approved_on.isoformat(),
            "agreementRef": body.agreement_ref,
            "legalReviewRef": body.legal_review_ref,
            "securityReviewRef": body.security_review_ref,
            "labelCheckRef": body.label_check_ref,
        },
    )


async def revoke(session: AsyncSession, slug: str, reason: str, now: datetime) -> None:
    university = await university_by_slug(session, slug)
    current = await _current(session, university.id)
    if current is None:
        raise GateError("no approval in force")
    current.revoked_at, current.revoked_reason = now, reason.strip()[:2000]
    university.real_data_since = None
    await session.flush()
    await audit.record(
        session,
        "realDataRevoked",
        university_id=university.id,
        actor_id=None,
        actor_label=OPERATOR,
        target_type="university",
        target_id=str(university.id),
        details=None,
    )


async def set_access_end(session: AsyncSession, slug: str, day: date | None, now: datetime) -> None:
    """The last day anyone of this university can sign in (UTC), or None for no end."""
    if day is not None and day < now.date():
        raise GateError("the last day is in the past")
    university = await university_by_slug(session, slug)
    expires_at = access.end_of(day) if day else None
    previous = access.last_day(university.access_expires_at)
    university.access_expires_at = expires_at
    await session.flush()
    await audit.record(
        session,
        "universityAccessChanged",
        university_id=university.id,
        actor_id=None,
        actor_label=OPERATOR,
        target_type="university",
        target_id=str(university.id),
        details={"from": previous.isoformat() if previous else None, "to": day.isoformat() if day else None},
    )


async def status(session: AsyncSession, settings: Settings, university_id: uuid.UUID) -> PilotOut:
    """For the university's administrators, inside their tenant session."""
    row = (
        await session.execute(
            text("SELECT access_expires_at, real_data_since FROM universities WHERE id = :id"), {"id": university_id}
        )
    ).one()
    current = await _current(session, university_id)
    return PilotOut(
        data_mode=data_mode(settings, row.real_data_since),
        installation_allows_real_data=settings.real_data_allowed,
        university_access_expires_on=access.last_day(row.access_expires_at),
        approval=ApprovalOut.model_validate(current, from_attributes=True) if current else None,
    )
