"""The zircomium Super Admin console (REG-1): sign-in, the regulator catalogue, universities and allocation.

Every route except requesting and redeeming a sign-in link needs a Super Admin session (its own cookie, emailed
link plus authenticator code); every write also needs the session's CSRF token. University sessions get 401 here.
"""

import uuid
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Request, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.adapters.notifier import Notifier, deliver
from app.core.config import get_settings
from app.core.errors import ApiError, rate_limited
from app.core.ratelimit import RateLimiter
from app.core.security import email_ref, normalize_email
from app.db.session import auth_session, platform_session
from app.models import AuditLog, University
from app.routers.deps import (
    Now,
    PlatformSignedInAdmin,
    client_ip,
    get_notifier,
    get_rate_limiter,
    platform_cookie_name,
    platform_csrf_protect,
    session_policy,
)
from app.schemas.auth import LinkRequest, LinkRequested
from app.schemas.billing import InvoiceIn, InvoicePaid, PlanIn
from app.schemas.frameworks import FrameworkImport
from app.schemas.regulators import (
    ActivationIn,
    ActivityOut,
    AllocationIn,
    FrameworkTemplateOut,
    Language,
    PlatformMe,
    PlatformUniversityOut,
    PlatformVerify,
    RegulatorDocumentOut,
    RegulatorIn,
    RegulatorOut,
    RegulatorUpdate,
    UniversityCreate,
)
from app.schemas.sso import SsoConfigIn, SsoConfigOut, SsoModeIn
from app.services import billing, emails, files, oidc, platform_auth
from app.services import regulators as service
from app.services import sso as sso_service
from app.services.actor import Actor
from app.services.platform_auth import PlatformSignedIn

DOCUMENT_KINDS = frozenset({"pdf", "docx"})
MEDIA_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}

auth_router = APIRouter(prefix="/v1/platform/auth", tags=["platform"])
router = APIRouter(prefix="/v1/platform", tags=["platform"], dependencies=[Depends(platform_csrf_protect)])
Limiter = Annotated[RateLimiter, Depends(get_rate_limiter)]


def _actor(signed_in: PlatformSignedIn) -> Actor:
    return Actor(signed_in.admin.id, platform_auth.label(signed_in.admin))


def _limit(limiter: RateLimiter, keys: list[tuple[str, int]]) -> None:
    window = get_settings().rate_limit_window_seconds
    if not all(limiter.allow(key, limit, window) for key, limit in keys):
        raise rate_limited(window)


def _me(signed_in: PlatformSignedIn, csrf_token: str | None = None) -> PlatformMe:
    admin = signed_in.admin
    return PlatformMe(admin_id=str(admin.id), email=admin.email, name=admin.name, csrf_token=csrf_token)


# --- Sign-in ---


@auth_router.post("/link", status_code=202, response_model=LinkRequested, response_model_by_alias=True)
async def request_link(
    body: LinkRequest,
    request: Request,
    background: BackgroundTasks,
    current: Now,
    limiter: Limiter,
    notifier: Annotated[Notifier, Depends(get_notifier)],
) -> LinkRequested:
    settings = get_settings()
    email = normalize_email(body.email)
    keys = [(f"plink:ip:{client_ip(request)}", settings.rate_limit_per_ip)]
    if email:
        keys.append((f"plink:email:{email_ref(email)}", settings.rate_limit_per_email))
    _limit(limiter, keys)
    token: str | None = None
    if email:
        async with auth_session() as session:
            admin = await platform_auth.eligible_admin(session, email)
            if admin is not None:
                lifetime = timedelta(minutes=settings.login_link_minutes)
                token = await platform_auth.issue_login_token(session, admin, current, lifetime)
    if email and token:
        link = f"{settings.public_url}/platform/sign-in/verify#token={token}"
        background.add_task(deliver, notifier, emails.login_link(email, link, settings.login_link_minutes))
    return LinkRequested(link_minutes=settings.login_link_minutes)


@auth_router.post("/verify", response_model=PlatformMe, response_model_by_alias=True)
async def verify(
    body: PlatformVerify, request: Request, response: Response, current: Now, limiter: Limiter
) -> PlatformMe:
    settings = get_settings()
    _limit(limiter, [(f"pverify:ip:{client_ip(request)}", settings.rate_limit_per_ip)])
    async with auth_session() as session:
        issued = await platform_auth.redeem(session, body.token, body.code, current, session_policy(settings))
    if issued is None:
        raise ApiError(400, "link_invalid")
    response.set_cookie(
        platform_cookie_name(settings),
        issued.session_token,
        max_age=settings.session_max_hours * 3600,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="strict",
        path="/",
    )
    return _me(issued.signed_in, issued.csrf_token)


@auth_router.get("/me", response_model=PlatformMe, response_model_by_alias=True)
async def me(signed_in: PlatformSignedInAdmin) -> PlatformMe:
    return _me(signed_in)


@auth_router.post("/csrf", response_model=PlatformMe, response_model_by_alias=True)
async def refresh_csrf(signed_in: PlatformSignedInAdmin) -> PlatformMe:
    """A new CSRF token after a page reload; the SameSite=Strict cookie keeps other sites from calling this."""
    async with auth_session() as session:
        csrf = await platform_auth.rotate_csrf(session, signed_in)
    return _me(signed_in, csrf)


@auth_router.post("/logout", status_code=204, dependencies=[Depends(platform_csrf_protect)])
async def logout(signed_in: PlatformSignedInAdmin, current: Now) -> Response:
    settings = get_settings()
    async with auth_session() as session:
        await platform_auth.end_session(session, signed_in, current)
    response = Response(status_code=204)
    response.delete_cookie(platform_cookie_name(settings), path="/", secure=settings.session_cookie_secure)
    return response


# --- Regulators ---


@router.get("/regulators", response_model=list[RegulatorOut], response_model_by_alias=True)
async def list_regulators(_: PlatformSignedInAdmin) -> list[RegulatorOut]:
    async with platform_session() as session:
        return await service.list_regulators(session)


@router.post("/regulators", status_code=201, response_model=RegulatorOut, response_model_by_alias=True)
async def create_regulator(body: RegulatorIn, signed_in: PlatformSignedInAdmin) -> RegulatorOut:
    async with platform_session() as session:
        regulator = await service.create_regulator(session, _actor(signed_in), body)
        return await service.regulator_detail(session, regulator.id)


@router.get("/regulators/{regulator_id}", response_model=RegulatorOut, response_model_by_alias=True)
async def get_regulator(regulator_id: uuid.UUID, _: PlatformSignedInAdmin) -> RegulatorOut:
    async with platform_session() as session:
        return await service.regulator_detail(session, regulator_id)


@router.patch("/regulators/{regulator_id}", response_model=RegulatorOut, response_model_by_alias=True)
async def update_regulator(
    regulator_id: uuid.UUID, body: RegulatorUpdate, signed_in: PlatformSignedInAdmin
) -> RegulatorOut:
    async with platform_session() as session:
        await service.update_regulator(session, _actor(signed_in), regulator_id, body)
        return await service.regulator_detail(session, regulator_id)


@router.post(
    "/regulators/{regulator_id}/documents",
    status_code=201,
    response_model=RegulatorDocumentOut,
    response_model_by_alias=True,
)
async def add_document(
    regulator_id: uuid.UUID,
    signed_in: PlatformSignedInAdmin,
    current: Now,
    file: Annotated[UploadFile, File()],
    title: Annotated[str, Form(min_length=1, max_length=300)],
    language: Annotated[Language, Form()],
    edition: Annotated[str, Form(max_length=100)] = "",
    replaces: Annotated[uuid.UUID | None, Form()] = None,
) -> RegulatorDocumentOut:
    settings = get_settings()
    async with platform_session() as session:
        await service.get_regulator(session, regulator_id)  # 404 before anything is written
    stored = await files.store(
        file, f"regulators/{regulator_id}", settings.files_root, settings.max_upload_mb * 1024 * 1024, DOCUMENT_KINDS
    )
    try:
        async with platform_session() as session:
            document = await service.add_document(
                session, _actor(signed_in), regulator_id, stored, title, edition, language, replaces, current
            )
            return service.document_out(document)
    except Exception:
        files.remove(settings.files_root, [stored.key])
        raise


@router.get("/documents/{document_id}/file")
async def document_file(document_id: uuid.UUID, _: PlatformSignedInAdmin) -> FileResponse:
    async with platform_session() as session:
        path, document = await service.document_file(session, document_id, get_settings().files_root)
    return FileResponse(path, media_type=MEDIA_TYPES[document.kind], filename=document.file_name)


@router.post(
    "/regulators/{regulator_id}/frameworks",
    status_code=201,
    response_model=FrameworkTemplateOut,
    response_model_by_alias=True,
)
async def import_framework(
    regulator_id: uuid.UUID, body: FrameworkImport, signed_in: PlatformSignedInAdmin
) -> FrameworkTemplateOut:
    async with platform_session() as session:
        template = await service.import_template(session, _actor(signed_in), regulator_id, body)
        return service.template_out(template)


# --- Universities ---


@router.get("/universities", response_model=list[PlatformUniversityOut], response_model_by_alias=True)
async def list_universities(_: PlatformSignedInAdmin) -> list[PlatformUniversityOut]:
    async with platform_session() as session:
        return await service.list_universities(session)


@router.post("/universities", status_code=201, response_model=PlatformUniversityOut, response_model_by_alias=True)
async def create_university(
    body: UniversityCreate,
    signed_in: PlatformSignedInAdmin,
    current: Now,
    background: BackgroundTasks,
    notifier: Annotated[Notifier, Depends(get_notifier)],
) -> PlatformUniversityOut:
    async with platform_session() as session:
        university, admin = await service.create_university(session, _actor(signed_in), body, current)
    async with platform_session(university.id) as session:
        result = await service.university_detail(session, university.id)
    sign_in = f"{get_settings().public_url}/sign-in"
    background.add_task(deliver, notifier, emails.invitation(admin.email, university.name, sign_in))
    return result


@router.get("/universities/{university_id}", response_model=PlatformUniversityOut, response_model_by_alias=True)
async def get_university(university_id: uuid.UUID, _: PlatformSignedInAdmin) -> PlatformUniversityOut:
    async with platform_session(university_id) as session:
        return await service.university_detail(session, university_id)


@router.put(
    "/universities/{university_id}/regulators", response_model=PlatformUniversityOut, response_model_by_alias=True
)
async def set_allocation(
    university_id: uuid.UUID, body: AllocationIn, signed_in: PlatformSignedInAdmin
) -> PlatformUniversityOut:
    async with platform_session(university_id) as session:
        await service.set_allocation(session, _actor(signed_in), university_id, body)
        return await service.university_detail(session, university_id)


@router.put(
    "/universities/{university_id}/frameworks/{template_id}",
    response_model=PlatformUniversityOut,
    response_model_by_alias=True,
)
async def set_framework_active(
    university_id: uuid.UUID, template_id: uuid.UUID, body: ActivationIn, signed_in: PlatformSignedInAdmin
) -> PlatformUniversityOut:
    async with platform_session(university_id) as session:
        await service.set_framework_active(session, _actor(signed_in), university_id, template_id, body.active)
        return await service.university_detail(session, university_id)


# --- Plans and invoices (COM-1) ---


@router.put("/universities/{university_id}/plan", response_model=PlatformUniversityOut, response_model_by_alias=True)
async def set_plan(university_id: uuid.UUID, body: PlanIn, signed_in: PlatformSignedInAdmin) -> PlatformUniversityOut:
    async with platform_session(university_id) as session:
        await billing.set_plan(session, _actor(signed_in), university_id, body)
        return await service.university_detail(session, university_id)


@router.post(
    "/universities/{university_id}/invoices",
    status_code=201,
    response_model=PlatformUniversityOut,
    response_model_by_alias=True,
)
async def create_invoice(
    university_id: uuid.UUID, body: InvoiceIn, signed_in: PlatformSignedInAdmin
) -> PlatformUniversityOut:
    async with platform_session(university_id) as session:
        await service.get_university(session, university_id)
        await billing.create_invoice(session, _actor(signed_in), university_id, body)
        return await service.university_detail(session, university_id)


async def _invoice_university(invoice_id: uuid.UUID) -> uuid.UUID:
    async with platform_session() as session:
        return (await billing.get_invoice(session, invoice_id)).university_id


@router.post("/invoices/{invoice_id}/send", response_model=PlatformUniversityOut, response_model_by_alias=True)
async def send_invoice(
    invoice_id: uuid.UUID,
    signed_in: PlatformSignedInAdmin,
    current: Now,
    background: BackgroundTasks,
    notifier: Annotated[Notifier, Depends(get_notifier)],
) -> PlatformUniversityOut:
    university_id = await _invoice_university(invoice_id)
    async with platform_session(university_id) as session:
        invoice = await billing.get_invoice(session, invoice_id)
        recipients = await billing.send_invoice(session, _actor(signed_in), invoice, current.date())
        university = await service.get_university(session, university_id)
        message = {
            "university": university.name,
            "number": invoice.number,
            "amount": f"{invoice.amount:,.2f}",
            "currency": invoice.currency,
            "period": f"{invoice.period_start.isoformat()} to {invoice.period_end.isoformat()}",
            "due_on": invoice.due_on.isoformat() if invoice.due_on else "on receipt",
        }
        result = await service.university_detail(session, university_id)
    view = f"{get_settings().public_url}/admin?tab=plan"
    for to in recipients:
        background.add_task(deliver, notifier, emails.invoice(to, view_url=view, **message))
    return result


@router.post("/invoices/{invoice_id}/paid", response_model=PlatformUniversityOut, response_model_by_alias=True)
async def mark_paid(
    invoice_id: uuid.UUID, body: InvoicePaid, signed_in: PlatformSignedInAdmin
) -> PlatformUniversityOut:
    university_id = await _invoice_university(invoice_id)
    async with platform_session(university_id) as session:
        await billing.mark_paid(
            session, _actor(signed_in), await billing.get_invoice(session, invoice_id), body.paid_on
        )
        return await service.university_detail(session, university_id)


@router.post("/invoices/{invoice_id}/void", response_model=PlatformUniversityOut, response_model_by_alias=True)
async def void_invoice(invoice_id: uuid.UUID, signed_in: PlatformSignedInAdmin) -> PlatformUniversityOut:
    university_id = await _invoice_university(invoice_id)
    async with platform_session(university_id) as session:
        await billing.void_invoice(session, _actor(signed_in), await billing.get_invoice(session, invoice_id))
        return await service.university_detail(session, university_id)


# --- Activity (catalogue changes and Super Admin sign-ins; university changes are in each university's log) ---


@router.get("/activity", response_model=list[ActivityOut], response_model_by_alias=True)
async def activity(_: PlatformSignedInAdmin) -> list[ActivityOut]:
    async with platform_session() as session:
        rows = await session.execute(
            select(AuditLog).where(AuditLog.university_id.is_(None)).order_by(AuditLog.created_at.desc()).limit(200)
        )
        return [
            ActivityOut(id=str(e.id), at=e.created_at, actor=e.actor_label, action=e.action, target=e.target_id)
            for e in rows.scalars()
        ]


# --- Single sign-on per university (AUTH-3): set up by the Super Admin only ---


async def _university(session: AsyncSession, university_id: uuid.UUID) -> University:
    university = await session.get(University, university_id)
    if university is None:
        raise ApiError(404, "not_found")
    return university


@router.get("/universities/{university_id}/sso", response_model=SsoConfigOut | None, response_model_by_alias=True)
async def get_sso(university_id: uuid.UUID, _: PlatformSignedInAdmin, current: Now) -> SsoConfigOut | None:
    async with platform_session(university_id) as session:
        university = await _university(session, university_id)
        return await sso_service.config_out(session, university, get_settings(), current.date())


@router.put("/universities/{university_id}/sso", response_model=SsoConfigOut, response_model_by_alias=True)
async def save_sso(
    university_id: uuid.UUID, body: SsoConfigIn, signed_in: PlatformSignedInAdmin, current: Now
) -> SsoConfigOut:
    settings = get_settings()
    async with platform_session(university_id) as session:
        await _university(session, university_id)  # 404 before any outbound call
    issuer = sso_service.checked_issuer(body)
    try:
        # Outside any transaction: the issuer's discovery document, checked and frozen with the set-up.
        endpoints = await oidc.discover(body.provider, issuer, settings)
    except oidc.ConfigInvalid as invalid:
        raise ApiError(422, invalid.code) from None
    async with platform_session(university_id) as session:
        university = await _university(session, university_id)
        await sso_service.save(session, university, body, issuer, endpoints, _actor(signed_in), current, settings)
        result = await sso_service.config_out(session, university, settings, current.date())
    assert result is not None
    return result


@router.put("/universities/{university_id}/sso/mode", response_model=SsoConfigOut, response_model_by_alias=True)
async def set_sso_mode(
    university_id: uuid.UUID, body: SsoModeIn, signed_in: PlatformSignedInAdmin, current: Now
) -> SsoConfigOut:
    async with platform_session(university_id) as session:
        university = await _university(session, university_id)
        await sso_service.set_mode(session, university, body.mode, _actor(signed_in))
        result = await sso_service.config_out(session, university, get_settings(), current.date())
    assert result is not None
    return result


@router.delete("/universities/{university_id}/sso", status_code=204)
async def remove_sso(university_id: uuid.UUID, signed_in: PlatformSignedInAdmin) -> Response:
    async with platform_session(university_id) as session:
        university = await _university(session, university_id)
        await sso_service.remove(session, university, _actor(signed_in))
    return Response(status_code=204)
