import base64
import os
from collections.abc import AsyncIterator

import pytest

# Tests run in the Linux dev image (see Dockerfile).
# Settings are read at import time: give tests their own values before importing the app.
TEST_SECRET = "test-proxy-secret-that-is-long-enough-000"
os.environ.setdefault("PROXY_SECRET", TEST_SECRET)
os.environ.setdefault("ENVIRONMENT", "test")
# Uploaded files go to a throwaway folder inside the test container.
os.environ.setdefault("FILES_ROOT", "/tmp/eqms-test-files")
# httpx does not send Secure cookies over the plain-HTTP test transport.
os.environ.setdefault("SESSION_COOKIE_SECURE", "false")
# A throwaway key for encrypted secrets (O-7, AUTH-3); real keys live only in deploy/vm/.env.
TEST_ENCRYPTION_KEY = base64.b64encode(b"eqms-test-only-key".ljust(32, b"0")).decode()
os.environ.setdefault("SECRET_ENCRYPTION_KEY", TEST_ENCRYPTION_KEY)
if os.environ.get("TEST_AUTH_DATABASE_URL"):
    os.environ.setdefault("AUTH_DATABASE_URL", os.environ["TEST_AUTH_DATABASE_URL"])
os.environ.setdefault(
    "DATABASE_URL",
    os.environ.get("TEST_APP_DATABASE_URL", "postgresql+psycopg://nobody:nothing@127.0.0.1:1/none"),
)

import httpx  # noqa: E402

from app.main import create_app  # noqa: E402


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://api") as http:
        yield http


@pytest.fixture
def auth() -> dict[str, str]:
    return {"x-proxy-secret": TEST_SECRET}
