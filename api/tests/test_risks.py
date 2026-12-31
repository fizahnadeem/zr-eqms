"""Phase 11, slice 7: the risk register (RSK-1) and the mock reviewer (ACC-4)."""

import pytest

from tests.test_evaluation import _verdict
from tests.test_outcomes import owner_rows, owner_run, signed_in
from tests.test_quality import FRAMEWORK, KPI, ok, upload
from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]
RISK = {"title": "Accreditation visit slips", "category": "compliance", "likelihood": 4, "impact": 5}


async def test_risks_are_scored_owned_linked_and_audited(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    coordinator = str(world.users["a-coordinator"])
    first = await ok(await admin.post("/v1/risks", json={**RISK, "ownerId": coordinator}, headers=h), 201)
    assert (first["code"], first["score"], first["level"], first["status"]) == ("R-001", 20, "critical", "open")
    assert (first["ownerId"], first["ownerName"]) == (coordinator, "a-coordinator")
    low = {**RISK, "title": "Lab booking clash", "likelihood": 2, "impact": 2, "ownerName": "Lab office"}
    second = await ok(await admin.post("/v1/risks", json=low, headers=h), 201)
    assert (second["code"], second["level"], second["ownerId"]) == ("R-002", "low", None)

    assert (await admin.post("/v1/risks", json=RISK, headers=h)).status_code == 422  # no owner
    assert (await admin.post("/v1/risks", json={**RISK, "impact": 6, "ownerName": "x"}, headers=h)).status_code == 422
    other_owner = {**RISK, "ownerId": str(world.users["b-admin"])}
    assert (await admin.post("/v1/risks", json=other_owner, headers=h)).json() == {"error": "owner_not_found"}

    url = f"/v1/risks/{second['id']}"
    changed = await ok(
        await admin.patch(
            url, json={"likelihood": 5, "impact": 3, "status": "mitigating", "reviewOn": "2026-12-01"}, headers=h
        )
    )
    assert (changed["score"], changed["level"], changed["status"], changed["reviewDue"]) == (
        15,
        "critical",
        "mitigating",
        True,
    )
    assert [r["code"] for r in await ok(await admin.get("/v1/risks"))] == ["R-001", "R-002"]  # 20 before 15

    kpi = await ok(await admin.post("/v1/kpis", json=KPI, headers=h), 201)
    raised = {"source": "kpi", "sourceId": kpi["id"], "severity": "major", "statement": "Satisfaction below 4."}
    finding = await ok(await admin.post("/v1/findings", json=raised, headers=h), 201)
    linked = await ok(await admin.put(f"{url}/findings/{finding['id']}", headers=h))
    assert [(f["code"], f["status"]) for f in linked["findings"]] == [("F-001", "open")]
    await ok(await admin.put(f"{url}/findings/{finding['id']}", headers=h))  # linking twice changes nothing
    assert (await ok(await admin.delete(f"{url}/findings/{finding['id']}", headers=h)))["findings"] == []
    assert (await admin.delete(f"{url}/findings/{finding['id']}", headers=h)).json() == {"error": "link_not_found"}

    reviewer, _rh = await signed_in(world, "a-faculty")
    assert (await reviewer.get("/v1/risks")).status_code == 200
    other, oh = await signed_in(world, "b-qa")
    assert await ok(await other.get("/v1/risks")) == []
    assert (await other.patch(url, json={"impact": 1}, headers=oh)).json() == {"error": "risk_not_found"}
    assert (await other.put(f"{url}/findings/{finding['id']}", headers=oh)).status_code == 404

    logged = await owner_rows(
        "SELECT action, target_id, details FROM audit_log WHERE university_id = :u AND target_type = 'risk' "
        "ORDER BY created_at",
        u=world.universities["a"],
    )
    assert [(a, t) for a, t, _ in logged] == [
        ("riskAdded", "R-001"),
        ("riskAdded", "R-002"),
        ("riskUpdated", "R-002"),
        ("riskFindingLinked", "R-002"),
        ("riskFindingUnlinked", "R-002"),
    ]
    assert logged[2][2]["likelihood"] == {"from": 2, "to": 5} and logged[2][2]["score"] == 15
    assert "Lab booking" not in str(logged)  # titles stay out of the audit log

    await world.set_plan("a", "basic")
    assert (await admin.get("/v1/risks")).status_code == 402


async def test_deleting_my_data_removes_my_name_from_risks_and_actions(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    coordinator, ch = await signed_in(world, "a-coordinator")
    await ok(await admin.post("/v1/risks", json={**RISK, "ownerId": str(world.users["a-coordinator"])}, headers=h), 201)
    await ok(await coordinator.post("/v1/risks", json={**RISK, "ownerName": "QA Office"}, headers=ch), 201)
    response = await coordinator.post("/v1/me/deletion", headers=ch)
    assert response.status_code in (200, 202), response.text
    rows = await owner_rows(
        "SELECT owner_name, created_by_label FROM risks WHERE university_id = :u ORDER BY code",
        u=world.universities["a"],
    )
    assert rows == [("Deleted user", "a-admin"), ("QA Office", "Deleted user")]


async def test_mock_review_asks_about_actual_weaknesses(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    framework = await world.framework(admin, "a", FRAMEWORK)
    criterion = framework["criteria"][0]["id"]
    url = f"/v1/frameworks/{framework['id']}/mock-review"
    empty = await ok(await admin.get(url))
    assert (empty["criteria"], empty["major"], empty["ready"]) == (1, 1, False)
    assert [q["rule"] for q in empty["findings"][0]["questions"]] == ["noEvidence", "noNarrative", "undecided"]

    # Evidence linked but expired, a cited self-study still in draft, an AI verdict waiting, a human decision.
    code = await upload(admin, h)
    await owner_run(
        "UPDATE documents SET expires_on = DATE '2026-01-01' WHERE code = :c AND university_id = :u",
        c=code,
        u=world.universities["a"],
    )
    await owner_run(
        "INSERT INTO evidence_links (university_id, document_id, criterion_id, status, source, decided_at) "
        "SELECT university_id, id, :c, 'accepted', 'manual', now() - interval '1 day' FROM documents "
        "WHERE university_id = :u AND code = :code",
        c=criterion,
        u=world.universities["a"],
        code=code,
    )
    section = {"content": f"The board approved the plan ({code})."}
    await ok(await admin.put(f"/v1/criteria/{criterion}/self-study", json=section, headers=h))
    await ok(
        await admin.post(
            f"/v1/criteria/{criterion}/reviews",
            json={"decision": "changed", "finalStatus": "partial", "note": "Plan not yet adopted."},
            headers=h,
        ),
        201,
    )
    await _verdict(world, criterion, with_evidence=False)
    data = await ok(await admin.get(url))
    found = data["findings"][0]
    assert (data["major"], data["minor"], data["ready"], found["severity"]) == (0, 1, True, "minor")
    assert [(q["rule"], q["codes"]) for q in found["questions"]] == [
        ("partlyMet", []),
        ("expiredEvidence", [code]),
        ("narrativeDraft", []),
        ("verdictWaiting", []),
    ]
    other, _ = await signed_in(world, "b-admin")
    assert (await other.get(url)).status_code == 404


# --- QA pass (phase 11): known bugs, each shown by a strict xfail until the product is fixed ---


@pytest.mark.xfail(
    strict=True,
    reason="QA bug: a risk title of only spaces passes min_length and is stored empty after strip() "
    "(schemas/risks.py, services/risks.py); the same holds for workflow titles and template names",
)
async def test_a_blank_risk_title_is_refused(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    body = {"title": "   ", "category": "compliance", "likelihood": 2, "impact": 2, "ownerName": "QA Office"}
    response = await admin.post("/v1/risks", json=body, headers=h)
    assert response.status_code == 422, response.text
    await admin.aclose()
