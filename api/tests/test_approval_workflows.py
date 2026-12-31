"""Phase 11, slice 9: configurable workflows (GOV-1). Templates by the Administer right; a chain started on a record
by the Edit right; each step decided by its role and never by the starter; returned or cancelled ends a chain; the
bell shows steps waiting for the person's role; tenant isolation and the governance plan feature."""

from typing import Any

import pytest

from tests.test_outcomes import PROGRAM, import_program, owner_run, signed_in
from tests.test_quality import PDF, ok, upload
from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

TEMPLATE: dict[str, Any] = {
    "name": "Evidence sign-off",
    "targetType": "evidence",
    "steps": [{"name": "QA check", "role": "qaDirector"}, {"name": "Course lead", "role": "faculty"}],
}
BASE = "/v1/governance/workflows"


async def test_a_chain_moves_step_by_step_and_never_by_its_starter(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    coordinator, ch = await signed_in(world, "a-coordinator")
    assert (await coordinator.post(f"{BASE}/templates", json=TEMPLATE, headers=ch)).status_code == 403
    templates = await ok(await admin.post(f"{BASE}/templates", json=TEMPLATE, headers=h), 201)
    template = templates[0]["id"]
    assert (templates[0]["steps"][1]["role"], templates[0]["runs"]) == ("faculty", 0)
    duplicate = await admin.post(f"{BASE}/templates", json=TEMPLATE, headers=h)
    assert duplicate.json() == {"error": "template_name_taken"}

    code = await upload(admin, h)
    missing = {"templateId": template, "targetCode": "EV-999", "title": "Sign off the schedule"}
    assert (await coordinator.post(f"{BASE}/runs", json=missing, headers=ch)).json() == {"error": "target_not_found"}
    lower = {**missing, "targetCode": code.lower()}
    run = await ok(await coordinator.post(f"{BASE}/runs", json=lower, headers=ch), 201)
    assert (run["code"], run["targetCode"], run["status"], run["currentStep"]) == ("WF-001", code, "running", 0)
    assert run["canDecide"] is False and run["canCancel"] is True

    # The bell tells the QA Director; the coordinator cannot decide a QA Director's step.
    bell = await ok(await admin.get("/v1/notifications"))
    assert [n["code"] for n in bell if n["kind"] == "workflowWaiting"] == ["WF-001"]
    url = f"{BASE}/runs/{run['id']}/decision"
    assert (await coordinator.post(url, json={"decision": "approved"}, headers=ch)).json() == {"error": "not_your_step"}
    moved = await ok(await admin.post(url, json={"decision": "approved", "note": "Checked."}, headers=h))
    assert (moved["currentStep"], moved["steps"][0]["decidedBy"], moved["steps"][0]["note"]) == (
        1,
        "a-admin",
        "Checked.",
    )

    await owner_run("UPDATE users SET status = 'active' WHERE id = :id", id=world.users["a-faculty"])
    faculty, fh = await signed_in(world, "a-faculty")
    done = await ok(await faculty.post(url, json={"decision": "approved"}, headers=fh))
    assert done["status"] == "approved" and done["finishedAt"] is not None
    assert (await faculty.post(url, json={"decision": "approved"}, headers=fh)).json() == {"error": "workflow_finished"}

    # The starter never decides their own chain; returning ends it; cancelling is the starter's or an admin's.
    own = await ok(await admin.post(f"{BASE}/runs", json={**missing, "targetCode": code}, headers=h), 201)
    own_url = f"{BASE}/runs/{own['id']}/decision"
    assert (await admin.post(own_url, json={"decision": "approved"}, headers=h)).json() == {"error": "own_workflow"}
    cancel = f"{BASE}/runs/{own['id']}/cancel"
    assert (await coordinator.post(cancel, headers=ch)).status_code == 403
    assert (await ok(await admin.post(cancel, headers=h)))["status"] == "cancelled"
    third = await ok(await coordinator.post(f"{BASE}/runs", json={**missing, "targetCode": code}, headers=ch), 201)
    back = {"decision": "returned", "note": "Add the date."}
    returned = await ok(await admin.post(f"{BASE}/runs/{third['id']}/decision", json=back, headers=h))
    assert returned["status"] == "returned"

    statuses = {r["code"]: r["status"] for r in await ok(await admin.get(f"{BASE}/runs"))}
    assert statuses == {"WF-001": "approved", "WF-002": "cancelled", "WF-003": "returned"}
    assert await ok(await admin.get(f"{BASE}/runs", params={"waiting": "true"})) == []
    actions = [e["action"] for e in await ok(await admin.get("/v1/audit-log", params={"limit": 20}))]
    for action in ("workflowTemplateSaved", "workflowStarted", "workflowStepDecided", "workflowCancelled"):
        assert action in actions

    # A deactivated template starts nothing; another university sees none of this; the plan feature applies.
    await ok(await admin.put(f"{BASE}/templates/{template}", json={**TEMPLATE, "active": False}, headers=h))
    assert (await coordinator.post(f"{BASE}/runs", json={**missing, "targetCode": code}, headers=ch)).json() == {
        "error": "template_inactive"
    }
    other, oh = await signed_in(world, "b-qa")
    assert await ok(await other.get(f"{BASE}/runs")) == []
    assert (await other.post(url, json={"decision": "approved"}, headers=oh)).status_code == 404
    await world.set_plan("a", "basic")
    assert (await admin.get(f"{BASE}/runs")).json() == {"error": "plan_required"}


async def test_other_records_need_no_code_and_names_go_with_deleted_accounts(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    coordinator, ch = await signed_in(world, "a-coordinator")
    general = {"name": "General approval", "targetType": "other", "steps": [{"name": "QA", "role": "qaDirector"}]}
    template = (await ok(await admin.post(f"{BASE}/templates", json=general, headers=h), 201))[0]["id"]
    start = {"templateId": template, "title": "Visit plan"}
    run = await ok(await coordinator.post(f"{BASE}/runs", json=start, headers=ch), 201)
    assert run["targetCode"] == ""
    assert (await coordinator.post("/v1/me/deletion", headers=ch)).status_code in (200, 202)
    runs = await ok(await admin.get(f"{BASE}/runs"))
    assert runs[0]["startedBy"] == "Deleted user"


async def test_one_person_decides_one_step_and_codes_never_collide(world: World) -> None:
    """Security review (phase 11): two steps for the same role need two people; simultaneous starts get distinct
    codes instead of a failed insert."""
    import asyncio

    admin, h = await signed_in(world, "a-admin")
    coordinator, ch = await signed_in(world, "a-coordinator")
    twice = {
        "name": "Two QA checks",
        "targetType": "other",
        "steps": [{"name": "First check", "role": "qaDirector"}, {"name": "Second check", "role": "qaDirector"}],
    }
    template = (await ok(await admin.post(f"{BASE}/templates", json=twice, headers=h), 201))[0]["id"]
    starts = await asyncio.gather(
        *(
            coordinator.post(f"{BASE}/runs", json={"templateId": template, "title": f"Plan {n}"}, headers=ch)
            for n in range(4)
        )
    )
    assert [r.status_code for r in starts] == [201] * 4
    assert sorted(r.json()["code"] for r in starts) == ["WF-001", "WF-002", "WF-003", "WF-004"]

    run = starts[0].json()
    url = f"{BASE}/runs/{run['id']}/decision"
    moved = await ok(await admin.post(url, json={"decision": "approved"}, headers=h))
    assert moved["currentStep"] == 1 and moved["canDecide"] is False
    assert (await admin.post(url, json={"decision": "approved"}, headers=h)).json() == {"error": "already_decided"}
    bell = await ok(await admin.get("/v1/notifications"))
    assert run["code"] not in [n["code"] for n in bell if n["kind"] == "workflowWaiting"]
    for client in (admin, coordinator):
        await client.aclose()


# --- QA pass (phase 11): known bugs, each shown by a strict xfail until the product is fixed ---


@pytest.mark.xfail(
    strict=True,
    reason="QA bug: returning a step needs a reason (governance.md 'Return (with a reason)'), but the API takes an "
    "empty note; only the screen asks for one",
)
async def test_returning_a_step_needs_a_reason(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    coordinator, ch = await signed_in(world, "a-coordinator")
    general = {"name": "Visit sign-off", "targetType": "other", "steps": [{"name": "QA", "role": "qaDirector"}]}
    template = (await ok(await admin.post(f"{BASE}/templates", json=general, headers=h), 201))[0]["id"]
    run = await ok(
        await coordinator.post(f"{BASE}/runs", json={"templateId": template, "title": "Plan"}, headers=ch), 201
    )
    url = f"{BASE}/runs/{run['id']}/decision"
    for note in ("", "   "):
        response = await admin.post(url, json={"decision": "returned", "note": note}, headers=h)
        assert response.status_code == 422, response.text
    for client in (admin, coordinator):
        await client.aclose()


@pytest.mark.xfail(
    strict=True,
    reason="QA bug: a chain can be started on evidence outside the starter's scope; the existence check ignores "
    "role scoping, so the one-404 rule (services/scope.py) is broken and out-of-scope codes can be probed",
)
async def test_a_chain_cannot_be_started_on_evidence_outside_the_starters_scope(world: World) -> None:

    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h, PROGRAM)
    form = {"title": "Programme review", "type": "minutes", "program": "BSCS", "owner": "QA Office"}

    uploaded = await admin.post(
        "/v1/evidence", data={**form, "programId": program["id"]}, files={"file": ("p.pdf", PDF)}, headers=h
    )
    assert uploaded.status_code == 201, uploaded.text
    code = uploaded.json()["id"]
    template = (await ok(await admin.post(f"{BASE}/templates", json=TEMPLATE, headers=h), 201))[0]["id"]
    # The faculty member teaches nothing in BSCS: the programme's evidence is outside their change scope.
    await owner_run("UPDATE users SET status = 'active' WHERE id = :id", id=world.users["a-faculty"])
    faculty, fh = await signed_in(world, "a-faculty")
    detail = await ok(await faculty.get(f"/v1/evidence/{code}"))
    assert detail["canChange"] is False
    started = await faculty.post(
        f"{BASE}/runs", json={"templateId": template, "targetCode": code, "title": "Sign off"}, headers=fh
    )
    assert started.status_code == 404 and started.json() == {"error": "target_not_found"}
    for client in (admin, faculty):
        await client.aclose()
