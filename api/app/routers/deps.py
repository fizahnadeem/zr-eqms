"""Who is calling and what they may do (rule 3.4: proxy secret, session, permission, university on every request).

The proxy secret is checked by middleware before any of this runs.
"""

from collections.abc import Callable, Coroutine
from datetime import datetime, timedelta
from typing import Annotated, Any

from fastapi import Depends, Header, Request

from app.adapters.notifier import Notifier, OutboxNotifier
from app.adapters.smtp import SmtpNotifier
from app.core.clock import get_clock
from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.core.permissions import Right, Role, has_right
from app.core.plans import Feature, has_feature, has_governance
from app.core.principal import Principal
from app.core.ratelimit import RateLimiter
from app.db.session import auth_session
from app.services import auth as auth_service
from app.services import pilot as pilot_service
from app.services import platform_auth
from app.services.auth import SessionPolicy, SignedIn

SECURE_COOKIE = "__Host-eqms_session"  # Secure and host-only: the normal case
INSECURE_COOKIE = "eqms_session"  # plain-HTTP local runs only (SESSION_COOKIE_SECURE=false)
CLIENT_IP_HEADER = "x-proxy-client-ip"  # set by the web proxy; trusted because the proxy secret was verified


def session_cookie_name(settings: Settings) -> str:
    return SECURE_COOKIE if settings.session_cookie_secure else INSECURE_COOKIE


def session_policy(settings: Settings) -> SessionPolicy:
    return SessionPolicy(
        idle=timedelta(minutes=settings.session_idle_minutes), absolute=timedelta(hours=settings.session_max_hours)
    )


def sso_session_policy(settings: Settings) -> SessionPolicy:
    """Single sign-on sessions (AUTH-3): the same idle limit, a shorter absolute one (SSO_SESSION_MAX_HOURS)."""
    return SessionPolicy(
        idle=timedelta(minutes=settings.session_idle_minutes), absolute=timedelta(hours=settings.sso_session_max_hours)
    )


SSO_SECURE_COOKIE = "__Host-eqms_sso"  # binds a started SSO sign-in to this browser, 10 minutes
SSO_INSECURE_COOKIE = "eqms_sso"


def sso_cookie_name(settings: Settings) -> str:
    return SSO_SECURE_COOKIE if settings.session_cookie_secure else SSO_INSECURE_COOKIE


def now(request: Request) -> datetime:
    return get_clock(request)()


Now = Annotated[datetime, Depends(now)]


def client_ip(request: Request) -> str:
    return request.headers.get(CLIENT_IP_HEADER, "").strip() or (request.client.host if request.client else "unknown")


def get_rate_limiter(request: Request) -> RateLimiter:
    if getattr(request.app.state, "rate_limiter", None) is None:
        request.app.state.rate_limiter = RateLimiter()
    limiter: RateLimiter = request.app.state.rate_limiter
    return limiter


def build_notifier(settings: Settings) -> Notifier:
    if settings.notifier == "smtp":
        return SmtpNotifier(
            settings.smtp_host,
            settings.smtp_port,
            settings.smtp_user,
            settings.smtp_password.get_secret_value(),
            settings.mail_from,
            settings.smtp_security,
        )
    return OutboxNotifier(settings.outbox_path)


def get_notifier(request: Request) -> Notifier:
    if getattr(request.app.state, "notifier", None) is None:
        request.app.state.notifier = build_notifier(get_settings())
    notifier: Notifier = request.app.state.notifier
    return notifier


async def get_signed_in(request: Request, current: Now) -> SignedIn:
    settings = get_settings()
    async with auth_session() as session:
        signed_in = await auth_service.resolve_session(
            session, request.cookies.get(session_cookie_name(settings)), current, session_policy(settings)
        )
    if signed_in is None:
        raise ApiError(401, "unauthenticated")
    return signed_in


SignedInUser = Annotated[SignedIn, Depends(get_signed_in)]


def get_principal(signed_in: SignedInUser) -> Principal:
    user, university = signed_in.user, signed_in.university
    expiries = [value for value in (user.access_expires_at, university.access_expires_at) if value is not None]
    return Principal(
        user_id=user.id,
        university_id=university.id,
        university_name=university.name,
        role=Role(user.role),
        email=user.email,
        name=user.name,
        access_expires_at=min(expiries) if expiries else None,
        data_mode=pilot_service.data_mode(get_settings(), university.real_data_since),
        plan=university.plan,
    )


CurrentPrincipal = Annotated[Principal, Depends(get_principal)]


def csrf_protect(
    request: Request, signed_in: SignedInUser, x_csrf_token: Annotated[str | None, Header()] = None
) -> None:
    """Every state-changing request of a signed-in user echoes the session's CSRF token in X-CSRF-Token."""
    if request.method not in ("GET", "HEAD", "OPTIONS") and not auth_service.csrf_ok(signed_in, x_csrf_token):
        raise ApiError(403, "csrf_invalid")


def require(right: Right) -> Callable[[Principal], Coroutine[Any, Any, Principal]]:
    async def check(principal: CurrentPrincipal) -> Principal:
        if not has_right(principal.role, right):
            raise ApiError(403, "forbidden")
        return principal

    return check


Administrator = Annotated[Principal, Depends(require(Right.ADMINISTER))]


def require_feature(feature: Feature) -> Callable[[Principal], Coroutine[Any, Any, Principal]]:
    """The university's plan must include the feature (app/core/plans.py); otherwise 402 plan_required."""

    async def check(principal: CurrentPrincipal) -> Principal:
        if not has_feature(principal.plan, feature):
            raise ApiError(402, "plan_required")
        return principal

    return check


async def require_governance(principal: CurrentPrincipal) -> Principal:
    """Governance and vendors follow GOVERNANCE_FEATURE (app/core/plans.py); otherwise 402 plan_required."""
    if not has_governance(principal.plan):
        raise ApiError(402, "plan_required")
    return principal


# --- The Super Admin (REG-1): its own cookie and sessions, no university ---

PLATFORM_SECURE_COOKIE = "__Host-eqms_platform"
PLATFORM_INSECURE_COOKIE = "eqms_platform"


def platform_cookie_name(settings: Settings) -> str:
    return PLATFORM_SECURE_COOKIE if settings.session_cookie_secure else PLATFORM_INSECURE_COOKIE


async def get_platform_signed_in(request: Request, current: Now) -> platform_auth.PlatformSignedIn:
    settings = get_settings()
    async with auth_session() as session:
        signed_in = await platform_auth.resolve_session(
            session, request.cookies.get(platform_cookie_name(settings)), current, session_policy(settings)
        )
    if signed_in is None:
        raise ApiError(401, "unauthenticated")
    return signed_in


PlatformSignedInAdmin = Annotated[platform_auth.PlatformSignedIn, Depends(get_platform_signed_in)]


def platform_csrf_protect(
    request: Request, signed_in: PlatformSignedInAdmin, x_csrf_token: Annotated[str | None, Header()] = None
) -> None:
    if request.method not in ("GET", "HEAD", "OPTIONS") and not platform_auth.csrf_ok(signed_in, x_csrf_token):
        raise ApiError(403, "csrf_invalid")
