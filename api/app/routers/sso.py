"""Single sign-on (AUTH-3): the public sign-in routes and the university's read-only view.

* ``POST /v1/auth/sso/discover``: whether an email's domain signs in with its university (by domain only).
* ``GET /v1/auth/sso/start``: starts a sign-in (state, nonce, PKCE) bound to this browser by a 10-minute cookie,
  then redirects to the identity provider.
* ``GET /v1/auth/sso/callback``: claims the started sign-in once, exchanges the code, checks the ID token, matches
  the invited account and opens a session; any refusal redirects to /sign-in/sso-refused with a short reason.
* ``GET /v1/sso``: the university's set-up, read-only, for its administrators.

The console's routes are in routers/platform.py. Clearing a person's link is in routers/users.py.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import RedirectResponse

from app.core.config import Settings, get_settings
from app.core.errors import rate_limited
from app.core.ratelimit import RateLimiter
from app.core.security import normalize_email
from app.db.session import auth_session, tenant_session
from app.routers.auth import set_session_cookie
from app.routers.deps import (
    Administrator,
    Now,
    client_ip,
    csrf_protect,
    get_rate_limiter,
    sso_cookie_name,
    sso_session_policy,
)
from app.schemas.sso import DiscoverRequest, DiscoverResult, SsoStateOut
from app.services import oidc
from app.services import sso as sso_service
from app.services.sso import SsoRefused

auth_router = APIRouter(prefix="/v1/auth/sso", tags=["auth"])
router = APIRouter(prefix="/v1", tags=["sso"], dependencies=[Depends(csrf_protect)])
Limiter = Annotated[RateLimiter, Depends(get_rate_limiter)]
LOGIN_COOKIE_SECONDS = sso_service.LOGIN_MINUTES * 60
# What the refusal page may say. Everything about an account stays "generic", so nothing reveals an invitation.
PUBLIC_REASONS = {"unverified": "unverified", "state": "expired", "busy": "busy", "unavailable": "unavailable"}


def _allowed(limiter: RateLimiter, key: str, limit: int) -> bool:
    return limiter.allow(key, limit, get_settings().rate_limit_window_seconds)


def _refused(reason: str, settings: Settings) -> RedirectResponse:
    response = RedirectResponse(f"/sign-in/sso-refused?reason={PUBLIC_REASONS.get(reason, 'generic')}", 303)
    _forget_login(response, settings)
    return response


def _forget_login(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        sso_cookie_name(settings), path="/", secure=settings.session_cookie_secure, httponly=True, samesite="lax"
    )


@auth_router.post("/discover", response_model=DiscoverResult, response_model_by_alias=True)
async def discover(body: DiscoverRequest, request: Request, limiter: Limiter) -> DiscoverResult:
    settings = get_settings()
    if not _allowed(limiter, f"sso:discover:ip:{client_ip(request)}", settings.rate_limit_per_ip * 3):
        raise rate_limited(settings.rate_limit_window_seconds)
    email = normalize_email(body.email)
    if email is None:
        return DiscoverResult(sso=None)
    async with auth_session() as session:
        return DiscoverResult(sso=await sso_service.discover(session, email))


@auth_router.get("/start")
async def start(request: Request, current: Now, limiter: Limiter, domain: str = "") -> Response:
    settings = get_settings()
    if not _allowed(limiter, f"sso:start:ip:{client_ip(request)}", settings.rate_limit_per_ip):
        return _refused("busy", settings)
    try:
        async with auth_session() as session:
            started = await sso_service.start(session, domain[:253], current, settings)
    except SsoRefused as refused:
        return _refused(refused.reason, settings)
    response = RedirectResponse(started.url, 302)
    response.set_cookie(
        sso_cookie_name(settings),
        started.browser_token,
        max_age=LOGIN_COOKIE_SECONDS,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/",
    )
    return response


@auth_router.get("/callback")
async def callback(
    request: Request, current: Now, limiter: Limiter, code: str = "", state: str = "", error: str = ""
) -> Response:
    settings = get_settings()
    if not _allowed(limiter, f"sso:callback:ip:{client_ip(request)}", settings.rate_limit_per_ip * 2):
        return _refused("busy", settings)
    try:
        async with auth_session() as session:
            redeemed = await sso_service.redeem(
                session, state[:200], request.cookies.get(sso_cookie_name(settings)), current, settings
            )
        if isinstance(redeemed, SsoRefused):
            raise redeemed  # after the claim committed
        if error:
            raise SsoRefused("provider_error", redeemed.university_id)
        try:
            token = await oidc.exchange_code(
                redeemed.provider,
                redeemed.client_secret,
                code,
                redeemed.verifier,
                sso_service.redirect_uri(settings),
                settings,
            )
            claims = await oidc.validate_id_token(token, redeemed.provider, redeemed.nonce_hash, current, settings)
        except oidc.TokenInvalid as invalid:
            raise SsoRefused(f"token_{invalid.reason}", redeemed.university_id) from None
        async with auth_session() as session:
            issued = await sso_service.sign_in(session, redeemed, claims, current, sso_session_policy(settings))
    except SsoRefused as refused:
        async with auth_session() as session:
            await sso_service.audit_refusal(session, refused)
        return _refused(refused.reason, settings)
    response = RedirectResponse("/dashboard", 303)
    set_session_cookie(response, issued, settings.sso_session_max_hours)
    _forget_login(response, settings)
    return response


@router.get("/sso", response_model=SsoStateOut, response_model_by_alias=True)
async def university_state(admin: Administrator) -> SsoStateOut:
    async with tenant_session(admin.university_id) as session:
        return await sso_service.state(session, admin.university_id, get_settings())
