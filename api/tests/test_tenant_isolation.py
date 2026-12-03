"""Rule 3.6 required test: tenant isolation, enforced by PostgreSQL row-level security.

Run by deploy/vm/scripts/test-backend.sh against a throwaway eqms_test database, using
TEST_OWNER_DATABASE_URL (eqms_owner) and TEST_APP_DATABASE_URL (eqms_app).
Skipped when they are not set, so the unit run stays database-free.
"""

import os
import uuid
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from app.db.session import dispose_engine, tenant_session

OWNER_URL = os.environ.get("TEST_OWNER_DATABASE_URL")
APP_URL = os.environ.get("TEST_APP_DATABASE_URL")


def _is_test_database(url: str | None) -> bool:
    # These tests create and delete rows; never let them near a real database.
    return url is not None and url.rsplit("/", 1)[-1].split("?")[0].endswith("_test")


if OWNER_URL and not _is_test_database(OWNER_URL):
    raise RuntimeError("database tests run only against a *_test database (deploy/vm/scripts/test-backend.sh)")

pytestmark = pytest.mark.skipif(not (OWNER_URL and APP_URL), reason="needs the compose database")


@pytest.fixture
async def universities() -> AsyncIterator[tuple[uuid.UUID, uuid.UUID]]:
    assert OWNER_URL
    owner: AsyncEngine = create_async_engine(OWNER_URL)
    suffix = uuid.uuid4().hex[:8]
    async with owner.begin() as conn:
        ids = []
        for name in ("a", "b"):
            row = await conn.execute(
                text("INSERT INTO universities (name, slug) VALUES (:name, :slug) RETURNING id"),
                {"name": f"Isolation {name}", "slug": f"iso-{name}-{suffix}"},
            )
            university_id = row.scalar_one()
            ids.append(university_id)
            await conn.execute(
                text(
                    "INSERT INTO audit_log (university_id, actor_label, action, target_type, target_id) "
                    "VALUES (:u, 'test', 'evidenceUploaded', 'evidence', :target)"
                ),
                {"u": university_id, "target": f"EV-{name}"},
            )
    yield ids[0], ids[1]
    async with owner.begin() as conn:
        await conn.execute(text("DELETE FROM universities WHERE id = ANY(:ids)"), {"ids": ids})
    await owner.dispose()
    await dispose_engine()


async def test_a_university_sees_only_its_own_rows(universities: tuple[uuid.UUID, uuid.UUID]) -> None:
    first, second = universities
    async with tenant_session(first) as session:
        rows = (await session.execute(text("SELECT university_id, target_id FROM audit_log"))).all()
    assert rows and all(row.university_id == first for row in rows)
    assert second not in {row.university_id for row in rows}


async def test_no_university_context_sees_nothing(universities: tuple[uuid.UUID, uuid.UUID]) -> None:
    assert APP_URL
    engine = create_async_engine(APP_URL)
    async with engine.connect() as conn:
        count = (await conn.execute(text("SELECT count(*) FROM audit_log"))).scalar_one()
    await engine.dispose()
    assert count == 0


async def test_writing_into_another_university_is_refused(universities: tuple[uuid.UUID, uuid.UUID]) -> None:
    first, second = universities
    with pytest.raises(DBAPIError, match="row-level security"):
        async with tenant_session(first) as session:
            await session.execute(
                text(
                    "INSERT INTO audit_log (university_id, actor_label, action, target_type, target_id) "
                    "VALUES (:u, 'test', 'evidenceUploaded', 'evidence', 'EV-x')"
                ),
                {"u": second},
            )


@pytest.mark.parametrize("statement", ["UPDATE audit_log SET actor_label = 'x'", "DELETE FROM audit_log"])
async def test_audit_log_is_append_only(universities: tuple[uuid.UUID, uuid.UUID], statement: str) -> None:
    first, _ = universities
    with pytest.raises(DBAPIError, match="permission denied"):
        async with tenant_session(first) as session:
            await session.execute(text(statement))
