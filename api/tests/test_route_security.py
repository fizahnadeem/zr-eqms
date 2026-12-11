"""Security review (phase 9): every API route is checked from the app's own route table, so a new route cannot
quietly skip sign-in or CSRF. Public routes are listed here by name, each with its reason. Since phase 10 the
Super Admin console (/v1/platform) has its own session and CSRF check, and must never accept a university session."""

import inspect
from collections.abc import Callable, Iterator
from typing import Any

from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute

from app.core.config import get_settings
from app.core.logging import logged_path
from app.main import create_app
from app.routers.deps import (
    csrf_protect,
    get_platform_signed_in,
    get_principal,
    get_signed_in,
    platform_csrf_protect,
)

MUTATING = {"POST", "PUT", "PATCH", "DELETE"}

# Routes that work without a session, and why.
PUBLIC: dict[tuple[str, str], str] = {
    ("GET", "/health"): "liveness probe, returns no data",
    ("GET", "/v1/status"): "which adapters are configured, no tenant data",
    ("POST", "/v1/auth/link"): "requests a sign-in link; rate limited, same answer for known and unknown emails",
    ("POST", "/v1/auth/verify"): "exchanges a single-use link token for a session; rate limited",
    ("GET", "/v1/auth/dev-sign-in"): "local quick sign-in, refused unless DEV_SIGN_IN on a local site",
    ("POST", "/v1/auth/dev-sign-in"): "local quick sign-in, refused unless DEV_SIGN_IN on a local site",
    ("GET", "/v1/public/surveys/{token}"): "anonymous survey by unguessable link token",
    ("POST", "/v1/public/surveys/{token}/responses"): "anonymous survey answer; rate limited, no session to forge",
    ("GET", "/v1/public/transparency/{slug}"): "a university's published policies and committees; rate limited, "
    "the same 404 for unknown and switched-off pages",
    ("POST", "/v1/auth/sso/discover"): "whether an email's domain uses single sign-on; by domain only, rate limited",
    ("GET", "/v1/auth/sso/start"): "starts a single sign-on bound to this browser; rate limited, redirects only",
    ("GET", "/v1/auth/sso/callback"): "the identity provider's return; single-use state, browser cookie, PKCE and "
    "ID token checks before any session",
    ("POST", "/v1/platform/auth/link"): "requests a Super Admin sign-in link; rate limited, same answer for everyone",
    ("POST", "/v1/platform/auth/verify"): "link token plus authenticator code for a console session; rate limited",
}
PLATFORM = "/v1/platform/"

# Signed-in writes that need no CSRF token, and why.
NO_CSRF: dict[tuple[str, str], str] = {
    ("POST", "/v1/auth/csrf"): "issues a fresh CSRF token for the session; changes nothing else",
    ("POST", "/v1/platform/auth/csrf"): "issues a fresh CSRF token for the console session; changes nothing else",
}


# Phase 11, role scoping (services/scope.py): every route in these modules checks the caller's scope, or is listed
# here with the reason it does not need to.
SCOPED_MODULES = {"outcomes", "course_files", "academics", "evidence", "quality", "scoping"}
SCOPE_EXEMPT: dict[tuple[str, str], str] = {
    ("POST", "/v1/programs"): "programme import, Administrator only (whole university)",
    ("GET", "/v1/evidence/{code}/text"): "evidence reads are university-wide; changes are scoped",
    ("POST", "/v1/evidence/{code}/tags"): "scoped through _check_change",
    ("PATCH", "/v1/evidence/{code}/tags/{tag_id}"): "scoped through _check_change",
    ("DELETE", "/v1/evidence/{code}"): "scoped through _check_change",
    ("GET", "/v1/faculty"): "faculty profiles, Administer right (whole university)",
    ("GET", "/v1/faculty/me"): "the caller's own profile",
    ("PUT", "/v1/faculty/me"): "the caller's own profile",
    ("PUT", "/v1/faculty/{user_id}/workload-limit"): "Administer right (whole university)",
    ("GET", "/v1/actions"): "the quality loop is read university-wide; changes follow the audit's programme",
    ("GET", "/v1/audits"): "the quality loop is read university-wide; changes follow the audit's programme",
    ("GET", "/v1/findings"): "the quality loop is read university-wide; changes follow the audit's programme",
    ("GET", "/v1/findings/{finding_id}"): "the quality loop is read university-wide",
    ("GET", "/v1/criteria/{criterion_id}/self-study"): "accreditation self-study, university-wide",
    ("PUT", "/v1/criteria/{criterion_id}/self-study"): "accreditation self-study, university-wide",
    ("POST", "/v1/criteria/{criterion_id}/self-study/approve"): "accreditation self-study, Approve right",
    ("GET", "/v1/frameworks/{framework_id}/self-study"): "accreditation self-study, university-wide",
    ("GET", "/v1/kpis"): "KPIs are university-wide",
    ("POST", "/v1/kpis"): "KPIs are university-wide",
    ("POST", "/v1/kpis/{kpi_id}/values"): "KPIs are university-wide",
    ("PATCH", "/v1/kpis/{kpi_id}"): "KPIs are university-wide (Administrator)",
    ("POST", "/v1/kpis/{kpi_id}/retire"): "KPIs are university-wide (Administrator)",
    ("POST", "/v1/kpis/{kpi_id}/restore"): "KPIs are university-wide (Administrator)",
    ("GET", "/v1/action-owners"): "the university's account names, for picking an action owner",
    ("GET", "/v1/surveys"): "surveys are university-wide",
    ("POST", "/v1/surveys"): "surveys are university-wide",
    ("PUT", "/v1/surveys/{survey_id}"): "surveys are university-wide",
    ("GET", "/v1/surveys/{survey_id}/results"): "surveys are university-wide",
    ("POST", "/v1/surveys/{survey_id}/status"): "surveys are university-wide",
    ("GET", "/v1/colleges"): "college names, read by everyone signed in",
    ("GET", "/v1/instructors"): "teaching-role names for the picker, Review right; assigning is scoped",
    ("POST", "/v1/colleges"): "Administrator only (whole university)",
    ("PUT", "/v1/colleges/{college_id}"): "Administrator only (whole university)",
    ("DELETE", "/v1/colleges/{college_id}"): "Administrator only (whole university)",
    ("PUT", "/v1/programs/{program_id}/college"): "Administrator only (whole university)",
}


def calls(dependant: Dependant) -> Iterator[Callable[..., Any]]:
    for sub in dependant.dependencies:
        if sub.call is not None:
            yield sub.call
        yield from calls(sub)


def api_routes(entries: list[Any]) -> Iterator[APIRoute]:
    """FastAPI 0.165 keeps each included router as one entry; the routers here add no prefix when included, so
    the routes' own paths (with their APIRouter prefix and dependencies) are the served ones."""
    for entry in entries:
        if isinstance(entry, APIRoute):
            yield entry
        elif hasattr(entry, "original_router"):
            yield from api_routes(entry.original_router.routes)


def routes() -> list[tuple[str, str, set[Callable[..., Any]]]]:
    app = create_app(get_settings())
    found = []
    for route in api_routes(app.routes):
        used = set(calls(route.dependant))
        found.extend((method, route.path, used) for method in route.methods)
    return found


def test_the_route_table_is_not_empty() -> None:
    assert len(routes()) > 50


def test_every_private_route_needs_a_signed_in_person() -> None:
    open_routes = [
        (method, path)
        for method, path, used in routes()
        if (method, path) not in PUBLIC
        and (get_platform_signed_in if path.startswith(PLATFORM) else get_signed_in) not in used
    ]
    assert open_routes == []


def test_console_routes_never_take_a_university_session() -> None:
    mixed = [
        (method, path)
        for method, path, used in routes()
        if path.startswith(PLATFORM) and (get_signed_in in used or get_principal in used)
    ]
    assert mixed == []


def test_every_tenant_route_resolves_the_principal() -> None:
    """The principal carries the university, so tenant routes cannot run without it (RLS uses it)."""
    session_only = {("POST", "/v1/auth/logout")}
    missing = [
        (method, path)
        for method, path, used in routes()
        if (method, path) not in PUBLIC
        and (method, path) not in session_only
        and not path.startswith(PLATFORM)
        and get_principal not in used
    ]
    assert missing == []


def test_every_signed_in_write_checks_csrf() -> None:
    unprotected = [
        (method, path)
        for method, path, used in routes()
        if method in MUTATING
        and (method, path) not in PUBLIC
        and (method, path) not in NO_CSRF
        and (platform_csrf_protect if path.startswith(PLATFORM) else csrf_protect) not in used
    ]
    assert unprotected == []


def test_the_allowlists_name_real_routes() -> None:
    table = {(method, path) for method, path, _ in routes()}
    assert set(PUBLIC) <= table
    assert set(NO_CSRF) <= table


def scoped_routes() -> list[tuple[str, str, bool]]:
    app = create_app(get_settings())
    found = []
    for route in api_routes(app.routes):
        if route.endpoint.__module__.rsplit(".", 1)[-1] in SCOPED_MODULES:
            checks = "scope" in inspect.getsource(route.endpoint)
            found.extend((method, route.path, checks) for method in route.methods)
    return found


def test_every_route_in_a_scoped_area_checks_scope_or_says_why_not() -> None:
    found = scoped_routes()
    unchecked = [(m, p) for m, p, checks in found if not checks and (m, p) not in SCOPE_EXEMPT]
    assert unchecked == []
    assert set(SCOPE_EXEMPT) <= {(m, p) for m, p, _ in found}


def test_request_logs_never_carry_survey_tokens() -> None:
    assert logged_path("/v1/public/surveys/s3cr3t-token/responses") == "/v1/public/surveys/{token}/responses"
    assert logged_path("/v1/public/surveys/s3cr3t-token") == "/v1/public/surveys/{token}"
    assert logged_path("/v1/surveys/abc") == "/v1/surveys/abc"
