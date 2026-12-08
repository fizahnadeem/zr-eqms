"""Phase 10, REG-1: the Super Admin's sign-in (link plus authenticator code), the regulator catalogue, universities
and allocation; a university sees and uses only what was allocated to it, and cannot import frameworks."""

import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core import encryption, totp
from app.core.config import get_settings
from tests.world import OWNER_URL, World, needs_database, world

__all__ = ["world"]

SECRET = totp.new_secret()
PDF = b"%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n"
FRAMEWORK = {
    "code": "reg-fw",
    "name": "Regulator framework",
    "body": "Test regulator",
    "version": "2026",
    "criteria": [
        {"code": "R-1", "standard": "Governance", "title": "Mission approved"},
        {"code": "R-2", "standard": "Teaching", "title": "Outcomes assessed"},
    ],
}


# --- Authenticator codes ---


def test_codes_follow_rfc_6238_and_work_once() -> None:
    # RFC 6238 appendix B, SHA-1 key "12345678901234567890", T = 59 s: 94287082 (8 digits), so 287082 for 6.
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"  # gitleaks:allow (public RFC 6238 test vector)
    moment = datetime.fromtimestamp(59, UTC)
    assert totp.code_for(secret, totp.step_at(moment)) == "287082"
    step = totp.verify(secret, "287082", moment, None)
    assert step == 1
    assert totp.verify(secret, "287082", moment, step) is None  # the same code twice
    assert totp.verify(secret, "000000", moment, None) is None
    assert totp.verify(secret, "28708", moment, None) is None
    assert totp.provisioning_uri(secret, "a@example.test").startswith("otpauth://totp/zircomium%20EQMS%3Aa%40")


# --- Helpers ---


async def add_super_admin(world: World) -> str:
    email = f"sa-{world.suffix}@example.test"
    engine = create_async_engine(OWNER_URL)
    admin_id = uuid.uuid4()
    stored = encryption.keyring(get_settings()).encrypt(SECRET, "totp", str(admin_id))
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO platform_admins (id, email, name, totp_secret) VALUES (:id, :e, 'Super Admin', :s)"),
            {"id": admin_id, "e": email, "s": stored},
        )
    await engine.dispose()
    return email


def code(world: World, offset: int = 0) -> str:
    return totp.code_for(SECRET, totp.step_at(world.clock.current) + offset)


async def platform_sign_in(world: World, client: httpx.AsyncClient, email: str, offset: int = 0) -> dict[str, str]:
    assert (await client.post("/v1/platform/auth/link", json={"email": email})).status_code == 202
    token = world.last_token(email)
    assert token
    response = await client.post("/v1/platform/auth/verify", json={"token": token, "code": code(world, offset)})
    assert response.status_code == 200, response.text
    return {"x-csrf-token": response.json()["csrfToken"]}


async def ok(response: httpx.Response, status: int = 200) -> Any:
    assert response.status_code == status, response.text
    return response.json()


# --- Sign-in ---


@needs_database
async def test_super_admin_signs_in_with_link_and_code_only(world: World) -> None:
    email = await add_super_admin(world)
    async with world.client() as client:
        # A wrong code uses the link up; the right code then needs a new link.
        assert (await client.post("/v1/platform/auth/link", json={"email": email})).status_code == 202
        token = world.last_token(email)
        assert token and "/platform/sign-in/verify#token=" in world.notifier.messages[-1].body
        wrong = await client.post("/v1/platform/auth/verify", json={"token": token, "code": "000000"})
        assert wrong.status_code == 400 and wrong.json() == {"error": "link_invalid"}
        again = await client.post("/v1/platform/auth/verify", json={"token": token, "code": code(world)})
        assert again.status_code == 400

        headers = await platform_sign_in(world, client, email)
        assert (await ok(await client.get("/v1/platform/auth/me")))["email"] == email
        # The console session is not a university session, and the reverse.
        assert (await client.get("/v1/auth/me")).status_code == 401
        no_csrf = await client.post("/v1/platform/regulators", json={"code": "x-1", "name": "X", "region": "Y"})
        assert no_csrf.json() == {"error": "csrf_invalid"}
        assert (await client.post("/v1/platform/auth/logout", headers=headers)).status_code == 204
        assert (await client.get("/v1/platform/auth/me")).status_code == 401

    async with world.client() as client:
        # The same code cannot be used for a second sign-in.
        assert (await client.post("/v1/platform/auth/link", json={"email": email})).status_code == 202
        token = world.last_token(email)
        reused = await client.post("/v1/platform/auth/verify", json={"token": token, "code": code(world)})
        assert reused.status_code == 400

    async with world.client() as university:
        await world.sign_in(university, "a-admin")
        assert (await university.get("/v1/platform/regulators")).status_code == 401
        assert (await university.get("/v1/platform/auth/me")).status_code == 401

    # Unknown addresses get the same answer and no email.
    sent = len(world.notifier.messages)
    async with world.client() as client:
        assert (await client.post("/v1/platform/auth/link", json={"email": "nobody@example.test"})).status_code == 202
    assert len(world.notifier.messages) == sent


# --- Catalogue, universities and allocation ---


@needs_database
async def test_universities_use_only_their_allocated_regulators(world: World) -> None:
    email = await add_super_admin(world)
    console = world.client()
    headers = await platform_sign_in(world, console, email)

    own = await ok(
        await console.post(
            "/v1/platform/regulators",
            json={"code": f"t-{world.suffix}-own", "name": "Own regulator", "region": "Pakistan"},
            headers=headers,
        ),
        201,
    )
    other = await ok(
        await console.post(
            "/v1/platform/regulators",
            json={"code": f"t-{world.suffix}-other", "name": "Other regulator", "region": "Qatar"},
            headers=headers,
        ),
        201,
    )
    duplicate = await console.post(
        "/v1/platform/regulators", json={"code": own["code"], "name": "Again", "region": "X"}, headers=headers
    )
    assert duplicate.status_code == 409

    # Rule documents: PDF or Word only, editions replace earlier ones.
    first = await ok(
        await console.post(
            f"/v1/platform/regulators/{own['id']}/documents",
            data={"title": "Standards", "edition": "2023", "language": "both"},
            files={"file": ("standards.pdf", PDF)},
            headers=headers,
        ),
        201,
    )
    second = await ok(
        await console.post(
            f"/v1/platform/regulators/{own['id']}/documents",
            data={"title": "Standards", "edition": "2025", "language": "en", "replaces": first["id"]},
            files={"file": ("standards-2025.pdf", PDF)},
            headers=headers,
        ),
        201,
    )
    refused = await console.post(
        f"/v1/platform/regulators/{own['id']}/documents",
        data={"title": "Sheet", "language": "en"},
        files={"file": ("sheet.xlsx", b"PK\x03\x04")},
        headers=headers,
    )
    assert refused.status_code == 422
    secret_doc = await ok(
        await console.post(
            f"/v1/platform/regulators/{other['id']}/documents",
            data={"title": "Other rules", "language": "ar"},
            files={"file": ("other.pdf", PDF)},
            headers=headers,
        ),
        201,
    )
    template = await ok(
        await console.post(
            f"/v1/platform/regulators/{own['id']}/frameworks",
            json={**FRAMEWORK, "code": f"reg-fw-{world.suffix}"},
            headers=headers,
        ),
        201,
    )
    again = await console.post(
        f"/v1/platform/regulators/{own['id']}/frameworks",
        json={**FRAMEWORK, "code": f"reg-fw-{world.suffix}"},
        headers=headers,
    )
    assert again.status_code == 409 and again.json() == {"error": "framework_version_exists"}
    other_template = await ok(
        await console.post(
            f"/v1/platform/regulators/{other['id']}/frameworks",
            json={**FRAMEWORK, "code": f"other-fw-{world.suffix}"},
            headers=headers,
        ),
        201,
    )
    detail = await ok(await console.get(f"/v1/platform/regulators/{own['id']}"))
    assert [d["superseded"] for d in detail["documents"]] == [False, True]
    assert detail["frameworks"][0]["criteriaCount"] == 2

    # A new university: primary regulator, its framework active, first administrator invited.
    created = await ok(
        await console.post(
            "/v1/platform/universities",
            json={
                "name": "Console University",
                "slug": f"c-{world.suffix}",
                "primaryRegulatorId": own["id"],
                "plan": "pro",
                "adminEmail": f"c-admin-{world.suffix}@example.test",
                "adminName": "First Admin",
            },
            headers=headers,
        ),
        201,
    )
    assert [r["code"] for r in created["regulators"]] == [own["code"]] and created["regulators"][0]["isPrimary"]
    assert [(f["code"], f["active"]) for f in created["frameworks"]] == [(template["code"], True)]
    invited = [m for m in world.notifier.messages if m.to == f"c-admin-{world.suffix}@example.test"]
    assert invited and invited[-1].kind == "invitation"

    # Its administrator sees its regulator and documents, and the framework; nothing of the other regulator.
    university = world.client()
    assert (
        await university.post("/v1/auth/link", json={"email": f"c-admin-{world.suffix}@example.test"})
    ).status_code == 202
    token = world.last_token(f"c-admin-{world.suffix}@example.test")
    assert (await university.post("/v1/auth/verify", json={"token": token})).status_code == 200
    mine = await ok(await university.get("/v1/regulator"))
    assert mine["contactEmail"] == "info@zircomium.com"
    assert [r["code"] for r in mine["regulators"]] == [own["code"]]
    assert {d["id"] for d in mine["regulators"][0]["documents"]} == {first["id"], second["id"]}
    downloaded = await university.get(f"/v1/regulator/documents/{second['id']}/file")
    assert downloaded.status_code == 200 and downloaded.content == PDF
    assert (await university.get(f"/v1/regulator/documents/{secret_doc['id']}/file")).status_code == 404
    frameworks = await ok(await university.get("/v1/frameworks"))
    assert [f["code"] for f in frameworks] == [template["code"]]
    framework_id = frameworks[0]["id"]

    # Universities A and B see none of it.
    async with world.client() as stranger:
        await world.sign_in(stranger, "b-admin")
        assert (await ok(await stranger.get("/v1/regulator")))["regulators"] == []
        assert (await stranger.get(f"/v1/regulator/documents/{second['id']}/file")).status_code == 404

    # A framework of a regulator the university does not have cannot be activated.
    path = f"/v1/platform/universities/{created['id']}"
    not_allocated = await console.put(
        f"{path}/frameworks/{other_template['id']}", json={"active": True}, headers=headers
    )
    assert not_allocated.status_code == 409 and not_allocated.json() == {"error": "regulator_not_allocated"}

    # Swap the primary: the old regulator's framework disappears for the university, then comes back unchanged.
    swapped = await ok(
        await console.put(
            f"{path}/regulators", json={"primaryRegulatorId": other["id"], "extraRegulatorIds": []}, headers=headers
        )
    )
    assert [r["code"] for r in swapped["regulators"]] == [other["code"]]
    assert await ok(await university.get("/v1/frameworks")) == []
    assert (await university.get(f"/v1/frameworks/{framework_id}")).status_code == 404
    assert [r["code"] for r in (await ok(await university.get("/v1/regulator")))["regulators"]] == [other["code"]]

    both = await ok(
        await console.put(
            f"{path}/regulators",
            json={"primaryRegulatorId": own["id"], "extraRegulatorIds": [other["id"]]},
            headers=headers,
        )
    )
    assert [(r["code"], r["isPrimary"]) for r in both["regulators"]] == [(own["code"], True), (other["code"], False)]
    await ok(await console.put(f"{path}/frameworks/{template['id']}", json={"active": True}, headers=headers))
    assert [f["id"] for f in await ok(await university.get("/v1/frameworks"))] == [framework_id]
    off = await ok(await console.put(f"{path}/frameworks/{template['id']}", json={"active": False}, headers=headers))
    assert [f["active"] for f in off["frameworks"] if f["templateId"] == template["id"]] == [False]

    # The university's audit log names each change; the catalogue's own changes stay in the console.
    log = [entry["action"] for entry in await ok(await university.get("/v1/audit-log"))]
    for action in (
        "universityCreated",
        "regulatorAllocated",
        "regulatorRemoved",
        "frameworkActivated",
        "frameworkDeactivated",
    ):
        assert action in log
    assert "regulatorAdded" not in log
    activity = [entry["action"] for entry in await ok(await console.get("/v1/platform/activity"))]
    assert {"platformSignedIn", "regulatorAdded", "regulatorDocumentAdded", "frameworkTemplateImported"} <= set(
        activity
    )

    listed = await ok(await console.get("/v1/platform/universities"))
    assert f"c-{world.suffix}" in {u["slug"] for u in listed}
    await console.aclose()
    await university.aclose()

    # Clean up the catalogue rows this test made (the world removes the university and the Super Admin).
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM universities WHERE slug = :s"), {"s": f"c-{world.suffix}"})
        await conn.execute(
            text(
                "DELETE FROM framework_templates WHERE regulator_id IN (SELECT id FROM regulators WHERE code LIKE :c)"
            ),
            {"c": f"t-{world.suffix}-%"},
        )
        await conn.execute(text("DELETE FROM regulators WHERE code LIKE :c"), {"c": f"t-{world.suffix}-%"})
    await engine.dispose()


@pytest.mark.parametrize("slug", ["Bad Slug", "x", "-leading"])
def test_university_slugs_are_plain(slug: str) -> None:
    from pydantic import ValidationError

    from app.schemas.regulators import UniversityCreate

    with pytest.raises(ValidationError):
        UniversityCreate(name="U", slug=slug, primary_regulator_id="x", admin_email="a@b.c", admin_name="A")
