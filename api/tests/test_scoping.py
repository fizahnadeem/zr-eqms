"""Phase 11, AUTH-2 (requirement 1.3): role scoping. A Dean works within their college, a Programme Coordinator
within their programmes and Faculty within their courses. The rule for every scoped route: a same-university
person outside the scope gets 404 not_found (as if the record were not there); a missing right stays 403; lists
leave out what is not in scope. Tenant isolation is unchanged."""

from typing import Any

import httpx

from tests.test_academics import VERSION, ok, owner_exec
from tests.test_outcomes import CS101, PROGRAM, course, import_program, owner_rows, scope_to, signed_in, teach
from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

PDF = b"%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n"
NOT_FOUND = {"error": "not_found"}


async def upload(client: httpx.AsyncClient, headers: dict[str, str], program_id: str | None) -> httpx.Response:
    form = {"title": "Programme minutes", "type": "minutes", "program": "BSCS", "owner": "QA Office"}
    if program_id:
        form["programId"] = program_id
    return await client.post("/v1/evidence", data=form, files={"file": ("m.pdf", PDF)}, headers=headers)


async def setting(world: World) -> dict[str, Any]:
    """Programme P (the coordinator's and faculty's out-of-scope one) with records in every scoped area, and
    programme Q, which the coordinator coordinates and in which the faculty member teaches CS101."""
    admin, h = await signed_in(world, "a-admin")
    p = await import_program(admin, h)
    q = await import_program(admin, h, {**PROGRAM, "code": "OTHER"})
    await scope_to(world, "a-coordinator", q)
    await teach(world, "a-faculty", course(q, "CS101")["id"])
    p101 = course(p, "CS101")
    curriculum = await ok(await admin.post(f"/v1/programs/{p['id']}/curriculum", json=VERSION, headers=h), 201)
    question = await ok(
        await admin.post(
            f"/v1/courses/{p101['id']}/questions",
            json={"cloId": p101["clos"][0]["id"], "text": "Define.", "bloom": "remember", "marks": 5},
            headers=h,
        ),
        201,
    )
    rubric = await ok(
        await admin.post(
            f"/v1/courses/{p101['id']}/rubrics",
            json={"title": "Lab", "criteria": [{"name": "Method", "weight": 100}]},
            headers=h,
        ),
        201,
    )
    audit = (
        await ok(
            await admin.post(
                "/v1/audits",
                json={"title": "P audit", "plannedOn": "2026-12-20", "leadName": "QA", "programId": p["id"]},
                headers=h,
            ),
            201,
        )
    )[0]
    finding = await ok(
        await admin.post(
            "/v1/findings",
            json={"source": "audit", "sourceId": audit["id"], "severity": "minor", "statement": "Gap."},
            headers=h,
        ),
        201,
    )
    action = await ok(
        await admin.post(
            f"/v1/findings/{finding['id']}/actions",
            json={"title": "Fix", "ownerName": "Lead", "dueOn": "2027-01-10"},
            headers=h,
        ),
        201,
    )
    evidence = (await upload(admin, h, p["id"])).json()["id"]
    await admin.aclose()
    return {
        "p": p,
        "q": q,
        "p101": p101,
        "curriculum": curriculum["id"],
        "question": question["id"],
        "rubric": rubric["id"],
        "audit": audit["id"],
        "finding": finding["id"],
        "action": action["actions"][0]["id"],
        "evidence": evidence,
    }


async def test_a_coordinator_outside_the_programme_is_refused_everywhere(world: World) -> None:
    s = await setting(world)
    p, p101 = s["p"], s["p101"]
    clo, plo = p101["clos"][0]["id"], p["plos"][0]["id"]
    client, h = await signed_in(world, "a-coordinator")
    attempts = {
        "program": await client.get(f"/v1/programs/{p['id']}"),
        "mapping": await client.put(f"/v1/clos/{clo}/plos/{plo}", json={"level": 2}, headers=h),
        "marks": await client.post(f"/v1/courses/{p101['id']}/marks", json={"csv": CS101}, headers=h),
        "courseFile": await client.get(f"/v1/course-files/{p101['id']}"),
        "checklist": await client.patch(
            f"/v1/course-files/{p101['id']}/items/courseOutline", json={"done": True}, headers=h
        ),
        "report": await client.put(f"/v1/course-files/{p101['id']}/report", json={"narrative": "x"}, headers=h),
        "draft": await client.post(f"/v1/course-files/{p101['id']}/report/draft", json={"locale": "en"}, headers=h),
        "curricula": await client.get(f"/v1/programs/{p['id']}/curriculum"),
        "newCurriculum": await client.post(
            f"/v1/programs/{p['id']}/curriculum", json={**VERSION, "version": "2027"}, headers=h
        ),
        "editCurriculum": await client.put(f"/v1/curriculum/{s['curriculum']}", json=VERSION, headers=h),
        "submitCurriculum": await client.post(f"/v1/curriculum/{s['curriculum']}/submit", headers=h),
        "deleteCurriculum": await client.delete(f"/v1/curriculum/{s['curriculum']}", headers=h),
        "questions": await client.get(f"/v1/programs/{p['id']}/questions"),
        "newQuestion": await client.post(
            f"/v1/courses/{p101['id']}/questions",
            json={"cloId": clo, "text": "Explain.", "bloom": "understand", "marks": 5},
            headers=h,
        ),
        "editQuestion": await client.put(
            f"/v1/questions/{s['question']}",
            json={"cloId": clo, "text": "Explain.", "bloom": "understand", "marks": 5},
            headers=h,
        ),
        "reviewQuestion": await client.post(f"/v1/questions/{s['question']}/review", headers=h),
        "deleteQuestion": await client.delete(f"/v1/questions/{s['question']}", headers=h),
        "rubrics": await client.get(f"/v1/programs/{p['id']}/rubrics"),
        "newRubric": await client.post(
            f"/v1/courses/{p101['id']}/rubrics",
            json={"title": "Other", "criteria": [{"name": "All", "weight": 100}]},
            headers=h,
        ),
        "editRubric": await client.put(
            f"/v1/rubrics/{s['rubric']}", json={"title": "L", "criteria": [{"name": "All", "weight": 100}]}, headers=h
        ),
        "deleteRubric": await client.delete(f"/v1/rubrics/{s['rubric']}", headers=h),
        "earlyWarnings": await client.get(f"/v1/programs/{p['id']}/early-warnings"),
        "lookup": await client.post(
            f"/v1/programs/{p['id']}/early-warnings/lookup", json={"studentId": "S1"}, headers=h
        ),
        "instructor": await client.put(
            f"/v1/courses/{p101['id']}/instructor", json={"userId": str(world.users["a-coordinator"])}, headers=h
        ),
        "upload": await upload(client, h, p["id"]),
        "version": await client.post(
            f"/v1/evidence/{s['evidence']}/versions",
            data={"owner": "QA"},
            files={"file": ("v2.pdf", PDF)},
            headers=h,
        ),
        "tag": await client.post(f"/v1/evidence/{s['evidence']}/tags", json={"criterionId": clo}, headers=h),
        "deleteEvidence": await client.delete(f"/v1/evidence/{s['evidence']}", headers=h),
        "planAudit": await client.post(
            "/v1/audits",
            json={"title": "Mine", "plannedOn": "2026-12-21", "leadName": "Me", "programId": p["id"]},
            headers=h,
        ),
        "auditStatus": await client.patch(f"/v1/audits/{s['audit']}", json={"status": "inProgress"}, headers=h),
        "raiseFinding": await client.post(
            "/v1/findings",
            json={"source": "audit", "sourceId": s["audit"], "severity": "minor", "statement": "Mine."},
            headers=h,
        ),
        "editFinding": await client.patch(f"/v1/findings/{s['finding']}", json={"rootCause": "x"}, headers=h),
        "addAction": await client.post(
            f"/v1/findings/{s['finding']}/actions",
            json={"title": "More", "ownerName": "Me", "dueOn": "2027-01-11"},
            headers=h,
        ),
        "editAction": await client.patch(f"/v1/actions/{s['action']}", json={"status": "inProgress"}, headers=h),
    }
    refused = {name: (r.status_code, r.json() if r.content else None) for name, r in attempts.items()}
    assert {name: r for name, r in refused.items() if r != (404, NOT_FOUND)} == {}

    # Lists leave out what is not in scope; evidence stays readable, but not changeable.
    assert [x["code"] for x in await ok(await client.get("/v1/programs"))] == ["OTHER"]
    assert {f["program"] for f in await ok(await client.get("/v1/course-files"))} == {"OTHER"}
    listed = {e["id"]: e["canChange"] for e in await ok(await client.get("/v1/evidence"))}
    assert listed == {s["evidence"]: False}
    mine = await ok(await client.get("/v1/me/scope"))
    assert mine["whole"] is False and mine["programIds"] == [s["q"]["id"]]


async def test_approvers_outside_their_college_are_refused(world: World) -> None:
    s = await setting(world)
    await owner_exec("UPDATE users SET status = 'active' WHERE id = :u", u=world.users["a-suspended"])
    admin, ah = await signed_in(world, "a-admin")
    await ok(await admin.post(f"/v1/curriculum/{s['curriculum']}/submit", headers=ah))
    dean, h = await signed_in(world, "a-suspended")  # a Dean with no college: nothing is in scope
    attempts = [
        await dean.post(f"/v1/curriculum/{s['curriculum']}/approve-step", headers=h),
        await dean.post(f"/v1/curriculum/{s['curriculum']}/return", json={"note": "No."}, headers=h),
        await dean.post(f"/v1/questions/{s['question']}/approve", headers=h),
        await dean.post(f"/v1/course-files/{s['p101']['id']}/report/approve", headers=h),
        await dean.post(f"/v1/findings/{s['finding']}/close", json={"note": "Done."}, headers=h),
        await dean.post(f"/v1/findings/{s['finding']}/reopen", json={"note": "Again."}, headers=h),
    ]
    assert [(r.status_code, r.json()) for r in attempts] == [(404, NOT_FOUND)] * len(attempts)

    # The administrator puts programme P in a college and the Dean in it: now the Dean approves.
    colleges = await ok(await admin.post("/v1/colleges", json={"code": "ENG", "name": "Engineering"}, headers=ah), 201)
    college = colleges[0]["id"]
    duplicate = await admin.post("/v1/colleges", json={"code": "eng", "name": "Again"}, headers=ah)
    assert duplicate.json() == {"error": "college_code_exists", "fields": ["code"]}
    await ok(await admin.put(f"/v1/programs/{s['p']['id']}/college", json={"collegeId": college}, headers=ah), 204)
    user = await ok(
        await admin.put(f"/v1/users/{world.users['a-suspended']}/scope", json={"collegeId": college}, headers=ah)
    )
    assert user["collegeId"] == college
    step = await ok(await dean.post(f"/v1/curriculum/{s['curriculum']}/approve-step", headers=h))
    assert step["steps"][0]["done"] is True
    assert [x["code"] for x in await ok(await dean.get("/v1/programs"))] == [PROGRAM["code"]]
    assert (await dean.get(f"/v1/programs/{s['q']['id']}")).json() == NOT_FOUND
    log = await owner_rows(
        "SELECT action FROM audit_log WHERE university_id = :u AND action IN "
        "('collegeCreated', 'programCollegeChanged', 'scopeChanged') ORDER BY created_at",
        u=world.universities["a"],
    )
    assert [r[0] for r in log] == ["collegeCreated", "programCollegeChanged", "scopeChanged"]


async def test_in_scope_people_do_their_work(world: World) -> None:
    s = await setting(world)
    q101 = course(s["q"], "CS101")
    coordinator, h = await signed_in(world, "a-coordinator")
    await ok(await coordinator.post(f"/v1/courses/{q101['id']}/marks", json={"csv": CS101}, headers=h), 201)
    await ok(await coordinator.get(f"/v1/programs/{s['q']['id']}"))
    await ok(await coordinator.post(f"/v1/programs/{s['q']['id']}/curriculum", json=VERSION, headers=h), 201)
    assert (await upload(coordinator, h, s["q"]["id"])).status_code == 201
    assert (await upload(coordinator, h, None)).status_code == 201  # university-wide records are not scoped

    faculty, fh = await signed_in(world, "a-faculty")
    files = await ok(await faculty.get("/v1/course-files"))
    assert [(f["code"], f["program"]) for f in files] == [("CS101", "OTHER")]
    q201 = course(s["q"], "CS201")
    assert (await faculty.get(f"/v1/course-files/{q201['id']}")).json() == NOT_FOUND  # not their course
    await ok(
        await faculty.patch(f"/v1/course-files/{q101['id']}/items/courseOutline", json={"done": True}, headers=fh),
        204,
    )
    mine = await ok(await faculty.get("/v1/me/scope"))
    assert mine["courseIds"] == [q101["id"]] and mine["seenProgramIds"] == [s["q"]["id"]]


async def test_instructors_are_accounts_with_a_teaching_role(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h)
    cs101 = course(program, "CS101")
    url = f"/v1/courses/{cs101['id']}/instructor"
    options = await ok(await admin.get("/v1/instructors"))
    assert [o["name"] for o in options] == ["a-admin", "a-coordinator", "a-faculty"]  # no suspended Dean
    assert set(options[0]) == {"id", "name"}  # id and name only
    await ok(await admin.put(url, json={"userId": str(world.users["a-faculty"])}, headers=h), 204)
    detail = await ok(await admin.get(f"/v1/programs/{program['id']}"))
    assert course(detail, "CS101")["instructor"] == "a-faculty"
    assert course(detail, "CS101")["instructorId"] == str(world.users["a-faculty"])
    faculty, _ = await signed_in(world, "a-faculty")
    assert (await faculty.get("/v1/instructors")).status_code == 403  # Review right
    foreign = await admin.put(url, json={"userId": str(world.users["b-faculty"])}, headers=h)
    assert foreign.json() == {"error": "user_not_found"}  # another university's account does not exist here
    await ok(await admin.put(url, json={"userId": None}, headers=h), 204)
    log = await owner_rows(
        "SELECT count(*) FROM audit_log WHERE university_id = :u AND action = 'instructorAssigned'",
        u=world.universities["a"],
    )
    assert log[0][0] == 2


async def test_scope_does_not_cross_universities(world: World) -> None:
    s = await setting(world)
    other, h = await signed_in(world, "b-qa")  # whole-university role, but in University B
    assert (await other.get(f"/v1/programs/{s['p']['id']}")).status_code == 404
    assert await ok(await other.get("/v1/colleges")) == []
    response = await other.put(f"/v1/courses/{s['p101']['id']}/instructor", json={"userId": None}, headers=h)
    assert response.status_code == 404


async def test_workflow_steps_are_decided_and_started_only_in_scope(world: World) -> None:
    """QA and security review (AUTH-2): a chain on programme P's evidence is invisible to the bell of a coordinator
    of programme Q, cannot be decided by them (404) and cannot be started by them (404); in scope it works."""
    s = await setting(world)
    admin, ah = await signed_in(world, "a-admin")
    template = {
        "name": "Programme sign-off",
        "targetType": "evidence",
        "steps": [{"name": "PC", "role": "programCoordinator"}],
    }
    created = await ok(await admin.post("/v1/governance/workflows/templates", json=template, headers=ah), 201)
    start = {"templateId": created[0]["id"], "targetCode": s["evidence"], "title": "P minutes"}
    run = await ok(await admin.post("/v1/governance/workflows/runs", json=start, headers=ah), 201)
    q_evidence = (await upload(admin, ah, s["q"]["id"])).json()["id"]
    q_run = await ok(
        await admin.post("/v1/governance/workflows/runs", json={**start, "targetCode": q_evidence}, headers=ah), 201
    )

    coordinator, h = await signed_in(world, "a-coordinator")
    listed = {r["code"]: r["canDecide"] for r in await ok(await coordinator.get("/v1/governance/workflows/runs"))}
    assert listed == {run["code"]: False, q_run["code"]: True}
    bell = [n["code"] for n in await ok(await coordinator.get("/v1/notifications")) if n["kind"] == "workflowWaiting"]
    assert bell == [q_run["code"]]
    url = "/v1/governance/workflows/runs/{}/decision"
    decided = await coordinator.post(url.format(run["id"]), json={"decision": "approved"}, headers=h)
    assert (decided.status_code, decided.json()) == (404, NOT_FOUND)
    started = await coordinator.post("/v1/governance/workflows/runs", json=start, headers=h)
    # One 404: as for a code that does not exist (QA bug #9), so out-of-scope codes cannot be probed.
    assert (started.status_code, started.json()) == (404, {"error": "target_not_found"})
    done = await ok(await coordinator.post(url.format(q_run["id"]), json={"decision": "approved"}, headers=h))
    assert done["status"] == "approved"
    stored = await owner_rows("SELECT program_id FROM workflow_runs WHERE id = :r", r=run["id"])
    assert str(stored[0][0]) == s["p"]["id"]


async def test_finding_chains_follow_the_findings_programme(world: World) -> None:
    """Oscar M4 (re-review): a chain on a finding from programme P's audit is fixed to P at start, like evidence.
    A coordinator of programme Q cannot see it in the bell, decide it or start one (404); Q's finding works."""
    s = await setting(world)
    admin, ah = await signed_in(world, "a-admin")
    template = {
        "name": "Finding sign-off",
        "targetType": "finding",
        "steps": [{"name": "PC", "role": "programCoordinator"}],
    }
    created = await ok(await admin.post("/v1/governance/workflows/templates", json=template, headers=ah), 201)
    p_code = (await ok(await admin.get(f"/v1/findings/{s['finding']}")))["code"]
    audits = await ok(
        await admin.post(
            "/v1/audits",
            json={"title": "Q audit", "plannedOn": "2026-12-20", "leadName": "QA", "programId": s["q"]["id"]},
            headers=ah,
        ),
        201,
    )
    q_audit = next(a for a in audits if a["title"] == "Q audit")
    q_finding = await ok(
        await admin.post(
            "/v1/findings",
            json={"source": "audit", "sourceId": q_audit["id"], "severity": "minor", "statement": "Gap in Q."},
            headers=ah,
        ),
        201,
    )
    start = {"templateId": created[0]["id"], "targetCode": p_code, "title": "P finding"}
    run = await ok(await admin.post("/v1/governance/workflows/runs", json=start, headers=ah), 201)
    q_run = await ok(
        await admin.post("/v1/governance/workflows/runs", json={**start, "targetCode": q_finding["code"]}, headers=ah),
        201,
    )
    stored = await owner_rows("SELECT program_id FROM workflow_runs WHERE id = :r", r=run["id"])
    assert str(stored[0][0]) == s["p"]["id"]

    coordinator, h = await signed_in(world, "a-coordinator")
    listed = {r["code"]: r["canDecide"] for r in await ok(await coordinator.get("/v1/governance/workflows/runs"))}
    assert listed[run["code"]] is False and listed[q_run["code"]] is True
    bell = [n["code"] for n in await ok(await coordinator.get("/v1/notifications")) if n["kind"] == "workflowWaiting"]
    assert run["code"] not in bell and q_run["code"] in bell
    url = "/v1/governance/workflows/runs/{}/decision"
    decided = await coordinator.post(url.format(run["id"]), json={"decision": "approved"}, headers=h)
    assert (decided.status_code, decided.json()) == (404, NOT_FOUND)
    started = await coordinator.post("/v1/governance/workflows/runs", json=start, headers=h)
    assert (started.status_code, started.json()) == (404, {"error": "target_not_found"})  # as an unknown code
    done = await ok(await coordinator.post(url.format(q_run["id"]), json={"decision": "approved"}, headers=h))
    assert done["status"] == "approved"


async def test_course_chains_are_pinned_to_one_offering_and_unpinned_ones_stay_decidable(world: World) -> None:
    """Emma (re-review): a course chain with no course fixed could never be decided by a faculty step. Start now
    needs one offering (422 course_offering_required when the code names several and no courseId is given), and an
    older chain with nothing fixed is decided by a QA Director (whole university) on the step's behalf."""
    s = await setting(world)  # CS101 exists in programmes P and Q; a-faculty teaches Q's
    q101 = course(s["q"], "CS101")
    admin, ah = await signed_in(world, "a-admin")
    template = {"name": "Course sign-off", "targetType": "course", "steps": [{"name": "Teacher", "role": "faculty"}]}
    created = await ok(await admin.post("/v1/governance/workflows/templates", json=template, headers=ah), 201)
    start = {"templateId": created[0]["id"], "targetCode": "CS101", "title": "CS101 file"}
    runs = "/v1/governance/workflows/runs"
    ambiguous = await admin.post(runs, json=start, headers=ah)
    assert (ambiguous.status_code, ambiguous.json()["error"]) == (422, "course_offering_required")
    wrong = await admin.post(runs, json={**start, "courseId": s["p"]["id"]}, headers=ah)  # not an offering of CS101
    assert (wrong.status_code, wrong.json()["error"]) == (404, "target_not_found")
    pinned = await ok(await admin.post(runs, json={**start, "courseId": q101["id"]}, headers=ah), 201)
    stored = await owner_rows("SELECT program_id, course_id FROM workflow_runs WHERE id = :r", r=pinned["id"])
    assert (str(stored[0][0]), str(stored[0][1])) == (s["q"]["id"], q101["id"])

    faculty, fh = await signed_in(world, "a-faculty")
    url = "/v1/governance/workflows/runs/{}/decision"
    mine = await ok(await faculty.post(url.format(pinned["id"]), json={"decision": "approved"}, headers=fh))
    assert mine["status"] == "approved"

    # A chain from before migration 0023, or whose course was deleted: nothing fixed.
    legacy = await ok(await admin.post(runs, json={**start, "courseId": q101["id"]}, headers=ah), 201)
    await owner_exec(
        "UPDATE workflow_runs SET program_id = NULL, course_id = NULL, legacy_unfixed = true WHERE id = :r",
        r=legacy["id"],
    )
    listed = {r["code"]: r["canDecide"] for r in await ok(await faculty.get(runs))}
    assert listed[legacy["code"]] is False
    refused = await faculty.post(url.format(legacy["id"]), json={"decision": "approved"}, headers=fh)
    assert (refused.status_code, refused.json()) == (404, NOT_FOUND)
    qa, qh = await signed_in(world, "b-qa")  # another university: never
    assert (await qa.post(url.format(legacy["id"]), json={"decision": "approved"}, headers=qh)).status_code == 404
    # The starter (a-admin) may not decide; another QA Director of University A may, on the faculty step's behalf.
    own = await admin.post(url.format(legacy["id"]), json={"decision": "approved"}, headers=ah)
    assert (own.status_code, own.json()["error"]) == (409, "own_workflow")
    await owner_exec("UPDATE users SET role = 'qaDirector' WHERE id = :u", u=world.users["a-coordinator"])
    director, dh = await signed_in(world, "a-coordinator")
    listed = {r["code"]: r["canDecide"] for r in await ok(await director.get(runs))}
    assert listed[legacy["code"]] is True
    done = await ok(await director.post(url.format(legacy["id"]), json={"decision": "approved"}, headers=dh))
    assert done["status"] == "approved"
    audited = await owner_rows(
        "SELECT details->>'onBehalfOf' FROM audit_log WHERE action = 'workflowStepDecided' AND target_id = :c",
        c=legacy["code"],
    )
    assert audited == [("faculty",)]

    # L-2 (Oscar, round 4): a chain whose course was deleted later (ON DELETE SET NULL clears course_id) was
    # fixed once, so nobody decides it on the step's behalf; an administrator cancels it.
    orphan = await ok(await admin.post(runs, json={**start, "courseId": q101["id"]}, headers=ah), 201)
    await owner_exec("UPDATE workflow_runs SET course_id = NULL WHERE id = :r", r=orphan["id"])
    listed = {r["code"]: r["canDecide"] for r in await ok(await director.get(runs))}
    assert listed[orphan["code"]] is False
    refused = await director.post(url.format(orphan["id"]), json={"decision": "approved"}, headers=dh)
    assert (refused.status_code, refused.json()["error"]) == (403, "not_your_step")
