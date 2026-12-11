"""Phase 11, slice 7: strategy (GOV-1, the strategy part). Goals measured by linked KPIs."""

from tests.test_outcomes import owner_rows, signed_in
from tests.test_quality import KPI, ok
from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]
GOAL = {"title": "Every programme accredited by 2028", "startsOn": "2026-01-01", "endsOn": "2028-12-31"}


async def test_goals_are_measured_by_their_kpis_and_audited(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    coordinator = str(world.users["a-coordinator"])
    goal = await ok(await admin.post("/v1/governance/strategy", json={**GOAL, "ownerId": coordinator}, headers=h), 201)
    assert (goal["code"], goal["status"], goal["ownerName"], goal["kpis"]) == ("G-01", "active", "a-coordinator", [])
    assert (goal["onTarget"], goal["measured"]) == (0, 0)
    second = await ok(await admin.post("/v1/governance/strategy", json={**GOAL, "ownerName": "Board"}, headers=h), 201)
    assert (second["code"], second["ownerId"]) == ("G-02", None)

    base = "/v1/governance/strategy"
    assert (await admin.post(base, json=GOAL, headers=h)).status_code == 422  # no owner
    backwards = {**GOAL, "ownerName": "x", "endsOn": "2025-01-01"}
    assert (await admin.post(base, json=backwards, headers=h)).status_code == 422
    other_owner = {**GOAL, "ownerId": str(world.users["b-admin"])}
    assert (await admin.post(base, json=other_owner, headers=h)).json() == {"error": "owner_not_found"}

    met = await ok(await admin.post("/v1/kpis", json=KPI, headers=h), 201)
    missed = await ok(
        await admin.post("/v1/kpis", json={**KPI, "code": "kpi-ret", "name": "Retention"}, headers=h), 201
    )
    silent = await ok(await admin.post("/v1/kpis", json={**KPI, "code": "kpi-new", "name": "New"}, headers=h), 201)
    await ok(await admin.post(f"/v1/kpis/{met['id']}/values", json={"period": "Fall", "value": 3}, headers=h))
    await ok(await admin.post(f"/v1/kpis/{met['id']}/values", json={"period": "Spring", "value": 4.5}, headers=h))
    await ok(await admin.post(f"/v1/kpis/{missed['id']}/values", json={"period": "Fall", "value": 2}, headers=h))
    url = f"{base}/{goal['id']}"
    for kpi in (met, missed, silent, met):  # linking twice is harmless
        linked = await ok(await admin.put(f"{url}/kpis/{kpi['id']}", headers=h))
    assert [(k["code"], k["latestPeriod"], k["onTarget"]) for k in linked["kpis"]] == [
        ("KPI-NEW", None, None),
        ("KPI-RET", "Fall", False),
        ("KPI-SAT", "Spring", True),
    ]
    assert (linked["onTarget"], linked["measured"]) == (1, 2)
    gone = "00000000-0000-0000-0000-000000000000"
    assert (await admin.put(f"{url}/kpis/{gone}", headers=h)).json() == {"error": "kpi_not_found"}
    unlinked = await ok(await admin.delete(f"{url}/kpis/{silent['id']}", headers=h))
    assert len(unlinked["kpis"]) == 2
    assert (await admin.delete(f"{url}/kpis/{silent['id']}", headers=h)).json() == {"error": "link_not_found"}

    patch = {**GOAL, "ownerName": "Rector's office", "status": "achieved", "title": "Accredited"}
    done = await ok(await admin.put(url, json=patch, headers=h))
    assert (done["status"], done["ownerId"], done["ownerName"]) == ("achieved", None, "Rector's office")
    listed = await ok(await admin.get(base))
    assert [g["code"] for g in listed] == ["G-02", "G-01"]  # active first
    await ok(await admin.put(url, json=patch, headers=h))  # nothing changed: not audited again

    coordinator_client, _ch = await signed_in(world, "a-coordinator")
    assert (await coordinator_client.get(base)).status_code == 200
    reader, rh = await signed_in(world, "b-admin")  # University Admin: no Edit right
    assert (await reader.post(base, json={**GOAL, "ownerName": "x"}, headers=rh)).status_code == 403
    other, oh = await signed_in(world, "b-qa")
    assert await ok(await other.get(base)) == []
    assert (await other.put(url, json=patch, headers=oh)).json() == {"error": "goal_not_found"}
    assert (await other.put(f"{url}/kpis/{met['id']}", headers=oh)).status_code == 404

    logged = await owner_rows(
        "SELECT action, target_id, details FROM audit_log WHERE university_id = :u AND target_type = 'strategicGoal' "
        "ORDER BY created_at",
        u=world.universities["a"],
    )
    assert [(a, t) for a, t, _ in logged] == [
        ("goalAdded", "G-01"),
        ("goalAdded", "G-02"),
        ("goalKpiLinked", "G-01"),
        ("goalKpiLinked", "G-01"),
        ("goalKpiLinked", "G-01"),
        ("goalKpiUnlinked", "G-01"),
        ("goalUpdated", "G-01"),
    ]
    assert logged[-1][2] == {"status": {"from": "active", "to": "achieved"}, "changed": ["owner", "title"]}
    assert "Accredited" not in str(logged)  # titles stay out of the audit log

    await world.set_plan("a", "basic")
    assert (await admin.get(base)).status_code == 402


async def test_deleting_my_data_removes_my_name_from_goals(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    coordinator, ch = await signed_in(world, "a-coordinator")
    owned = {**GOAL, "ownerId": str(world.users["a-coordinator"])}
    await ok(await admin.post("/v1/governance/strategy", json=owned, headers=h), 201)
    await ok(await coordinator.post("/v1/governance/strategy", json={**GOAL, "ownerName": "Board"}, headers=ch), 201)
    assert (await coordinator.post("/v1/me/deletion", headers=ch)).status_code in (200, 202)
    rows = await owner_rows(
        "SELECT owner_name, created_by_label FROM strategic_goals WHERE university_id = :u ORDER BY code",
        u=world.universities["a"],
    )
    assert rows == [("Deleted user", "a-admin"), ("Board", "Deleted user")]
