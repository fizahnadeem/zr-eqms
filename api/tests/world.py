"""Two universities with users, against the throwaway eqms_test database (deploy/vm/scripts/test-backend.sh)."""

import os
import re
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.adapters.notifier import MemoryNotifier
from app.core.ratelimit import RateLimiter
from app.db.session import dispose_engine
from app.main import create_app
from app.models import UniversityRegulator
from app.schemas.frameworks import FrameworkImport
from app.schemas.regulators import RegulatorIn
from app.services import regulators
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

    async def set_plan(self, university: str, plan: str) -> None:
        """As the operator (the console's own path is tested in test_billing.py). Test universities start on
        enterprise, so feature gates stay out of the way of other tests."""
        owner = create_async_engine(OWNER_URL)
        async with owner.begin() as conn:
            await conn.execute(
                text("UPDATE universities SET plan = :p WHERE id = :u"), {"p": plan, "u": self.universities[university]}
            )
        await owner.dispose()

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

    def regulator_code(self, university: str) -> str:
        return f"t-{self.suffix}-{university}"

    async def framework(self, client: httpx.AsyncClient, university: str, body: dict[str, Any]) -> dict[str, Any]:
        """Stands in for the Super Admin (REG-1): the framework version is added to a test regulator allocated to
        the university and activated for it. Template codes carry the world's suffix (the catalogue is shared).
        Returns the university's copy as the API shows it to the signed-in client."""
        engine = create_async_engine(OWNER_URL)
        operator = regulators.Actor(None, "operator")
        code = self.regulator_code(university)
        async with AsyncSession(engine) as session, session.begin():
            try:
                regulator = await regulators.regulator_by_code(session, code)
            except Exception:
                regulator = await regulators.create_regulator(
                    session, operator, RegulatorIn(code=code, name=f"Test regulator {university}", region="Test")
                )
                session.add(
                    UniversityRegulator(
                        university_id=self.universities[university], regulator_id=regulator.id, is_primary=True
                    )
                )
                await session.flush()
            template = await regulators.import_template(
                session,
                operator,
                regulator.id,
                FrameworkImport.model_validate({**body, "code": self.template_code(body)}),
            )
            await regulators.set_framework_active(session, operator, self.universities[university], template.id, True)
        await engine.dispose()
        listed = (await client.get("/v1/frameworks")).json()
        return next(  # type: ignore[no-any-return]
            f for f in listed if f["code"] == self.template_code(body) and f["version"] == body["version"]
        )

    def template_code(self, body: dict[str, Any]) -> str:
        return f"{body['code']}-{self.suffix}"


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
                    text("INSERT INTO universities (name, slug, plan) VALUES (:n, :s, 'enterprise') RETURNING id"),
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
        # Universities created through the console in a test carry the suffix too (slug "<name>-<suffix>").
        await conn.execute(text("DELETE FROM universities WHERE slug LIKE :s"), {"s": f"%-{suffix}"})
        await conn.execute(text("DELETE FROM platform_admins WHERE email LIKE :e"), {"e": f"%-{suffix}@example.test"})
        await conn.execute(
            text(
                "DELETE FROM framework_templates WHERE regulator_id IN (SELECT id FROM regulators WHERE code LIKE :c)"
            ),
            {"c": f"t-{suffix}-%"},
        )
        await conn.execute(text("DELETE FROM regulators WHERE code LIKE :c"), {"c": f"t-{suffix}-%"})
    await owner.dispose()
    await dispose_engine()
