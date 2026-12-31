"""FastAPI entry point. Never exposed publicly: Caddy routes to web, and web calls this with the proxy secret."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.core.config import Settings, get_settings
from app.core.errors import install_error_handlers
from app.core.logging import RequestLogMiddleware, configure_logging, loop_exception_handler
from app.core.proxy_secret import ProxySecretMiddleware
from app.db.session import dispose_engine
from app.routers import (
    academics,
    ai,
    assistant,
    auth,
    course_files,
    criteria,
    dashboard,
    evidence,
    frameworks,
    governance,
    health,
    me,
    moodle,
    notifications,
    outcomes,
    pilot,
    plan,
    platform,
    public_surveys,
    public_transparency,
    quality,
    regulator,
    reports,
    risks,
    scoping,
    sso,
    strategy,
    users,
    workflows,
)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # Security review (M3): no exception repr from asyncio's default handler in the logs.
    loop = asyncio.get_running_loop()
    previous = loop.get_exception_handler()
    loop.set_exception_handler(loop_exception_handler)
    try:
        yield
        await dispose_engine()
    finally:
        loop.set_exception_handler(previous)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    problems = settings.real_data_problems()
    if problems:
        # Legal gate (phase 9): an installation allowed real data must be configured as a real site.
        raise RuntimeError("REAL_DATA_ALLOWED is set but: " + "; ".join(problems))
    if settings.dev_sign_in and not settings.loopback_bind:
        # Security review (L2): one-click sign-in only where Caddy answers this computer alone.
        raise RuntimeError("DEV_SIGN_IN is set but CADDY_BIND_ADDRESS is not a loopback address (127.0.0.1)")
    configure_logging(settings.log_level)

    app = FastAPI(
        title="zircomium EQMS API",
        version="0.1.0",
        lifespan=lifespan,
        # Interactive docs only in development; the API is private either way.
        docs_url="/docs" if settings.environment == "development" else None,
        redoc_url=None,
        openapi_url="/openapi.json" if settings.environment == "development" else None,
    )
    install_error_handlers(app)
    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(sso.auth_router)
    app.include_router(sso.router)
    app.include_router(users.router)
    app.include_router(scoping.router)
    app.include_router(evidence.router)
    app.include_router(frameworks.router)
    app.include_router(criteria.router)
    app.include_router(ai.router)
    app.include_router(dashboard.router)
    app.include_router(assistant.router)
    app.include_router(me.router)
    app.include_router(notifications.router)
    app.include_router(outcomes.router)
    app.include_router(course_files.router)
    app.include_router(academics.router)
    app.include_router(governance.router)
    app.include_router(quality.router)
    app.include_router(pilot.router)
    app.include_router(plan.router)
    app.include_router(regulator.router)
    app.include_router(platform.auth_router)
    app.include_router(platform.router)
    app.include_router(public_surveys.router)
    app.include_router(public_transparency.router)
    app.include_router(risks.router)
    app.include_router(strategy.router)
    app.include_router(reports.router)
    app.include_router(workflows.router)
    app.include_router(moodle.router)

    # Order: the request log wraps everything, so refused requests are logged too.
    app.add_middleware(ProxySecretMiddleware, secret=settings.proxy_secret.get_secret_value())
    app.add_middleware(RequestLogMiddleware)
    return app


app = create_app()
