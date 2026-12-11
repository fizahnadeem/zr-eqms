"""Phase 11, slice 4: the dashboard's aggregates, audit log filters and paging, and CSV exports (Administer right,
audited, formula-injection safe)."""

import csv
import io
from typing import Any

from app.services.exports import safe_cell, to_csv
from tests.test_outcomes import CS101, course, import_program, owner_rows, owner_run, scope_to, signed_in
from tests.test_quality import FRAMEWORK, ok, upload
from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]


def test_cells_that_look_like_formulas_open_as_text() -> None:
    for risky in ("=1+1", "+44", "-2", "@SUM(A1)", "\tx", "\rx"):
        assert safe_cell(risky) == "'" + risky
    assert safe_cell("Dr. Amal") == "Dr. Amal" and safe_cell(None) == "" and safe_cell(3) == "3"
    text = to_csv(["name"], [['=HYPERLINK("http://x")'], ["سارة"]])
    assert text.startswith("﻿")
    assert list(csv.reader(io.StringIO(text.lstrip("﻿")))) == [["name"], ['\'=HYPERLINK("http://x")'], ["سارة"]]


async def test_dashboard_reads_the_live_modules_within_plan_and_scope(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    framework = await world.framework(admin, "a", FRAMEWORK)
    empty = await ok(await admin.get("/v1/dashboard"))
    assert empty["target"] == 70 and empty["trend"] == [] and empty["programs"] == [] and empty["deadlines"] == []
    readiness = next(r for r in empty["readiness"] if r["frameworkId"] == framework["id"])
    assert (readiness["score"], readiness["met"], readiness["total"]) == (0, 0, 1)
    assert readiness["standards"] == [{"standard": "Governance", "score": 0, "met": 0, "total": 1}]

    # A human decision moves readiness; marks feed the trend and the comparison; dates feed the deadlines.
    criterion = framework["criteria"][0]["id"]
    review = {"decision": "changed", "finalStatus": "met", "note": "Seen the approved plan."}
    await ok(await admin.post(f"/v1/criteria/{criterion}/reviews", json=review, headers=h), 201)
    program = await import_program(admin, h)
    await ok(
        await admin.post(f"/v1/courses/{course(program, 'CS101')['id']}/marks", json={"csv": CS101}, headers=h), 201
    )
    code = await upload(admin, h)
    await owner_run("UPDATE documents SET expires_on = DATE '2026-12-20' WHERE code = :c AND university_id = :u",
                    c=code, u=world.universities["a"])  # fmt: skip
    audit = {"title": "Course files audit", "plannedOn": "2027-01-10", "leadName": "QA Office", "kind": "external"}
    await ok(await admin.post("/v1/audits", json=audit, headers=h), 201)

    data = await ok(await admin.get("/v1/dashboard"))
    readiness = next(r for r in data["readiness"] if r["frameworkId"] == framework["id"])
    assert (readiness["score"], readiness["met"]) == (100, 1)
    assert [p["code"] for p in data["programs"]] == [program["code"]] and data["programs"][0]["attainment"] is not None
    assert len(data["trend"]) == 1 and data["trend"][0]["programs"] == 1
    kinds = [(d["kind"], d["date"]) for d in data["deadlines"]]
    assert kinds == [("expiry", "2026-12-20"), ("visit", "2027-01-10")]
    assert data["deadlines"][0]["href"] == f"/evidence?id={code}"

    # A coordinator sees programme-level figures only for their programmes.
    coordinator, _ = await signed_in(world, "a-coordinator")
    assert (await ok(await coordinator.get("/v1/dashboard")))["programs"] == []
    await scope_to(world, "a-coordinator", program)
    assert len((await ok(await coordinator.get("/v1/dashboard")))["programs"]) == 1

    # Basic plan: no outcomes or quality cards; evidence dates stay.
    await world.set_plan("a", "basic")
    basic = await ok(await admin.get("/v1/dashboard"))
    assert basic["programs"] == [] and basic["trend"] == [] and [d["kind"] for d in basic["deadlines"]] == ["expiry"]
    other, _ = await signed_in(world, "b-admin")
    assert (await ok(await other.get("/v1/dashboard")))["deadlines"] == []


async def test_audit_log_filters_and_pages(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    for name in ("Amal", "Bilal", "Chen"):
        body = {"email": f"{name.lower()}-{world.suffix}@example.test", "name": name, "role": "faculty"}
        await ok(await admin.post("/v1/users", json=body, headers=h), 201)
    everything = await ok(await admin.get("/v1/audit-log"))
    assert len(everything) >= 4 and {"signedIn", "userInvited"} <= {e["action"] for e in everything}
    assert all(e["targetType"] for e in everything)

    invited = await ok(await admin.get("/v1/audit-log", params={"action": "userInvited"}))
    assert [e["action"] for e in invited] == ["userInvited"] * 3
    first = await ok(await admin.get("/v1/audit-log", params={"action": "userInvited", "limit": 2}))
    rest = await ok(
        await admin.get("/v1/audit-log", params={"action": "userInvited", "limit": 2, "before": first[-1]["id"]})
    )
    assert [e["id"] for e in first + rest] == [e["id"] for e in invited] and len(rest) == 1

    assert {e["actor"] for e in await ok(await admin.get("/v1/audit-log", params={"actor": "A-ADM"}))} == {"a-admin"}
    assert await ok(await admin.get("/v1/audit-log", params={"actor": "%"})) == []  # wildcards are literal
    assert await ok(await admin.get("/v1/audit-log", params={"from": "2030-01-01"})) == []
    today = everything[0]["at"][:10]
    assert len(await ok(await admin.get("/v1/audit-log", params={"from": today, "to": today}))) == len(everything)
    assert (await admin.get("/v1/audit-log", params={"limit": 500})).status_code == 422
    coordinator, _ = await signed_in(world, "a-coordinator")
    assert (await coordinator.get("/v1/audit-log")).status_code == 403


async def test_csv_exports_are_admin_only_audited_and_safe(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    body = {"email": f"formula-{world.suffix}@example.test", "name": '=HYPERLINK("http://evil")', "role": "faculty"}
    assert (await admin.post("/v1/users", json=body, headers=h)).status_code in (201, 422)
    await owner_run("UPDATE users SET name = :n WHERE email = :e", n=body["name"], e=body["email"])

    assert (await admin.post("/v1/exports/users")).status_code == 403  # CSRF
    response = await admin.post("/v1/exports/users", headers=h)
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/csv")
    assert 'attachment; filename="users-' in response.headers["content-disposition"]
    rows = list(csv.reader(io.StringIO(response.text.lstrip("﻿"))))
    assert rows[0] == ["name", "email", "role", "status", "last_active", "access_expires_on", "sso_linked"]
    names = [row[0] for row in rows[1:]]
    assert '\'=HYPERLINK("http://evil")' in names and not any(name.startswith("=") for name in names)
    assert world.email("b-admin") not in response.text  # another university's people are not there

    audit = await admin.post("/v1/exports/audit-log", params={"action": "dataExported"}, headers=h)
    exported: list[list[Any]] = list(csv.reader(io.StringIO(audit.text.lstrip("﻿"))))
    assert exported[0] == ["at", "actor", "action", "target_type", "target"]
    assert [row[2] for row in exported[1:]] == ["dataExported"] and exported[1][4] == "users"
    logged = await owner_rows(
        "SELECT target_id, details FROM audit_log WHERE university_id = :u AND action = 'dataExported' "
        "ORDER BY created_at",
        u=world.universities["a"],
    )
    assert [row[0] for row in logged] == ["users", "audit-log"] and logged[0][1]["rows"] == len(rows) - 1
    assert (await admin.post("/v1/exports/secrets", headers=h)).status_code == 422
    coordinator, ch = await signed_in(world, "a-coordinator")
    assert (await coordinator.post("/v1/exports/users", headers=ch)).status_code == 403
