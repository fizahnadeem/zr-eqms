"""Sign-in with single-use emailed links (AUTH-1). Every failure gives the same answer, so nobody can learn
whether an address is invited. Adapted from the recruitment-screening agent."""

import ipaddress
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response

from app.adapters.notifier import Notifier, deliver
from app.core.config import get_settings
from app.core.errors import ApiError, rate_limited
from app.core.plans import plan_for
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
from app.schemas.auth import DevUser, LinkRequest, LinkRequested, Me, VerifyRequest
from app.services import auth as auth_service
from app.services import emails
from app.services import sso as sso_service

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
        data_mode=principal.data_mode,
        plan=principal.plan,
        features=sorted(plan_for(principal.plan).features),
        csrf_token=csrf_token,
    )


def _limit(limiter: RateLimiter, keys: list[tuple[str, int]]) -> None:
    window = get_settings().rate_limit_window_seconds
    if not all(limiter.allow(key, limit, window) for key, limit in keys):
        raise rate_limited(window)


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
            found = await auth_service.eligible_user(session, email, current)
            # Under required single sign-on only the break-glass roles get a link (AUTH-3). The answer below is
            # the same either way, so it reveals neither an invitation nor a role.
            if found is not None and await sso_service.link_allowed(session, *found):
                lifetime = timedelta(minutes=settings.login_link_minutes)
                token = await auth_service.issue_login_token(session, found[0], current, lifetime)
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
    return _signed_in(response, issued)


def _signed_in(response: Response, issued: auth_service.IssuedSession) -> Me:
    set_session_cookie(response, issued, get_settings().session_max_hours)
    return _me(get_principal(issued.signed_in), issued.csrf_token)


def set_session_cookie(response: Response, issued: auth_service.IssuedSession, hours: int) -> None:
    settings = get_settings()
    response.set_cookie(
        session_cookie_name(settings),
        issued.session_token,
        max_age=hours * 3600,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/",
    )


# Docker's bridge networks (the default address pools are in 172.16/12). A port published on 127.0.0.1 reaches Caddy
# from the network's gateway: 172.27.0.1 measured on Docker Desktop for Windows (security re-review, 2026-12).
DOCKER_BRIDGES = (ipaddress.ip_network("172.16.0.0/12"),)


def local_client(address: str) -> bool:
    """Defence in depth only. The caller as Caddy saw it: a loopback address or a Docker bridge gateway. Docker
    Desktop delivers LAN connections from the same gateway, so this cannot tell this computer from the LAN; the
    real protection is the loopback bind (CADDY_BIND_ADDRESS=127.0.0.1, required by dev_sign_in_enabled). Home and
    office ranges (10/8, 192.168/16) and anything public or unreadable are refused."""
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    return ip.is_loopback or any(ip in network for network in DOCKER_BRIDGES)


def _dev_only(request: Request) -> None:
    # Two guards (security review): the configuration (flag, *.localhost address, outbox email, loopback bind) and,
    # as defence in depth, the caller.
    if not get_settings().dev_sign_in_enabled or not local_client(client_ip(request)):
        raise ApiError(404, "not_found")


@router.get("/dev-sign-in", response_model=list[DevUser], response_model_by_alias=True)
async def dev_users(request: Request, current: Now) -> list[DevUser]:
    """Local testing only (DEV_SIGN_IN): the people a tester can sign in as with one click."""
    _dev_only(request)
    async with auth_session() as session:
        users = await auth_service.dev_users(session, current)
    return [DevUser(email=user.email, name=user.name, role=str(user.role)) for user in users]


@router.post("/dev-sign-in", response_model=Me, response_model_by_alias=True)
async def dev_sign_in(body: LinkRequest, request: Request, response: Response, current: Now) -> Me:
    """Local testing only: issues and redeems a sign-in link at once, so the session and audit are the real ones."""
    _dev_only(request)
    settings = get_settings()
    email = normalize_email(body.email)
    async with auth_session() as session:
        found = await auth_service.eligible_user(session, email, current) if email else None
        if found is None:
            raise ApiError(400, "link_invalid")
        token = await auth_service.issue_login_token(session, found[0], current, timedelta(minutes=1))
        await session.flush()
        issued = await auth_service.redeem_login_token(session, token, current, session_policy(settings))
    if issued is None:
        raise ApiError(400, "link_invalid")
    return _signed_in(response, issued)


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
