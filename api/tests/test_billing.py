"""Phase 10, COM-1: plans control features and limits, the Super Admin changes plans and writes invoices, and a
university's administrators see their plan, usage and sent invoices."""

from dataclasses import replace

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.core import plans
from app.core.plans import PLANS, Feature
from app.db.session import tenant_session
from tests.test_evidence import upload
from tests.test_quality import SURVEY
from tests.test_regulators import add_super_admin, ok, platform_sign_in
from tests.world import World, needs_database, world

__all__ = ["world"]


def test_plans_grow_and_ai_matches_the_worker() -> None:
    basic, pro, enterprise = (PLANS[code] for code in ("basic", "pro", "enterprise"))
    assert basic.features < pro.features < enterprise.features
    assert enterprise.features == frozenset(Feature) and enterprise.max_users is None
    # worker/worker/jobs/process_document.py AI_PLANS must name the same plans.
    assert {code for code, plan in PLANS.items() if Feature.AI in plan.features} == {"pro", "enterprise"}


@needs_database
async def test_the_plan_controls_features(world: World) -> None:
    async with world.client() as client:
        csrf = await world.sign_in(client, "a-admin")
        headers = {"x-csrf-token": csrf}
        me = await ok(await client.get("/v1/auth/me"))
        assert me["plan"] == "enterprise" and "ai" in me["features"]
        survey = await ok(await client.post("/v1/surveys", json=SURVEY, headers=headers), 201)
        await ok(await client.post(f"/v1/surveys/{survey['id']}/status", json={"status": "open"}, headers=headers))
        assert (await client.get(f"/v1/public/surveys/{survey['token']}")).status_code == 200

        await world.set_plan("a", "basic")
        me = await ok(await client.get("/v1/auth/me"))
        assert me["plan"] == "basic" and me["features"] == []
        for path in ("/v1/programs", "/v1/course-files", "/v1/surveys", "/v1/kpis", "/v1/audits", "/v1/findings"):
            response = await client.get(path)
            assert response.status_code == 402 and response.json() == {"error": "plan_required"}, path
        # Self-study, evidence and frameworks are in every plan.
        assert (await client.get("/v1/frameworks")).status_code == 200
        assert (await client.get("/v1/evidence")).status_code == 200
        # The public link answers like an unknown one: nothing about the plan leaks.
        assert (await client.get(f"/v1/public/surveys/{survey['token']}")).status_code == 404

        await world.set_plan("a", "pro")
        assert (await client.get("/v1/kpis")).status_code == 200


@needs_database
async def test_limits_on_users_and_storage(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    async with world.client() as client:
        csrf = await world.sign_in(client, "a-admin")
        headers = {"x-csrf-token": csrf}
        # University A has 3 accounts that count, plus a suspended one that does not (USERS in world.py).
        monkeypatch.setitem(plans.PLANS, "enterprise", replace(PLANS["enterprise"], max_users=3, storage_gb=0))
        invite = {"email": f"new-{world.suffix}@example.test", "name": "New", "role": "faculty"}
        response = await client.post("/v1/users", json=invite, headers=headers)
        assert response.status_code == 402 and response.json() == {"error": "plan_user_limit"}
        response = await upload(client, csrf)
        assert response.status_code == 402 and response.json() == {"error": "plan_storage_limit"}

        monkeypatch.setitem(plans.PLANS, "enterprise", replace(PLANS["enterprise"], max_users=None, storage_gb=1))
        await ok(await client.post("/v1/users", json=invite, headers=headers), 201)
        await ok(await upload(client, csrf), 201)
        mine = await ok(await client.get("/v1/plan"))
        assert mine["usage"]["storageBytes"] > 0 and mine["limits"]["storageGb"] == 1


@needs_database
async def test_super_admin_sets_plans_and_sends_invoices(world: World) -> None:
    email = await add_super_admin(world)
    console = world.client()
    headers = await platform_sign_in(world, console, email)
    university_id = str(world.universities["a"])
    path = f"/v1/platform/universities/{university_id}"

    ids = []
    for key in ("p", "x"):
        body = {"code": f"t-{world.suffix}-{key}", "name": f"Regulator {key}", "region": "Testland"}
        ids.append((await ok(await console.post("/v1/platform/regulators", json=body, headers=headers), 201))["id"])
    primary, extra = ids
    await ok(
        await console.put(
            f"{path}/regulators", json={"primaryRegulatorId": primary, "extraRegulatorIds": [extra]}, headers=headers
        )
    )
    # Basic has no extra regulators: remove them first.
    refused = await console.put(f"{path}/plan", json={"plan": "basic"}, headers=headers)
    assert refused.status_code == 409 and refused.json() == {"error": "plan_extras_allocated"}
    await ok(
        await console.put(
            f"{path}/regulators", json={"primaryRegulatorId": primary, "extraRegulatorIds": []}, headers=headers
        )
    )
    detail = await ok(
        await console.put(f"{path}/plan", json={"plan": "basic", "renewsOn": "2027-06-30"}, headers=headers)
    )
    assert detail["plan"] == "basic" and detail["planRenewsOn"] == "2027-06-30"
    extras = await console.put(
        f"{path}/regulators", json={"primaryRegulatorId": primary, "extraRegulatorIds": [extra]}, headers=headers
    )
    assert extras.status_code == 402 and extras.json() == {"error": "plan_required"}

    invoice_body = {
        "periodStart": "2027-01-01",
        "periodEnd": "2027-06-30",
        "amount": "1250.50",
        "currency": "PKR",
        "dueOn": "2027-01-31",
    }
    bad = await console.post(f"{path}/invoices", json={**invoice_body, "amount": "0"}, headers=headers)
    assert bad.status_code == 422
    detail = await ok(await console.post(f"{path}/invoices", json=invoice_body, headers=headers), 201)
    invoice = detail["invoices"][0]
    assert invoice["status"] == "draft" and invoice["number"].startswith("INV-") and invoice["plan"] == "basic"
    assert detail["usage"]["users"] >= 1

    async with world.client() as university:
        await world.sign_in(university, "a-admin")
        assert (await ok(await university.get("/v1/plan")))["invoices"] == []  # drafts stay in the console

        world.notifier.messages.clear()
        sent = await ok(await console.post(f"/v1/platform/invoices/{invoice['id']}/send", json={}, headers=headers))
        assert sent["invoices"][0]["status"] == "sent" and sent["invoices"][0]["issuedOn"]
        mail = [m for m in world.notifier.messages if m.kind == "invoice"]
        assert [m.to for m in mail] == [world.email("a-admin")] and invoice["number"] in mail[0].subject
        again = await console.post(f"/v1/platform/invoices/{invoice['id']}/send", json={}, headers=headers)
        assert again.status_code == 409

        mine = await ok(await university.get("/v1/plan"))
        assert mine["plan"] == "basic" and mine["contactEmail"] == "info@zircomium.com"
        assert [(i["number"], i["amount"], i["status"]) for i in mine["invoices"]] == [
            (invoice["number"], "1250.50", "sent")
        ]

        paid = await ok(
            await console.post(
                f"/v1/platform/invoices/{invoice['id']}/paid", json={"paidOn": "2027-01-20"}, headers=headers
            )
        )
        assert paid["invoices"][0]["status"] == "paid"
        closed = await console.post(f"/v1/platform/invoices/{invoice['id']}/void", json={}, headers=headers)
        assert closed.status_code == 409 and closed.json() == {"error": "invoice_closed"}

        log = [entry["action"] for entry in await ok(await university.get("/v1/audit-log"))]
        for action in ("planChanged", "invoiceCreated", "invoiceSent", "invoicePaid"):
            assert action in log

        # Another university sees none of it; faculty cannot open the plan; university sessions cannot write.
        async with world.client() as other:
            await world.sign_in(other, "b-admin")
            assert (await ok(await other.get("/v1/plan")))["invoices"] == []
        async with world.client() as faculty:
            await world.sign_in(faculty, "a-faculty")
            assert (await faculty.get("/v1/plan")).status_code == 403
        assert (await university.post(f"/v1/platform/invoices/{invoice['id']}/void", json={})).status_code == 401
    await console.aclose()


@needs_database
async def test_only_a_super_admin_session_can_change_a_plan(world: World) -> None:
    with pytest.raises(DBAPIError):
        async with tenant_session(world.universities["a"]) as session:
            await session.execute(
                text("SELECT set_university_plan(:u, 'enterprise', NULL)"), {"u": world.universities["a"]}
            )
