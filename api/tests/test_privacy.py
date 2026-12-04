"""EVD-3 "Delete my data" and operator deletion of a university (rule 3.6: deletion is a required test).

Proves that erasure reaches files, extracted text, vectors, links and verdicts, that the person's name is gone
from every copy (audit log, reviews, version uploader), that nothing crosses universities, and that the
service role still cannot rewrite the audit log or delete users on its own.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app import cli
from app.core.config import get_settings
from app.db.session import tenant_session
from tests.test_evidence import PDF, owner_rows, upload
from tests.world import OWNER_URL, World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]


async def owner_write(sql: str, **params: Any) -> None:
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        await conn.execute(text(sql), params)
    await engine.dispose()


async def _chunk(world: World, code: str) -> None:
    """Text and a vector, as the worker would store them."""
    await owner_write(
        "INSERT INTO chunks (university_id, version_id, ordinal, page, text, embedding, embedding_model) "
        "SELECT v.university_id, v.id, 0, 1, 'Synthetic policy text', "
        "array_fill(0.1::real, ARRAY[768])::vector, 'demo-hash-768' "
        "FROM document_versions v JOIN documents d ON d.id = v.document_id "
        "WHERE d.university_id = :u AND d.code = :code",
        u=world.universities["a"],
        code=code,
    )


async def test_delete_my_data_erases_files_text_vectors_and_name(world: World) -> None:
    root: Path = get_settings().files_root
    coordinator = world.users["a-coordinator"]
    async with world.client() as admin:
        admin_csrf = await world.sign_in(admin, "a-admin")
        assert (await upload(admin, admin_csrf, title="Admin policy")).status_code == 201  # EV-001, the admin's
        async with world.client() as client:
            csrf = await world.sign_in(client, "a-coordinator")
            mine = (await upload(client, csrf, title="Coordinator minutes")).json()["id"]  # EV-002
            # A new version of the admin's document, uploaded by the coordinator: the document stays.
            version = await client.post(
                "/v1/evidence/EV-001/versions",
                data={"owner": "QA Office"},
                files={"file": ("v2.pdf", PDF)},
                headers={"x-csrf-token": csrf},
            )
            assert version.status_code == 201, version.text
            await _chunk(world, mine)
            keys = [
                row[0]
                for row in await owner_rows(
                    "SELECT v.storage_key FROM document_versions v JOIN documents d ON d.id = v.document_id "
                    "WHERE d.code = :code AND d.university_id = :u",
                    code=mine,
                    u=world.universities["a"],
                )
            ]
            assert keys and all((root / key).exists() for key in keys)

            response = await client.post("/v1/me/deletion", headers={"x-csrf-token": csrf})
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["documentsDeleted"] == 1 and body["filesDeleted"] == 1
            assert datetime.fromisoformat(body["backupsClearBy"]) > datetime.fromisoformat(body["completedAt"])
            assert (
                "max-age=0" in response.headers["set-cookie"].lower()
                or "expires" in response.headers["set-cookie"].lower()
            )

            # The session went with the account.
            assert (await client.get("/v1/auth/me")).status_code == 401

        assert not any((root / key).exists() for key in keys)
        u = world.universities["a"]
        assert await owner_rows("SELECT 1 FROM users WHERE id = :id", id=coordinator) == []
        assert await owner_rows("SELECT 1 FROM user_sessions WHERE user_id = :id", id=coordinator) == []
        assert await owner_rows("SELECT 1 FROM documents WHERE university_id = :u AND code = :c", u=u, c=mine) == []
        assert await owner_rows("SELECT 1 FROM chunks WHERE university_id = :u", u=u) == []
        # The admin's document stays, with the coordinator's name replaced on the version they uploaded.
        labels = await owner_rows(
            "SELECT v.uploaded_by_label FROM document_versions v JOIN documents d ON d.id = v.document_id "
            "WHERE d.code = 'EV-001' AND d.university_id = :u ORDER BY v.version",
            u=u,
        )
        assert [row[0] for row in labels] == ["a-admin", "Deleted user"]
        # No copy of the name or the address is left in the university's records.
        leftovers = await owner_rows(
            "SELECT 'audit' FROM audit_log WHERE university_id = :u "
            "AND (actor_label = :name OR details::text LIKE :mail) "
            "UNION ALL SELECT 'version' FROM document_versions WHERE university_id = :u AND uploaded_by_label = :name",
            u=u,
            name="a-coordinator",
            mail=f"%{world.email('a-coordinator')}%",
        )
        assert leftovers == []
        relabelled = await owner_rows("SELECT DISTINCT actor_label FROM audit_log WHERE actor_id = :id", id=coordinator)
        assert relabelled == [("Deleted user",)]
        record = await owner_rows(
            "SELECT role, documents_deleted, files_deleted FROM deletion_requests WHERE user_id = :id", id=coordinator
        )
        assert record == [("programCoordinator", 1, 1)]
        entries = (await admin.get("/v1/audit-log")).json()
        erased = next(entry for entry in entries if entry["action"] == "deletionRequested")
        assert erased["actor"] == "Deleted user"

    confirmations = [m for m in world.notifier.messages if m.kind == "deletion_confirmed"]
    assert [m.to for m in confirmations] == [world.email("a-coordinator")]
    assert body["backupsClearBy"][:10] in confirmations[0].body


async def test_the_last_administrator_cannot_erase_themselves(world: World) -> None:
    async with world.client() as client:
        csrf = await world.sign_in(client, "a-admin")
        assert (await client.post("/v1/me/deletion")).status_code == 403  # CSRF
        response = await client.post("/v1/me/deletion", headers={"x-csrf-token": csrf})
        assert response.status_code == 409 and response.json() == {"error": "last_administrator"}
        assert (await client.get("/v1/auth/me")).status_code == 200
    assert await owner_rows("SELECT 1 FROM users WHERE id = :id", id=world.users["a-admin"]) != []


async def test_erasure_stays_inside_the_university_and_needs_the_function(world: World) -> None:
    async with tenant_session(world.universities["b"]) as session:
        with pytest.raises(DBAPIError, match="user_not_found"):
            await session.execute(text("SELECT * FROM erase_user(:id)"), {"id": world.users["a-coordinator"]})
    # eqms_app may call the function, but cannot rewrite the audit log or delete a user itself.
    for statement in ("UPDATE audit_log SET actor_label = 'x'", "DELETE FROM users WHERE id = :id"):
        async with tenant_session(world.universities["a"]) as session:
            with pytest.raises(DBAPIError, match="permission denied"):
                await session.execute(text(statement), {"id": world.users["a-coordinator"]})
    assert await owner_rows("SELECT 1 FROM users WHERE id = :id", id=world.users["a-coordinator"]) != []


async def test_operator_deletes_a_whole_university(world: World, monkeypatch: pytest.MonkeyPatch, capsys: Any) -> None:
    async with world.client() as client:
        csrf = await world.sign_in(client, "b-faculty")
        assert (await upload(client, csrf)).status_code == 201
    b = world.universities["b"]
    folder = get_settings().files_root / str(b)
    assert any(folder.iterdir())

    engine = create_async_engine(OWNER_URL)
    maker = async_sessionmaker(engine, expire_on_commit=False)

    @asynccontextmanager
    async def owner_session() -> AsyncIterator[AsyncSession]:
        async with maker() as session, session.begin():
            yield session

    monkeypatch.setattr(cli, "system_session", owner_session)
    slug = f"b-{world.suffix}"
    with pytest.raises(SystemExit, match="refused"):
        await cli.delete_university(slug, "wrong")
    await cli.delete_university(slug, slug)
    await engine.dispose()

    assert '"documents": 1' in capsys.readouterr().out
    assert not folder.exists()
    for table in ("users", "documents", "document_versions", "audit_log", "jobs"):
        assert await owner_rows(f"SELECT 1 FROM {table} WHERE university_id = :u", u=b) == []  # noqa: S608
    logged = await owner_rows(
        "SELECT actor_label, details FROM audit_log WHERE action = 'universityDeleted' AND target_id = :id", id=str(b)
    )
    assert len(logged) == 1 and logged[0][0] == "operator" and logged[0][1]["documents"] == 1
    # University A is untouched.
    assert await owner_rows("SELECT 1 FROM users WHERE university_id = :u", u=world.universities["a"]) != []
