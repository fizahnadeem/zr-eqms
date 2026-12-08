"""The top bar's bell for signed-in people: expiring and expired evidence, pending AI tags and overdue corrective
actions, each only for those who may act on it, and only from their own university."""

from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.test_evidence import FRAMEWORK
from tests.test_quality import KPI, PDF, ok, signed_in
from tests.world import OWNER_URL, World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]


async def owner_exec(sql: str, **params: Any) -> None:
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        await conn.execute(text(sql), params)
    await engine.dispose()


async def upload(client: Any, headers: dict[str, str], title: str, expires_on: str) -> str:
    form = {"title": title, "type": "policy", "program": "BSCS", "owner": "QA Office", "expiresOn": expires_on}
    response = await client.post("/v1/evidence", data=form, files={"file": ("p.pdf", PDF)}, headers=headers)
    assert response.status_code == 201, response.text
    code: str = response.json()["id"]
    return code


async def test_the_bell_lists_what_needs_attention(world: World) -> None:
    # The test clock is 2026-12-03.
    admin, headers = await signed_in(world, "a-admin")
    expired = await upload(admin, headers, "Old licence", "2026-11-30")
    soon = await upload(admin, headers, "Fire certificate", "2026-12-20")
    await upload(admin, headers, "Charter", "2027-06-30")  # outside the 30-day window

    kpi = await ok(await admin.post("/v1/kpis", json=KPI, headers=headers), 201)
    finding = await ok(
        await admin.post(
            "/v1/findings",
            json={"source": "kpi", "sourceId": kpi["id"], "severity": "minor", "statement": "Below target."},
            headers=headers,
        ),
        201,
    )
    await ok(
        await admin.post(
            f"/v1/findings/{finding['id']}/actions",
            json={"title": "Extra tutorials", "ownerName": "Course lead", "dueOn": "2026-11-01"},
            headers=headers,
        ),
        201,
    )
    await world.framework(admin, "a", FRAMEWORK)
    await owner_exec(
        "INSERT INTO evidence_links (university_id, document_id, criterion_id, status, source) "
        "SELECT d.university_id, d.id, c.id, 'suggested', 'ai' FROM documents d "
        "JOIN criteria c ON c.university_id = d.university_id WHERE d.university_id = :u AND d.code = :code LIMIT 1",
        u=world.universities["a"],
        code=soon,
    )

    items = await ok(await admin.get("/v1/notifications"))
    by_kind = {item["kind"]: item for item in items}
    assert [(i["kind"], i["code"]) for i in items if i["kind"].startswith("evidence")] == [
        ("evidenceExpired", expired),
        ("evidenceExpiring", soon),
    ]
    assert (
        by_kind["evidenceExpiring"]["date"] == "2026-12-20"
        and by_kind["evidenceExpiring"]["title"] == "Fire certificate"
    )
    overdue = by_kind["actionOverdue"]
    assert overdue["code"] == "F-001" and overdue["title"] == "Extra tutorials" and overdue["target"] == finding["id"]
    assert by_kind["tagsPending"]["count"] == 1
    ids = [item["id"] for item in items]
    assert len(ids) == len(set(ids))

    # Without quality operations in the plan there are no action items; without the Edit right, no tag count.
    await world.set_plan("a", "basic")
    assert "actionOverdue" not in {i["kind"] for i in await ok(await admin.get("/v1/notifications"))}
    await owner_exec("UPDATE users SET status = 'active' WHERE id = :id", id=world.users["a-faculty"])
    await owner_exec(
        "UPDATE users SET role = 'externalReviewer', access_expires_at = now() + interval '10 days' WHERE id = :id",
        id=world.users["a-faculty"],
    )
    reviewer, _ = await signed_in(world, "a-faculty")
    assert {i["kind"] for i in await ok(await reviewer.get("/v1/notifications"))} == {
        "evidenceExpired",
        "evidenceExpiring",
    }

    # Another university sees none of it; signed out there is nothing.
    other, _ = await signed_in(world, "b-admin")
    assert await ok(await other.get("/v1/notifications")) == []
    anonymous = world.client()
    assert (await anonymous.get("/v1/notifications")).status_code == 401
    for client in (admin, reviewer, other, anonymous):
        await client.aclose()
