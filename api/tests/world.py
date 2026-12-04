"""Two universities with users, against the throwaway eqms_test database (deploy/vm/scripts/test-backend.sh)."""

import os
import re
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.adapters.notifier import MemoryNotifier
from app.core.ratelimit import RateLimiter
from app.db.session import dispose_engine
from app.main import create_app
from tests.conftest import TEST_SECRET

OWNER_URL = os.environ.get("TEST_OWNER_DATABASE_URL", "")
AUTH_URL = os.environ.get("TEST_AUTH_DATABASE_URL", "")
needs_database = pytest.mark.skipif(not (OWNER_URL and AUTH_URL), reason="needs the compose database")
if OWNER_URL and not OWNER_URL.rsplit("/", 1)[-1].endswith("_test"):
    raise RuntimeError("database tests run only against a *_test database (deploy/vm/scripts/test-backend.sh)")
TOKEN_RE = re.compile(r"#token=([A-Za-z0-9_-]+)")


@dataclass
class Clock:
    current: datetime = field(default_factory=lambda: datetime(2026, 12, 3, 9, 0, tzinfo=UTC))

    def __call__(self) -> datetime:
        return self.current

    def advance(self, **delta: float) -> None:
        self.current += timedelta(**delta)


@dataclass
class World:
    suffix: str
    universities: dict[str, uuid.UUID]
    users: dict[str, uuid.UUID]
    notifier: MemoryNotifier
    clock: Clock
    transport: httpx.ASGITransport

    def email(self, key: str) -> str:
        return f"{key}-{self.suffix}@example.test"

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=self.transport, base_url="http://api", headers={"x-proxy-secret": TEST_SECRET}
        )

    def last_token(self, to: str) -> str | None:
        for message in reversed(self.notifier.messages):
            if message.to == to and message.kind == "login_link":
                match = TOKEN_RE.search(message.body)
                return match.group(1) if match else None
        return None

    async def sign_in(self, client: httpx.AsyncClient, key: str) -> str:
        """Requests a link, follows it, and returns the CSRF token. The session cookie stays on the client."""
        email = self.email(key)
        assert (await client.post("/v1/auth/link", json={"email": email})).status_code == 202
        token = self.last_token(email)
        assert token, f"no link sent to {key}"
        response = await client.post("/v1/auth/verify", json={"token": token})
        assert response.status_code == 200, response.text
        csrf: str = response.json()["csrfToken"]
        return csrf


# key: (university, role, status)
USERS = {
    "a-admin": ("a", "qaDirector", "active"),
    "a-faculty": ("a", "faculty", "invited"),
    "a-suspended": ("a", "dean", "suspended"),
    "a-coordinator": ("a", "programCoordinator", "active"),
    "b-admin": ("b", "universityAdmin", "active"),
    "b-faculty": ("b", "faculty", "active"),
    "b-qa": ("b", "qaDirector", "active"),
}


@pytest.fixture
async def world() -> AsyncIterator[World]:
    owner = create_async_engine(OWNER_URL)
    suffix = uuid.uuid4().hex[:8]
    universities: dict[str, uuid.UUID] = {}
    users: dict[str, uuid.UUID] = {}
    async with owner.begin() as conn:
        for key in ("a", "b"):
            universities[key] = (
                await conn.execute(
                    text("INSERT INTO universities (name, slug) VALUES (:n, :s) RETURNING id"),
                    {"n": f"University {key.upper()}", "s": f"{key}-{suffix}"},
                )
            ).scalar_one()
        for key, (university, role, status) in USERS.items():
            users[key] = (
                await conn.execute(
                    text(
                        "INSERT INTO users (university_id, email, name, role, status) "
                        "VALUES (:u, :e, :n, :r, :s) RETURNING id"
                    ),
                    {
                        "u": universities[university],
                        "e": f"{key}-{suffix}@example.test",
                        "n": key,
                        "r": role,
                        "s": status,
                    },
                )
            ).scalar_one()
    app = create_app()
    notifier, clock = MemoryNotifier(), Clock()
    app.state.notifier, app.state.clock, app.state.rate_limiter = notifier, clock, RateLimiter()
    yield World(suffix, universities, users, notifier, clock, httpx.ASGITransport(app=app))
    async with owner.begin() as conn:
        await conn.execute(text("DELETE FROM universities WHERE id = ANY(:ids)"), {"ids": list(universities.values())})
    await owner.dispose()
    await dispose_engine()
