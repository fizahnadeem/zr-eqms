"""Plans and invoices (COM-1, phase 10): limits, the Super Admin's plan changes and invoices, a university's view.

Plan rules live in app/core/plans.py. Limits are checked where things are added: a new or reactivated account
(users), a new evidence file (storage). Feature gates are route dependencies (routers/deps.require_feature).
"""

import uuid
from datetime import date

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.plans import Feature, has_feature, plan_for, storage_bytes
from app.models import DocumentVersion, Invoice, University, UniversityRegulator, User
from app.models.user import UserStatus
from app.schemas.billing import InvoiceIn, InvoiceOut, MyPlanOut, PlanIn, PlanLimits, Usage
from app.services import audit
from app.services.actor import Actor

# --- Limits ---


async def _plan_of(session: AsyncSession, university_id: uuid.UUID) -> str:
    plan = (await session.execute(select(University.plan).where(University.id == university_id))).scalar_one_or_none()
    if plan is None:
        raise ApiError(404, "university_not_found")
    return plan


async def _seats_used(session: AsyncSession, university_id: uuid.UUID) -> int:
    return (
        await session.execute(
            select(func.count())
            .select_from(User)
            .where(User.university_id == university_id, User.status != UserStatus.SUSPENDED.value)
        )
    ).scalar_one()


async def _storage_used(session: AsyncSession, university_id: uuid.UUID) -> int:
    return int(
        (
            await session.execute(
                select(func.coalesce(func.sum(DocumentVersion.size_bytes), 0)).where(
                    DocumentVersion.university_id == university_id
                )
            )
        ).scalar_one()
    )


async def check_seat(session: AsyncSession, university_id: uuid.UUID) -> None:
    """Before an account is added or reactivated: the plan's user limit (suspended accounts do not count)."""
    limit = plan_for(await _plan_of(session, university_id)).max_users
    if limit is not None and await _seats_used(session, university_id) >= limit:
        raise ApiError(402, "plan_user_limit")


async def check_storage(session: AsyncSession, university_id: uuid.UUID, plan: str, adding: int) -> None:
    """Before an evidence file is recorded: every version of every file counts toward the plan's storage."""
    if await _storage_used(session, university_id) + adding > storage_bytes(plan):
        raise ApiError(402, "plan_storage_limit")


async def usage(session: AsyncSession, university_id: uuid.UUID) -> Usage:
    return Usage(
        users=await _seats_used(session, university_id), storage_bytes=await _storage_used(session, university_id)
    )


def limits(plan: str) -> PlanLimits:
    chosen = plan_for(plan)
    return PlanLimits(max_users=chosen.max_users, storage_gb=chosen.storage_gb)


# --- The Super Admin: plan changes ---


async def set_plan(session: AsyncSession, actor: Actor, university_id: uuid.UUID, body: PlanIn) -> None:
    """Needs platform_session(university_id). A plan without extra regulators needs them removed first."""
    university = await session.get(University, university_id)
    if university is None:
        raise ApiError(404, "university_not_found")
    if university.plan == body.plan and university.plan_renews_on == body.renews_on:
        return
    if not has_feature(body.plan, Feature.EXTRA_REGULATORS):
        extras = (
            await session.execute(
                select(func.count())
                .select_from(UniversityRegulator)
                .where(UniversityRegulator.university_id == university_id, UniversityRegulator.is_primary.is_(False))
            )
        ).scalar_one()
        if extras:
            raise ApiError(409, "plan_extras_allocated")
    before = university.plan
    await session.execute(
        text("SELECT set_university_plan(:u, :p, :r)"), {"u": university_id, "p": body.plan, "r": body.renews_on}
    )
    await session.refresh(university)
    await audit.record(
        session,
        "planChanged",
        university_id=university_id,
        actor_id=actor.id,
        actor_label=actor.label,
        target_type="university",
        target_id=university.slug,
        details={"from": before, "to": body.plan, "renewsOn": body.renews_on.isoformat() if body.renews_on else None},
    )


# --- The Super Admin: invoices ---


def invoice_out(invoice: Invoice) -> InvoiceOut:
    return InvoiceOut(
        id=str(invoice.id),
        number=invoice.number,
        plan=invoice.plan,
        period_start=invoice.period_start,
        period_end=invoice.period_end,
        amount=invoice.amount,
        currency=invoice.currency,
        status=invoice.status,
        due_on=invoice.due_on,
        issued_on=invoice.issued_on,
        paid_on=invoice.paid_on,
        notes=invoice.notes,
    )


async def list_invoices(session: AsyncSession, university_id: uuid.UUID) -> list[InvoiceOut]:
    """Newest first. In a university session row-level security leaves drafts out."""
    rows = await session.execute(
        select(Invoice).where(Invoice.university_id == university_id).order_by(Invoice.created_at.desc())
    )
    return [invoice_out(invoice) for invoice in rows.scalars()]


async def _audit_invoice(session: AsyncSession, actor: Actor, action: audit.AuditAction, invoice: Invoice) -> None:
    await audit.record(
        session,
        action,
        university_id=invoice.university_id,
        actor_id=actor.id,
        actor_label=actor.label,
        target_type="invoice",
        target_id=invoice.number,
        details={"amount": str(invoice.amount), "currency": invoice.currency, "status": invoice.status},
    )


async def create_invoice(session: AsyncSession, actor: Actor, university_id: uuid.UUID, body: InvoiceIn) -> Invoice:
    """Needs platform_session(university_id). A draft for the university's current plan."""
    invoice = Invoice(
        university_id=university_id,
        plan=await _plan_of(session, university_id),
        period_start=body.period_start,
        period_end=body.period_end,
        amount=body.amount,
        currency=body.currency,
        due_on=body.due_on,
        notes=body.notes.strip(),
        created_by_label=actor.label,
    )
    session.add(invoice)
    await session.flush()
    await session.refresh(invoice)
    await _audit_invoice(session, actor, "invoiceCreated", invoice)
    return invoice


async def get_invoice(session: AsyncSession, invoice_id: uuid.UUID) -> Invoice:
    invoice = await session.get(Invoice, invoice_id)
    if invoice is None:
        raise ApiError(404, "invoice_not_found")
    return invoice


async def send_invoice(session: AsyncSession, actor: Actor, invoice: Invoice, today: date) -> list[str]:
    """Draft to sent; returns the addresses of the university's administrators (University Admins and QA
    Directors, the Administer right) for the email, sent after the commit."""
    if invoice.status != "draft":
        raise ApiError(409, "invoice_not_draft")
    recipients = list(
        (
            await session.execute(
                select(User.email).where(
                    User.university_id == invoice.university_id,
                    User.role.in_([Role.UNIVERSITY_ADMIN.value, Role.QA_DIRECTOR.value]),
                    User.status != UserStatus.SUSPENDED.value,
                )
            )
        ).scalars()
    )
    if not recipients:
        raise ApiError(409, "no_billing_contact")
    invoice.status = "sent"
    invoice.issued_on = today
    await session.flush()
    await _audit_invoice(session, actor, "invoiceSent", invoice)
    return recipients


async def mark_paid(session: AsyncSession, actor: Actor, invoice: Invoice, paid_on: date) -> None:
    if invoice.status != "sent":
        raise ApiError(409, "invoice_not_sent")
    invoice.status = "paid"
    invoice.paid_on = paid_on
    await session.flush()
    await _audit_invoice(session, actor, "invoicePaid", invoice)


async def void_invoice(session: AsyncSession, actor: Actor, invoice: Invoice) -> None:
    if invoice.status not in ("draft", "sent"):
        raise ApiError(409, "invoice_closed")
    invoice.status = "void"
    await session.flush()
    await _audit_invoice(session, actor, "invoiceVoided", invoice)


# --- A university's own view ---


async def my_plan(session: AsyncSession, university_id: uuid.UUID) -> MyPlanOut:
    university = await session.get(University, university_id)
    if university is None:
        raise ApiError(404, "university_not_found")
    return MyPlanOut(
        plan=university.plan,
        renews_on=university.plan_renews_on,
        features=sorted(plan_for(university.plan).features),
        limits=limits(university.plan),
        usage=await usage(session, university_id),
        invoices=await list_invoices(session, university_id),
        contact_email=get_settings().support_email,
    )
