"""EVD-1, EVD-2, ACC-1 and rule 3.6 through the HTTP API: upload checks, versions, deletion of files and text,
criterion links, framework import, permissions and tenant isolation, with audit entries (rule 3.4)."""

import io
import zipfile
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from tests.world import OWNER_URL, World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

PDF = b"%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n"
FRAMEWORK = {
    "code": "test-fw",
    "name": "Test framework",
    "body": "Test body",
    "version": "1.0",
    "criteria": [
        {"code": "T-1", "standard": "Governance", "title": "Mission approved", "weight": 2},
        {"code": "T-2", "standard": "Curriculum", "title": "Outcomes mapped"},
    ],
}


def docx() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", "<w:document/>")
    return buffer.getvalue()


FORM = {"title": "Quality policy", "type": "policy", "program": "BS Computer Science", "owner": "QA Office"}


async def upload(
    client: httpx.AsyncClient, csrf: str, name: str = "policy.pdf", data: bytes = PDF, **form: str
) -> httpx.Response:
    return await client.post(
        "/v1/evidence", data={**FORM, **form}, files={"file": (name, data)}, headers={"x-csrf-token": csrf}
    )


async def owner_rows(sql: str, **params: Any) -> list[Any]:
    engine = create_async_engine(OWNER_URL)
    async with engine.connect() as conn:
        rows = list((await conn.execute(text(sql), params)).all())
    await engine.dispose()
    return rows


@pytest.fixture
async def admin(world: World) -> AsyncIterator[tuple[httpx.AsyncClient, str]]:
    async with world.client() as client:
        yield client, await world.sign_in(client, "a-admin")


async def test_upload_stores_the_file_and_queues_processing(world: World, admin: tuple[httpx.AsyncClient, str]) -> None:
    client, csrf = admin
    response = await upload(client, csrf, expiresOn="2027-06-30", note="First")
    assert response.status_code == 201, response.text
    item = response.json()
    assert item["id"] == "EV-001" and item["processing"] == "queued" and item["language"] is None
    assert item["fileName"] == "policy.pdf" and item["expiresOn"] == "2027-06-30"
    assert [v["version"] for v in item["versions"]] == [1]

    [(key, kind, size)] = await owner_rows(
        "SELECT storage_key, kind, size_bytes FROM document_versions WHERE university_id = :u",
        u=world.universities["a"],
    )
    assert kind == "pdf" and size == len(PDF) and "policy" not in key
    assert (get_settings().files_root / key).read_bytes() == PDF
    [(kind_, payload)] = await owner_rows(
        "SELECT kind, payload FROM jobs WHERE university_id = :u", u=world.universities["a"]
    )
    assert kind_ == "process_document" and set(payload) == {"version_id"}
    actions = {
        row[0]
        for row in await owner_rows("SELECT action FROM audit_log WHERE university_id = :u", u=world.universities["a"])
    }
    assert "evidenceUploaded" in actions


async def test_type_and_size_are_checked_from_the_content(
    admin: tuple[httpx.AsyncClient, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    client, csrf = admin
    assert (await upload(client, csrf, "tool.exe", b"MZ...")).json()["error"] == "file_type_not_allowed"
    assert (await upload(client, csrf, "page.pdf", b"<html><script>")).json()["error"] == "file_content_mismatch"
    assert (await upload(client, csrf, "renamed.docx", PDF)).json()["error"] == "file_content_mismatch"
    assert (await upload(client, csrf, "empty.pdf", b"")).status_code == 422
    assert (await upload(client, csrf, "syllabus.docx", docx())).status_code == 201
    monkeypatch.setattr(get_settings(), "max_upload_mb", 1)
    big = await upload(client, csrf, "big.pdf", PDF + b"0" * (1024 * 1024))
    assert big.status_code == 413 and big.json() == {"error": "file_too_large"}
    missing = await upload(client, csrf, title="")
    assert missing.status_code == 422 and missing.json()["fields"] == ["title"]


async def test_uploads_need_the_edit_right_and_csrf(world: World) -> None:
    async with world.client() as client:
        csrf = await world.sign_in(client, "b-admin")  # University Admin: administers, does not edit records
        assert (await upload(client, csrf)).json() == {"error": "forbidden"}
    async with world.client() as client:
        await world.sign_in(client, "b-faculty")
        assert (await upload(client, "wrong")).json() == {"error": "csrf_invalid"}


async def test_another_university_cannot_see_or_change_evidence(
    world: World, admin: tuple[httpx.AsyncClient, str]
) -> None:
    client, csrf = admin
    assert (await upload(client, csrf)).status_code == 201
    async with world.client() as other:
        other_csrf = await world.sign_in(other, "b-faculty")
        headers = {"x-csrf-token": other_csrf}
        assert (await other.get("/v1/evidence")).json() == []
        assert (await other.get("/v1/evidence/EV-001")).json() == {"error": "evidence_not_found"}
        assert (await other.get("/v1/evidence/EV-001/text")).status_code == 404
        assert (await other.delete("/v1/evidence/EV-001", headers=headers)).status_code == 404
        version = await other.post(
            "/v1/evidence/EV-001/versions", data={"owner": "x"}, files={"file": ("v.pdf", PDF)}, headers=headers
        )
        assert version.status_code == 404
        # Codes are per university: B's first document is also EV-001, and is B's own.
        mine = await upload(other, other_csrf, title="B policy")
        assert mine.json()["id"] == "EV-001" and mine.json()["title"] == "B policy"
    assert (await client.get("/v1/evidence/EV-001")).json()["title"] == "Quality policy"


async def test_versions_keep_history_and_queue_processing(world: World, admin: tuple[httpx.AsyncClient, str]) -> None:
    client, csrf = admin
    await upload(client, csrf)
    response = await client.post(
        "/v1/evidence/EV-001/versions",
        data={"owner": "New owner", "note": "Revised"},
        files={"file": ("policy-v2.docx", docx())},
        headers={"x-csrf-token": csrf},
    )
    assert response.status_code == 201, response.text
    item = response.json()
    assert [v["version"] for v in item["versions"]] == [1, 2] and item["fileName"] == "policy-v2.docx"
    assert item["owner"] == "New owner" and item["processing"] == "queued"
    jobs = await owner_rows("SELECT count(*) FROM jobs WHERE university_id = :u", u=world.universities["a"])
    assert jobs[0][0] == 2


async def test_delete_removes_rows_text_and_files(world: World, admin: tuple[httpx.AsyncClient, str]) -> None:
    client, csrf = admin
    await upload(client, csrf)
    [(version_id, key)] = await owner_rows(
        "SELECT id, storage_key FROM document_versions WHERE university_id = :u", u=world.universities["a"]
    )
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO chunks (university_id, version_id, ordinal, text) VALUES (:u, :v, 0, 'sample text')"),
            {"u": world.universities["a"], "v": version_id},
        )
    await engine.dispose()
    path: Path = get_settings().files_root / key
    assert path.exists()
    assert (await client.delete("/v1/evidence/EV-001", headers={"x-csrf-token": csrf})).status_code == 204
    assert not path.exists()
    for table in ("documents", "document_versions", "chunks"):
        count = await owner_rows(f"SELECT count(*) FROM {table} WHERE university_id = :u", u=world.universities["a"])  # noqa: S608
        assert count[0][0] == 0, table
    actions = {
        row[0]
        for row in await owner_rows("SELECT action FROM audit_log WHERE university_id = :u", u=world.universities["a"])
    }
    assert "evidenceDeleted" in actions


async def test_frameworks_import_versioned_and_isolated(world: World, admin: tuple[httpx.AsyncClient, str]) -> None:
    client, csrf = admin
    created = await client.post("/v1/frameworks", json=FRAMEWORK, headers={"x-csrf-token": csrf})
    assert created.status_code == 201, created.text
    assert created.json()["criteriaCount"] == 2 and [c["code"] for c in created.json()["criteria"]] == ["T-1", "T-2"]
    again = await client.post("/v1/frameworks", json=FRAMEWORK, headers={"x-csrf-token": csrf})
    assert again.status_code == 409 and again.json() == {"error": "framework_version_exists"}
    newer = await client.post("/v1/frameworks", json={**FRAMEWORK, "version": "2.0"}, headers={"x-csrf-token": csrf})
    assert newer.status_code == 201
    duplicate_codes = {**FRAMEWORK, "version": "3.0", "criteria": [FRAMEWORK["criteria"][0]] * 2}  # type: ignore[index]
    assert (
        await client.post("/v1/frameworks", json=duplicate_codes, headers={"x-csrf-token": csrf})
    ).status_code == 422
    async with world.client() as other:
        other_csrf = await world.sign_in(other, "b-faculty")
        assert (await other.get("/v1/frameworks")).json() == []
        refused = await other.post("/v1/frameworks", json=FRAMEWORK, headers={"x-csrf-token": other_csrf})
        assert refused.json() == {"error": "forbidden"}


async def test_criterion_links_are_audited_and_stay_inside_the_university(
    world: World, admin: tuple[httpx.AsyncClient, str]
) -> None:
    client, csrf = admin
    headers = {"x-csrf-token": csrf}
    await upload(client, csrf)
    criterion = (await client.post("/v1/frameworks", json=FRAMEWORK, headers=headers)).json()["criteria"][0]
    linked = await client.post("/v1/evidence/EV-001/tags", json={"criterionId": criterion["id"]}, headers=headers)
    assert linked.status_code == 201, linked.text
    [tag] = linked.json()["tags"]
    assert tag["criterionId"] == "T-1" and tag["status"] == "accepted" and tag["source"] == "manual"
    rejected = await client.patch(f"/v1/evidence/EV-001/tags/{tag['id']}", json={"status": "rejected"}, headers=headers)
    assert rejected.json()["tags"][0]["status"] == "rejected"

    async with world.client() as other:
        other_headers = {"x-csrf-token": await world.sign_in(other, "b-faculty")}
        await upload(other, other_headers["x-csrf-token"])
        # B links its own document to A's criterion id: the criterion is invisible to B.
        cross = await other.post(
            "/v1/evidence/EV-001/tags", json={"criterionId": criterion["id"]}, headers=other_headers
        )
        assert cross.status_code == 404 and cross.json() == {"error": "criterion_not_found"}
        foreign_tag = await other.patch(
            f"/v1/evidence/EV-001/tags/{tag['id']}", json={"status": "accepted"}, headers=other_headers
        )
        assert foreign_tag.json() == {"error": "tag_not_found"}

    actions = [
        row[0]
        for row in await owner_rows("SELECT action FROM audit_log WHERE university_id = :u", u=world.universities["a"])
    ]
    assert {"frameworkImported", "evidenceLinked", "tagRejected"} <= set(actions)


async def test_extracted_text_is_returned_per_page(world: World, admin: tuple[httpx.AsyncClient, str]) -> None:
    client, csrf = admin
    await upload(client, csrf)
    [(version_id,)] = await owner_rows(
        "SELECT id FROM document_versions WHERE university_id = :u", u=world.universities["a"]
    )
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        for ordinal, page, body in ((0, 1, "first"), (1, 1, "second"), (2, 2, "third")):
            await conn.execute(
                text("INSERT INTO chunks (university_id, version_id, ordinal, page, text) VALUES (:u, :v, :o, :p, :t)"),
                {"u": world.universities["a"], "v": version_id, "o": ordinal, "p": page, "t": body},
            )
    await engine.dispose()
    result = (await client.get("/v1/evidence/EV-001/text")).json()
    assert result["pages"] == [{"page": 1, "text": "first\nsecond"}, {"page": 2, "text": "third"}]
