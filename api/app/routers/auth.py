"""Sign-in with single-use emailed links (AUTH-1). Every failure gives the same answer, so nobody can learn
whether an address is invited. Adapted from the recruitment-screening agent."""

from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response

from app.adapters.notifier import Notifier, deliver
from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.principal import Principal
from app.core.ratelimit import RateLimiter
from app.core.security import email_ref, normalize_email
from app.db.session import auth_session
from app.routers.deps import (
    CurrentPrincipal,
    Now,
    SignedInUser,
    client_ip,
    csrf_protect,
    get_notifier,
    get_principal,
    get_rate_limiter,
    session_cookie_name,
    session_policy,
)
from app.schemas.auth import LinkRequest, LinkRequested, Me, VerifyRequest
from app.services import auth as auth_service
from app.services import emails

router = APIRouter(prefix="/v1/auth", tags=["auth"])
Limiter = Annotated[RateLimiter, Depends(get_rate_limiter)]


def _me(principal: Principal, csrf_token: str | None = None) -> Me:
    return Me(
        user_id=str(principal.user_id),
        email=principal.email,
        name=principal.name,
        role=principal.role.value,
        university_id=str(principal.university_id),
        university_name=principal.university_name,
        access_expires_at=principal.access_expires_at,
        csrf_token=csrf_token,
    )


def _limit(limiter: RateLimiter, keys: list[tuple[str, int]]) -> None:
    window = get_settings().rate_limit_window_seconds
    if not all(limiter.allow(key, limit, window) for key, limit in keys):
        raise ApiError(429, "rate_limited")


@router.post("/link", status_code=202, response_model=LinkRequested, response_model_by_alias=True)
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
    keys = [(f"link:ip:{client_ip(request)}", settings.rate_limit_per_ip)]
    if email:
        keys.append((f"link:email:{email_ref(email)}", settings.rate_limit_per_email))
    _limit(limiter, keys)
    token: str | None = None
    if email:
        async with auth_session() as session:
            user = await auth_service.eligible_user(session, email, current)
            if user is not None:
                lifetime = timedelta(minutes=settings.login_link_minutes)
                token = await auth_service.issue_login_token(session, user, current, lifetime)
    if email and token:
        # The token rides in the fragment, which browsers never send to servers or in Referer headers.
        link = f"{settings.public_url}/sign-in/verify#token={token}"
        background.add_task(deliver, notifier, emails.login_link(email, link, settings.login_link_minutes))
    return LinkRequested(link_minutes=settings.login_link_minutes)


@router.post("/verify", response_model=Me, response_model_by_alias=True)
async def verify(body: VerifyRequest, request: Request, response: Response, current: Now, limiter: Limiter) -> Me:
    settings = get_settings()
    _limit(limiter, [(f"verify:ip:{client_ip(request)}", settings.rate_limit_per_ip * 2)])
    async with auth_session() as session:
        issued = await auth_service.redeem_login_token(session, body.token, current, session_policy(settings))
    if issued is None:
        raise ApiError(400, "link_invalid")
    response.set_cookie(
        session_cookie_name(settings),
        issued.session_token,
        max_age=settings.session_max_hours * 3600,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/",
    )
    return _me(get_principal(issued.signed_in), issued.csrf_token)


@router.get("/me", response_model=Me, response_model_by_alias=True)
async def me(principal: CurrentPrincipal) -> Me:
    return _me(principal)


@router.post("/csrf", response_model=Me, response_model_by_alias=True)
async def refresh_csrf(signed_in: SignedInUser, principal: CurrentPrincipal) -> Me:
    """A new CSRF token after a page reload. The SameSite=Lax cookie keeps other sites from calling this."""
    async with auth_session() as session:
        csrf = await auth_service.rotate_csrf(session, signed_in)
    return _me(principal, csrf)


@router.post("/logout", status_code=204, dependencies=[Depends(csrf_protect)])
async def logout(signed_in: SignedInUser, current: Now) -> Response:
    settings = get_settings()
    async with auth_session() as session:
        await auth_service.end_session(session, signed_in, current)
    response = Response(status_code=204)
    response.delete_cookie(
        session_cookie_name(settings), path="/", secure=settings.session_cookie_secure, httponly=True, samesite="lax"
    )
    return response
