"""Phase 11, slice 5: workflow completions. KPI edit and retire, action owners with reminder emails, checklist
evidence and reopening an approved course file, outcome statement and target edits (audited, locked by approval),
term dates that order the trend, and the "new evidence since the last evaluation" flag."""

from datetime import date

from app.adapters.notifier import MemoryNotifier
from app.services.reminders import send_action_reminders
from tests.test_evaluation import _verdict
from tests.test_outcomes import CS101, course, import_program, owner_rows, owner_run, scope_to, signed_in
from tests.test_quality import AUDITED, FRAMEWORK, KPI, ok, upload
from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]
TODAY = date(2026, 12, 10)


async def test_kpis_are_edited_retired_and_restored(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    faculty, fh = await signed_in(world, "a-faculty")
    kpi = await ok(await admin.post("/v1/kpis", json={**KPI, "ownerRole": "faculty"}, headers=h), 201)
    url = f"/v1/kpis/{kpi['id']}"
    assert (await faculty.patch(url, json={"target": 3}, headers=fh)).status_code == 403
    edited = await ok(await admin.patch(url, json={"target": 4.5, "name": "Student satisfaction"}, headers=h))
    assert (edited["target"], edited["name"], edited["retiredAt"]) == (4.5, "Student satisfaction", None)

    retired = await ok(await admin.post(f"{url}/retire", headers=h))
    assert retired["retiredAt"] is not None
    assert await ok(await admin.get("/v1/kpis")) == []
    assert [k["id"] for k in await ok(await admin.get("/v1/kpis?includeRetired=true"))] == [kpi["id"]]
    assert await ok(await faculty.get("/v1/kpis?mine=true&includeRetired=true")) == []  # never on a to-do list
    refused = await faculty.post(f"{url}/values", json={"period": "Fall", "value": 4}, headers=fh)
    assert refused.status_code == 409 and refused.json() == {"error": "kpi_retired"}

    assert (await ok(await admin.post(f"{url}/restore", headers=h)))["retiredAt"] is None
    await ok(await faculty.post(f"{url}/values", json={"period": "Fall", "value": 4}, headers=fh))
    actions = [r[0] for r in await owner_rows(AUDITED, target="KPI-SAT", university=world.universities["a"])]
    assert actions[1:4] == ["kpiUpdated", "kpiRetired", "kpiRestored"]
    other, oh = await signed_in(world, "b-admin")
    assert (await other.patch(url, json={"target": 1}, headers=oh)).status_code == 404


async def test_action_owners_are_accounts_and_get_reminders(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    options = await ok(await admin.get("/v1/action-owners"))
    names = {o["name"] for o in options}
    assert {"a-faculty", "a-coordinator"} <= names and "a-suspended" not in names and "b-admin" not in names
    kpi = await ok(await admin.post("/v1/kpis", json=KPI, headers=h), 201)
    raised = {"source": "kpi", "sourceId": kpi["id"], "severity": "minor", "statement": "Rubrics missing."}
    finding = await ok(await admin.post("/v1/findings", json=raised, headers=h), 201)
    furl = f"/v1/findings/{finding['id']}/actions"
    missing = {"title": "Write rubrics", "ownerId": str(world.users["b-admin"]), "dueOn": "2026-12-12"}
    assert (await admin.post(furl, json=missing, headers=h)).json() == {"error": "owner_not_found"}
    faculty = str(world.users["a-coordinator"])  # an active account
    planned = await ok(
        await admin.post(furl, json={"title": "Write rubrics", "ownerId": faculty, "dueOn": "2026-12-12"}, headers=h),
        201,
    )
    action = planned["actions"][0]
    assert (action["ownerId"], action["ownerName"]) == (faculty, "a-coordinator")
    late = {"title": "Later work", "ownerId": faculty, "dueOn": "2027-03-01"}  # outside the 7-day window
    await ok(await admin.post(furl, json=late, headers=h), 201)

    def mine(notifier: MemoryNotifier) -> list[str]:
        return [m.to for m in notifier.messages if m.to.endswith(f"-{world.suffix}@example.test")]

    first = MemoryNotifier()
    await send_action_reminders(first, TODAY, "https://eqms.test")
    assert mine(first) == [world.email("a-coordinator")]
    body = first.messages[-1].body if first.messages[-1].to == world.email("a-coordinator") else ""
    assert "Write rubrics" in body and "Later work" not in body and "https://eqms.test/audits" in body
    again = MemoryNotifier()
    await send_action_reminders(again, TODAY, "https://eqms.test")
    assert mine(again) == []  # once per due date

    # Reassigning reminds the new owner, unless they switched "actions due" off.
    coordinator = str(world.users["a-admin"])
    await owner_run(
        "UPDATE users SET notification_prefs = '{\"audit_due\": false}' WHERE id = :u", u=world.users["a-admin"]
    )
    await ok(await admin.patch(f"/v1/actions/{action['id']}", json={"ownerId": coordinator}, headers=h))
    quiet = MemoryNotifier()
    run = await send_action_reminders(quiet, TODAY, "https://eqms.test")
    assert mine(quiet) == [] and run.opted_out >= 1


async def test_checklist_evidence_and_reopening_an_approved_file(world: World) -> None:
    from app.services.course_files import CHECKLIST

    admin, ah = await signed_in(world, "a-admin")
    coordinator, h = await signed_in(world, "a-coordinator")
    program = await import_program(admin, ah)
    await scope_to(world, "a-coordinator", program)
    course_id = course(program, "CS101")["id"]
    items = f"/v1/course-files/{course_id}/items"
    code = await upload(admin, ah)
    linked = await coordinator.patch(f"{items}/courseOutline", json={"evidenceCode": code}, headers=h)
    assert linked.status_code == 204
    unknown = await coordinator.patch(f"{items}/courseOutline", json={"evidenceCode": "EV-9999"}, headers=h)
    assert unknown.json() == {"error": "evidence_not_found"}
    assert (await coordinator.patch(f"{items}/courseOutline", json={"evidenceCode": "x"}, headers=h)).status_code == 422
    for key, required in CHECKLIST:
        if required:
            await coordinator.patch(f"{items}/{key}", json={"done": True}, headers=h)
    detail = await ok(await coordinator.get(f"/v1/course-files/{course_id}"))
    outline = next(i for i in detail["items"] if i["key"] == "courseOutline")
    assert outline["evidenceCode"] == code and outline["done"] is True

    reopen = f"/v1/course-files/{course_id}/reopen"
    assert (await admin.post(reopen, json={"note": "Wrong marks file."}, headers=ah)).json() == {
        "error": "course_file_not_approved"
    }
    await coordinator.post(f"/v1/courses/{course_id}/marks", json={"csv": CS101}, headers=h)
    report = {"narrative": "Both outcomes were assessed."}
    assert (await coordinator.put(f"/v1/course-files/{course_id}/report", json=report, headers=h)).status_code == 204
    assert (await admin.post(f"/v1/course-files/{course_id}/report/approve", headers=ah)).status_code == 204
    clo = course(await ok(await admin.get(f"/v1/programs/{program['id']}")), "CS101")["clos"][0]["id"]
    locked = await coordinator.patch(f"/v1/clos/{clo}", json={"target": 60}, headers=h)
    assert locked.json() == {"error": "course_file_locked"}
    assert (await coordinator.post(reopen, json={"note": "Wrong marks file."}, headers=h)).status_code == 403
    assert (await admin.post(reopen, json={"note": "x"}, headers=ah)).status_code == 422
    assert (await admin.post(reopen, json={"note": "Wrong marks file."}, headers=ah)).status_code == 204
    reopened = await ok(await coordinator.get(f"/v1/course-files/{course_id}"))
    assert reopened["reportStatus"] == "drafted" and reopened["approvedBy"] is None
    assert (reopened["reopenedBy"], reopened["reopenNote"]) == ("a-admin", "Wrong marks file.")
    await ok(await coordinator.patch(f"/v1/clos/{clo}", json={"target": 60}, headers=h))
    logged = await owner_rows(
        "SELECT details FROM audit_log WHERE university_id = :u AND action = 'courseFileReopened'",
        u=world.universities["a"],
    )
    assert logged == [({"noteLength": 17},)]  # the note itself stays out of the log


async def test_outcome_statements_and_targets_are_edited_in_scope(world: World) -> None:
    admin, ah = await signed_in(world, "a-admin")
    coordinator, h = await signed_in(world, "a-coordinator")
    program = await import_program(admin, ah)
    plo = program["plos"][0]
    peo = program["peos"][0]
    assert (await coordinator.patch(f"/v1/plos/{plo['id']}", json={"target": 75}, headers=h)).status_code == 404
    await scope_to(world, "a-coordinator", program)
    detail = await ok(
        await coordinator.patch(f"/v1/plos/{plo['id']}", json={"target": 75, "statement": " New wording. "}, headers=h)
    )
    changed = next(p for p in detail["plos"] if p["id"] == plo["id"])
    assert (changed["target"], changed["statement"]) == (75, "New wording.")
    detail = await ok(await coordinator.patch(f"/v1/peos/{peo['id']}", json={"statement": "Lead teams."}, headers=h))
    assert detail["peos"][0]["statement"] == "Lead teams."
    assert (await coordinator.patch(f"/v1/plos/{plo['id']}", json={"target": 0}, headers=h)).status_code == 422
    faculty, fh = await signed_in(world, "a-faculty")
    assert (
        await faculty.patch(f"/v1/peos/{peo['id']}", json={"statement": "x"}, headers=fh)
    ).status_code == 404  # not their programme
    other, oh = await signed_in(world, "b-qa")
    assert (await other.patch(f"/v1/plos/{plo['id']}", json={"target": 50}, headers=oh)).status_code == 404
    logged = await owner_rows(
        "SELECT target_type, details FROM audit_log WHERE university_id = :u AND action = 'outcomeEdited' "
        "ORDER BY created_at",
        u=world.universities["a"],
    )
    assert [t for t, _ in logged] == ["plo", "peo"]
    assert logged[0][1]["target"] == {"from": plo["target"], "to": 75}
    assert logged[0][1]["changed"] == ["statement", "target"]


async def test_term_dates_order_the_trend(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h)
    await ok(
        await admin.post(f"/v1/courses/{course(program, 'CS101')['id']}/marks", json={"csv": CS101}, headers=h), 201
    )
    terms = await ok(await admin.get("/v1/terms"))
    assert all(t["startsOn"] is None for t in terms) and {t["name"] for t in terms} >= {"2025-26 Fall"}
    coordinator, ch = await signed_in(world, "a-coordinator")
    assert (await coordinator.put("/v1/terms/X", json={"startsOn": "2026-01-01"}, headers=ch)).status_code == 403
    bad = await admin.put("/v1/terms/X", json={"startsOn": "2026-02-01", "endsOn": "2026-01-01"}, headers=h)
    assert bad.status_code == 422
    for name, starts in (
        ("2025-26 Fall", "2025-09-01"),
        ("2026-27 Fall", "2026-09-01"),
        ("2025-26 Spring", "2026-02-01"),
    ):
        await ok(await admin.put(f"/v1/terms/{name}", json={"startsOn": starts}, headers=h))
    terms = await ok(await admin.get("/v1/terms"))
    assert [t["name"] for t in terms][:3] == ["2025-26 Fall", "2025-26 Spring", "2026-27 Fall"]
    assert terms[2]["courses"] == 0  # a dated term with no course yet
    await ok(await admin.delete("/v1/terms/2026-27 Fall", headers=h))
    assert (await admin.delete("/v1/terms/2026-27 Fall", headers=h)).status_code == 404
    other, _ = await signed_in(world, "b-admin")
    assert all(t["startsOn"] is None for t in await ok(await other.get("/v1/terms")))
    actions = await owner_rows(
        "SELECT action FROM audit_log WHERE university_id = :u AND target_type = 'term' ORDER BY created_at",
        u=world.universities["a"],
    )
    assert [a for (a,) in actions] == ["termSaved"] * 3 + ["termDeleted"]


async def test_new_evidence_since_the_last_evaluation_is_flagged(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    framework = await world.framework(admin, "a", FRAMEWORK)
    criterion = framework["criteria"][0]["id"]

    def flag(body: dict[str, object]) -> bool:
        criteria: list[dict[str, object]] = body["criteria"]  # type: ignore[assignment]
        return bool(next(c for c in criteria if c["id"] == criterion)["newEvidence"])

    code = await upload(admin, h)
    university = world.universities["a"]
    await owner_run(
        "INSERT INTO evidence_links (university_id, document_id, criterion_id, status, source, decided_at) "
        "SELECT university_id, id, :c, 'accepted', 'manual', now() - interval '1 hour' FROM documents "
        "WHERE university_id = :u AND code = :code",
        c=criterion,
        u=university,
        code=code,
    )
    assert flag(await ok(await admin.get(f"/v1/frameworks/{framework['id']}"))) is False  # never evaluated
    await _verdict(world, criterion, with_evidence=False)
    assert flag(await ok(await admin.get(f"/v1/frameworks/{framework['id']}"))) is False
    await owner_run(
        "UPDATE evidence_links SET decided_at = now() + interval '1 minute' WHERE criterion_id = :c", c=criterion
    )
    assert flag(await ok(await admin.get(f"/v1/frameworks/{framework['id']}"))) is True
