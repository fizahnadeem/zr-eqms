"""Phase 11, slice 9: the report builder (GOV-1). A fixed catalogue of datasets, columns, filters and grouping run
against the live modules; the Review right; plan-gated datasets; CSV export audited; saved definitions shared within
the university, changed only by the author or the Administer right."""

import csv
import io

from tests.test_outcomes import signed_in
from tests.test_quality import ok, upload
from tests.test_risks import RISK
from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

EVIDENCE = {"dataset": "evidence", "columns": ["code", "type", "program"]}


async def test_reports_run_filter_group_and_export(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    catalogue = await ok(await admin.get("/v1/reports/datasets"))
    assert [d["key"] for d in catalogue] == ["evidence", "criteria", "findings", "actions", "risks", "kpis"]
    assert all(d["available"] for d in catalogue)

    first, second = await upload(admin, h), await upload(admin, h)
    await ok(await admin.post("/v1/risks", json={**RISK, "ownerName": "QA Office"}, headers=h), 201)
    low = {**RISK, "title": "Lab clash", "likelihood": 1, "impact": 2, "ownerName": "Lab office"}
    await ok(await admin.post("/v1/risks", json=low, headers=h), 201)

    assert (await admin.post("/v1/reports/run", json=EVIDENCE)).status_code == 403  # CSRF
    result = await ok(await admin.post("/v1/reports/run", json=EVIDENCE, headers=h))
    assert result["columns"] == ["code", "type", "program"] and result["total"] == 2
    assert result["rows"] == [[first, "minutes", "BSCS"], [second, "minutes", "BSCS"]] and not result["truncated"]

    risks = {
        "dataset": "risks",
        "columns": ["code", "score", "level"],
        "filters": [{"column": "score", "op": "min", "value": "10"}],
        "groupBy": "level",
        "sortBy": "score",
        "sortDesc": True,
    }
    found = await ok(await admin.post("/v1/reports/run", json=risks, headers=h))
    assert found["rows"] == [["R-001", 20, "critical"]] and found["groups"] == [{"value": "critical", "count": 1}]
    everything = await ok(await admin.post("/v1/reports/run", json={**risks, "filters": []}, headers=h))
    assert [r[0] for r in everything["rows"]] == ["R-001", "R-002"]

    bad = {**risks, "columns": ["code", "salary"], "filters": [{"column": "score", "op": "contains", "value": "x"}]}
    refused = await admin.post("/v1/reports/run", json=bad, headers=h)
    assert refused.status_code == 422 and refused.json()["fields"] == ["columns:salary", "filters:0:op"]

    response = await admin.post("/v1/reports/export", json=risks, headers=h)
    assert response.status_code == 200 and "attachment" in response.headers["content-disposition"]
    rows = list(csv.reader(io.StringIO(response.text.lstrip("﻿"))))
    assert rows == [["code", "score", "level"], ["R-001", "20", "critical"]]
    exported = await ok(await admin.get("/v1/audit-log", params={"action": "dataExported"}))
    assert exported[0]["target"] == "report:risks"

    # The Review right only; quality datasets need the plan; another university sees its own records only.
    coordinator, ch = await signed_in(world, "a-coordinator")
    assert (await coordinator.post("/v1/reports/run", json=EVIDENCE, headers=ch)).status_code == 200
    faculty, fh = await signed_in(world, "b-faculty")
    assert (await faculty.post("/v1/reports/run", json=EVIDENCE, headers=fh)).status_code == 403
    other, oh = await signed_in(world, "b-qa")
    assert (await ok(await other.post("/v1/reports/run", json=EVIDENCE, headers=oh)))["total"] == 0
    await world.set_plan("a", "basic")
    assert (await admin.post("/v1/reports/run", json=risks, headers=h)).json() == {"error": "plan_required"}
    datasets = {d["key"]: d["available"] for d in await ok(await admin.get("/v1/reports/datasets"))}
    assert datasets["evidence"] and not datasets["risks"]


async def test_saved_reports_are_shared_and_changed_by_their_author(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    coordinator, ch = await signed_in(world, "a-coordinator")
    body = {"name": "Evidence", "definition": EVIDENCE}
    saved = await ok(await coordinator.post("/v1/reports/saved", json=body, headers=ch), 201)
    assert (saved["name"], saved["createdBy"], saved["canChange"]) == ("Evidence", "a-coordinator", True)
    again = await coordinator.post("/v1/reports/saved", json=body, headers=ch)
    assert again.json() == {"error": "report_name_taken"}

    shared = await ok(await admin.get("/v1/reports/saved"))
    assert [r["name"] for r in shared] == ["Evidence"] and shared[0]["canChange"] is True  # Administer right
    renamed = {"name": "Evidence by programme", "definition": {**EVIDENCE, "groupBy": "program"}}
    updated = await ok(await admin.put(f"/v1/reports/saved/{saved['id']}", json=renamed, headers=h))
    assert updated["definition"]["groupBy"] == "program"

    other, oh = await signed_in(world, "b-qa")
    assert await ok(await other.get("/v1/reports/saved")) == []
    assert (await other.delete(f"/v1/reports/saved/{saved['id']}", headers=oh)).status_code == 404
    assert (await coordinator.delete(f"/v1/reports/saved/{saved['id']}", headers=ch)).status_code == 204
    actions = [e["action"] for e in await ok(await admin.get("/v1/audit-log", params={"limit": 5}))]
    assert actions[:3] == ["reportDeleted", "reportSaved", "reportSaved"]
