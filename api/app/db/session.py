"""Engines and sessions.

Two database roles, two engines:
* eqms_app: tenant_session() scopes each transaction to one university, so row-level security applies.
* eqms_auth: auth_session() for sign-in and session checks only (AUTH_DATABASE_URL).
"""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings

_makers: dict[str, async_sessionmaker[AsyncSession]] = {}
_engines: dict[str, AsyncEngine] = {}


def _maker(kind: str) -> async_sessionmaker[AsyncSession]:
    if kind not in _makers:
        settings = get_settings()
        url = settings.database_url if kind == "app" else settings.auth_database_url
        if not url:
            raise RuntimeError("AUTH_DATABASE_URL is not set")
        # hide_parameters: SQL errors never carry the bound values (emails, names) into a traceback or log (rule 3.2.4).
        engine = create_async_engine(
            url, pool_size=settings.database_pool_size, max_overflow=2, pool_pre_ping=True, hide_parameters=True
        )
        _engines[kind] = engine
        _makers[kind] = async_sessionmaker(engine, expire_on_commit=False)
    return _makers[kind]


async def dispose_engine() -> None:
    for engine in _engines.values():
        await engine.dispose()
    _engines.clear()
    _makers.clear()


@asynccontextmanager
async def tenant_session(university_id: uuid.UUID) -> AsyncIterator[AsyncSession]:
    """One transaction scoped to a university. Row-level security hides every other university's rows.

    set_config(..., true) is transaction-local, so the setting never leaks to the next pooled connection.
    """
    async with _maker("app")() as session, session.begin():
        await session.execute(
            text("SELECT set_config('app.university_id', :university_id, true)"),
            {"university_id": str(university_id)},
        )
        yield session


@asynccontextmanager
async def system_session() -> AsyncIterator[AsyncSession]:
    """Unscoped transaction for platform tables and health checks. Tenant rows stay hidden."""
    async with _maker("app")() as session, session.begin():
        yield session


@asynccontextmanager
async def platform_session(university_id: uuid.UUID | None = None) -> AsyncIterator[AsyncSession]:
    """Transaction for a verified Super Admin (REG-1): app.platform = 'on' opens the regulator catalogue and the
    allocations (migration 0010). With university_id it also acts inside that one university, under its own
    row-level security, to copy frameworks and invite its first administrator. Call only after the Super Admin
    session was checked (routers/platform.py)."""
    async with _maker("app")() as session, session.begin():
        await session.execute(text("SELECT set_config('app.platform', 'on', true)"))
        if university_id is not None:
            await session.execute(
                text("SELECT set_config('app.university_id', :university_id, true)"),
                {"university_id": str(university_id)},
            )
        yield session


@asynccontextmanager
async def auth_session() -> AsyncIterator[AsyncSession]:
    """Transaction as eqms_auth: sign-in links, sessions and user lookup by email or session."""
    async with _maker("auth")() as session, session.begin():
        yield session
