"""Phase 10, ACD-1: curriculum versions and their approval steps, the question bank, rubrics, faculty profiles and
early warnings from marks, with permissions, plan gate, tenant isolation and deletion of names."""

from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.test_outcomes import CS101, CS201, course, import_program, owner_rows, scope_to, signed_in, teach
from tests.world import OWNER_URL, World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

VERSION = {
    "version": "2026",
    "effectiveFrom": "2026-09-01",
    "changes": "Adds a capstone project.",
    "steps": ["Department board", "Academic council"],
}


async def owner_exec(sql: str, **params: Any) -> None:
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        await conn.execute(text(sql), params)
    await engine.dispose()


async def ok(response: Any, status: int = 200) -> Any:
    assert response.status_code == status, response.text
    return response.json() if response.content else None


async def program_with_marks(world: World) -> dict[str, Any]:
    client, headers = await signed_in(world, "a-admin")
    program = await import_program(client, headers)
    for code, csv in (("CS101", CS101), ("CS201", CS201)):
        await ok(
            await client.post(f"/v1/courses/{course(program, code)['id']}/marks", json={"csv": csv}, headers=headers),
            201,
        )
    await client.aclose()
    return program


async def test_curriculum_versions_go_through_their_steps(world: World) -> None:
    admin, admin_h = await signed_in(world, "a-admin")  # QA Director: Edit and Approve
    program = await import_program(admin, admin_h)
    await scope_to(world, "a-coordinator", program)
    coordinator, coord_h = await signed_in(world, "a-coordinator")  # Edit, not Approve
    base = f"/v1/programs/{program['id']}/curriculum"

    created = await ok(await coordinator.post(base, json=VERSION, headers=coord_h), 201)
    assert created["status"] == "draft" and [s["name"] for s in created["steps"]] == VERSION["steps"]
    duplicate = await coordinator.post(base, json={**VERSION, "version": " 2026 "}, headers=coord_h)
    assert duplicate.status_code == 409 and duplicate.json() == {"error": "curriculum_version_exists"}
    bad = await coordinator.post(base, json={**VERSION, "steps": ["Board", "board"]}, headers=coord_h)
    assert bad.status_code == 422
    path = f"/v1/curriculum/{created['id']}"
    edited = await ok(
        await coordinator.put(
            path, json={**VERSION, "steps": ["Department board", "Faculty board", "Council"]}, headers=coord_h
        )
    )
    assert len(edited["steps"]) == 3

    await ok(await coordinator.post(f"{path}/submit", headers=coord_h))
    assert (await coordinator.put(path, json=VERSION, headers=coord_h)).json() == {"error": "curriculum_not_draft"}
    assert (await coordinator.post(f"{path}/approve-step", headers=coord_h)).status_code == 403

    one = await ok(await admin.post(f"{path}/approve-step", headers=admin_h))
    assert one["status"] == "submitted" and [s["done"] for s in one["steps"]] == [True, False, False]
    assert one["steps"][0]["doneBy"] == "a-admin"
    returned = await ok(await admin.post(f"{path}/return", json={"note": "Add the credit table."}, headers=admin_h))
    assert returned["status"] == "draft" and returned["returnNote"] == "Add the credit table."
    assert not any(s["done"] for s in returned["steps"])

    await ok(await coordinator.post(f"{path}/submit", headers=coord_h))
    # Separation of duties (QA review, phase 11): one person decides one step of a version, so three steps need three
    # approvers. Two more QA Directors stand in for the department and council chairs.
    for key in ("a-faculty", "a-suspended"):
        await owner_exec("UPDATE users SET role = 'qaDirector', status = 'active' WHERE id = :u", u=world.users[key])
    await ok(await admin.post(f"{path}/approve-step", headers=admin_h))
    again = await admin.post(f"{path}/approve-step", headers=admin_h)
    assert again.status_code == 409 and again.json() == {"error": "already_decided"}
    for key in ("a-faculty", "a-suspended"):
        other, other_h = await signed_in(world, key)
        final = await ok(await other.post(f"{path}/approve-step", headers=other_h))
        await other.aclose()
    assert final["status"] == "approved" and final["current"] and final["approvedAt"]
    assert (await admin.post(f"{path}/approve-step", headers=admin_h)).status_code == 409
    assert (await coordinator.delete(path, headers=coord_h)).status_code == 409

    # A later draft is not in force; the approved one stays current.
    later = await ok(
        await coordinator.post(
            base, json={**VERSION, "version": "2027", "effectiveFrom": "2027-09-01"}, headers=coord_h
        ),
        201,
    )
    listed = await ok(await coordinator.get(base))
    assert [(v["version"], v["current"]) for v in listed] == [("2027", False), ("2026", True)]
    await ok(await coordinator.delete(f"/v1/curriculum/{later['id']}", headers=coord_h), 204)

    log = [entry["action"] for entry in await ok(await admin.get("/v1/audit-log"))]
    for action in (
        "curriculumCreated",
        "curriculumSubmitted",
        "curriculumStepApproved",
        "curriculumReturned",
        "curriculumApproved",
        "curriculumDeleted",
    ):
        assert action in log
    await admin.aclose()
    await coordinator.aclose()


async def test_question_bank_review_and_approval(world: World) -> None:
    admin, admin_h = await signed_in(world, "a-admin")
    program = await import_program(admin, admin_h)
    cs101, cs201 = course(program, "CS101"), course(program, "CS201")
    await scope_to(world, "a-coordinator", program)
    coordinator, coord_h = await signed_in(world, "a-coordinator")
    body = {"cloId": cs101["clos"][0]["id"], "text": "Define an algorithm.", "bloom": "remember", "marks": 5}

    wrong = await coordinator.post(
        f"/v1/courses/{cs101['id']}/questions", json={**body, "cloId": cs201["clos"][0]["id"]}, headers=coord_h
    )
    assert wrong.status_code == 404 and wrong.json() == {"error": "clo_not_found"}
    question = await ok(await coordinator.post(f"/v1/courses/{cs101['id']}/questions", json=body, headers=coord_h), 201)
    assert question["status"] == "draft" and question["cloCode"] == "CLO1" and question["author"] == "a-coordinator"
    path = f"/v1/questions/{question['id']}"

    own = await coordinator.post(f"{path}/review", headers=coord_h)
    assert own.status_code == 409 and own.json() == {"error": "own_question"}
    early = await admin.post(f"{path}/approve", headers=admin_h)
    assert early.status_code == 409 and early.json() == {"error": "question_not_reviewed"}
    assert (await ok(await admin.post(f"{path}/review", headers=admin_h)))["reviewedBy"] == "a-admin"
    approved = await ok(await admin.post(f"{path}/approve", headers=admin_h))
    assert approved["status"] == "approved" and approved["approvedBy"] == "a-admin"

    # Faculty may not edit someone else's question, even in a course they teach; the author's edit returns it
    # to draft.
    await teach(world, "a-faculty", cs101["id"])
    faculty, faculty_h = await signed_in(world, "a-faculty")
    assert (await faculty.put(path, json=body, headers=faculty_h)).status_code == 403
    edited = await ok(await coordinator.put(path, json={**body, "bloom": "analyze"}, headers=coord_h))
    assert edited["status"] == "draft" and edited["reviewedBy"] is None and edited["bloom"] == "analyze"

    listed = await ok(await faculty.get(f"/v1/programs/{program['id']}/questions"))
    assert [q["id"] for q in listed] == [question["id"]]
    # Exam text never reaches the audit log.
    rows = await owner_rows("SELECT details::text FROM audit_log WHERE target_id = :id", id=question["id"])
    assert rows and not any("algorithm" in (details or "") for (details,) in rows)

    # External Reviewers do not see the bank.
    await owner_exec(
        "UPDATE users SET role = 'externalReviewer', access_expires_at = now() + interval '10 days' WHERE id = :id",
        id=world.users["a-faculty"],
    )
    reviewer, _ = await signed_in(world, "a-faculty")
    assert (await reviewer.get(f"/v1/programs/{program['id']}/questions")).status_code == 403

    await ok(await admin.delete(path, headers=admin_h), 204)
    for client in (admin, coordinator, faculty, reviewer):
        await client.aclose()


async def test_rubrics_add_up_to_100_and_use_the_course_clos(world: World) -> None:
    client, headers = await signed_in(world, "a-admin")
    program = await import_program(client, headers)
    cs101, cs201 = course(program, "CS101"), course(program, "CS201")
    clo1 = cs101["clos"][0]["id"]
    body = {
        "title": "Lab report",
        "criteria": [
            {"name": "Method", "weight": 60, "cloId": clo1, "description": "Steps are clear."},
            {"name": "Writing", "weight": 40},
        ],
    }
    short = {**body, "criteria": [{"name": "Method", "weight": 90}]}
    assert (await client.post(f"/v1/courses/{cs101['id']}/rubrics", json=short, headers=headers)).status_code == 422
    other = {**body, "criteria": [{"name": "Method", "weight": 100, "cloId": cs201["clos"][0]["id"]}]}
    response = await client.post(f"/v1/courses/{cs101['id']}/rubrics", json=other, headers=headers)
    assert response.status_code == 422 and response.json() == {"error": "clo_not_in_course"}

    rubric = await ok(await client.post(f"/v1/courses/{cs101['id']}/rubrics", json=body, headers=headers), 201)
    assert [(c["name"], c["cloCode"]) for c in rubric["criteria"]] == [("Method", "CLO1"), ("Writing", None)]
    renamed = await ok(await client.put(f"/v1/rubrics/{rubric['id']}", json={**body, "title": "Lab"}, headers=headers))
    assert renamed["title"] == "Lab"
    assert [r["title"] for r in await ok(await client.get(f"/v1/programs/{program['id']}/rubrics"))] == ["Lab"]
    await ok(await client.delete(f"/v1/rubrics/{rubric['id']}", headers=headers), 204)
    assert await ok(await client.get(f"/v1/programs/{program['id']}/rubrics")) == []
    await client.aclose()


async def test_faculty_profiles_belong_to_their_accounts(world: World) -> None:
    admin, admin_h = await signed_in(world, "a-admin")
    program = await import_program(admin, admin_h)
    faculty, faculty_h = await signed_in(world, "a-faculty")
    mine = await ok(await faculty.get("/v1/faculty/me"))
    assert mine["exists"] is False and mine["workloadLimit"] == 12

    await teach(world, "a-faculty", course(program, "CS101")["id"])
    profile = {
        "rank": "Assistant Professor",
        "qualification": "PhD Computer Science",
        "specialisation": "Algorithms",
        "teachingHours": "13.5",
        "advisees": 8,
        "research": [{"title": "Sorting at scale", "year": 2025, "kind": "journal"}],
    }
    saved = await ok(await faculty.put("/v1/faculty/me", json=profile, headers=faculty_h))
    assert saved["exists"] and saved["teachingHours"] == 13.5 and [c["code"] for c in saved["courses"]] == ["CS101"]
    bad = await faculty.put("/v1/faculty/me", json={**profile, "teachingHours": "120"}, headers=faculty_h)
    assert bad.status_code == 422

    user_id = str(world.users["a-faculty"])
    assert (
        await faculty.put(f"/v1/faculty/{user_id}/workload-limit", json={"workloadLimit": 20}, headers=faculty_h)
    ).status_code == 403
    limited = await ok(
        await admin.put(f"/v1/faculty/{user_id}/workload-limit", json={"workloadLimit": "12"}, headers=admin_h)
    )
    assert limited["workloadLimit"] == 12
    listed = await ok(await admin.get("/v1/faculty"))
    assert [(p["name"], p["rank"]) for p in listed] == [("a-faculty", "Assistant Professor")]

    other, _ = await signed_in(world, "b-admin")
    assert await ok(await other.get("/v1/faculty")) == []

    # "Delete my data" removes the profile with the account.
    await ok(await faculty.post("/v1/me/deletion", headers=faculty_h))
    assert await owner_rows("SELECT 1 FROM faculty_profiles WHERE user_id = :id", id=world.users["a-faculty"]) == []
    for client in (admin, faculty, other):
        await client.aclose()


async def test_early_warnings_from_marks_by_pseudonymous_code(world: World) -> None:
    program = await program_with_marks(world)
    await scope_to(world, "a-coordinator", program)
    coordinator, coord_h = await signed_in(world, "a-coordinator")
    base = f"/v1/programs/{program['id']}/early-warnings"
    result = await ok(await coordinator.get(base))
    assert result["students"] == 6 and result["passThreshold"] == 50
    by_flags = sorted((w["level"], tuple(w["flags"])) for w in result["warnings"])
    assert by_flags == [
        ("low", ("failedCourse",)),
        ("low", ("failedCourse",)),
        ("low", ("missedAssessment",)),
        ("medium", ("failedCourse", "fallingMarks")),
        ("medium", ("failedCourse", "missedAssessment")),
    ]
    assert [w["level"] for w in result["warnings"]][:2] == ["medium", "medium"]
    assert all(w["code"].startswith("S-") and len(w["code"]) == 10 for w in result["warnings"])
    assert "S03" not in str(result)

    # An adviser checks one student by id (any case); the id itself is never returned or stored.
    s03 = await ok(await coordinator.post(f"{base}/lookup", json={"studentId": "s03"}, headers=coord_h))
    assert s03["flags"] == ["failedCourse", "fallingMarks"]
    assert [(t["term"], t["average"]) for t in s03["terms"]] == [("2025-26 Fall", 56.7), ("2025-26 Spring", 43.3)]
    assert [(c["code"], c["average"], c["failed"]) for c in s03["courses"]] == [
        ("CS101", 56.7, False),
        ("CS201", 43.3, True),
    ]
    s01 = await ok(await coordinator.post(f"{base}/lookup", json={"studentId": "S01"}, headers=coord_h))
    assert s01["flags"] == [] and s01["level"] is None
    unknown = await coordinator.post(f"{base}/lookup", json={"studentId": "S99"}, headers=coord_h)
    assert unknown.status_code == 404 and unknown.json() == {"error": "student_not_found"}

    faculty, _ = await signed_in(world, "a-faculty")
    assert (await faculty.get(base)).status_code == 403  # needs the Review right
    other, _ = await signed_in(world, "b-qa")
    assert (await other.get(base)).status_code == 404  # another university's programme
    for client in (coordinator, faculty, other):
        await client.aclose()


async def test_academics_come_with_the_outcomes_plans(world: World) -> None:
    await world.set_plan("a", "basic")
    client, _ = await signed_in(world, "a-admin")
    for path in ("/v1/faculty", "/v1/faculty/me"):
        response = await client.get(path)
        assert response.status_code == 402 and response.json() == {"error": "plan_required"}, path
    await client.aclose()


# --- QA pass (phase 11): known bugs, each shown by a strict xfail until the product is fixed ---


@pytest.mark.xfail(
    strict=True,
    reason="QA bug: fallingMarks compares terms in course import order (services/academics.py _warnings), while the "
    "outcomes trend orders dated terms by start date since phase 11; with dated terms the flag points the wrong way",
)
async def test_falling_marks_follow_the_term_dates(world: World) -> None:
    program = await program_with_marks(world)
    admin, h = await signed_in(world, "a-admin")
    # The Spring offering ran first: S03 went from 43.3 (Spring) to 56.7 (Fall), which is rising, not falling.
    for name, starts in (("2025-26 Spring", "2025-01-15"), ("2025-26 Fall", "2025-09-01")):
        await ok(await admin.put(f"/v1/terms/{name}", json={"startsOn": starts}, headers=h))
    detail = await ok(await admin.get(f"/v1/programs/{program['id']}"))
    assert [p["term"] for p in detail["trend"]] == ["2025-26 Spring", "2025-26 Fall"]  # the trend follows the dates
    base = f"/v1/programs/{program['id']}/early-warnings"
    s03 = await ok(await admin.post(f"{base}/lookup", json={"studentId": "S03"}, headers=h))
    assert [t["term"] for t in s03["terms"]] == ["2025-26 Spring", "2025-26 Fall"]
    assert "fallingMarks" not in s03["flags"]
    await admin.aclose()


@pytest.mark.xfail(
    strict=True,
    reason="QA bug: lowAttendance compares the attendance rounded to one decimal with 75 (services/academics.py), so "
    "500 of 667 sessions (74.96%) shows as 75.0 and is not flagged; every other threshold uses the exact value",
)
async def test_attendance_just_below_75_percent_is_flagged(world: World) -> None:
    program = await program_with_marks(world)
    admin, h = await signed_in(world, "a-admin")
    cs101 = course(program, "CS101")["id"]
    csv = "student_id,sessions,attended\nS01,667,500\n"
    assert (await ok(await admin.post(f"/v1/courses/{cs101}/attendance", json={"csv": csv}, headers=h), 201)) == {
        "rows": 1
    }
    base = f"/v1/programs/{program['id']}/early-warnings"
    s01 = await ok(await admin.post(f"{base}/lookup", json={"studentId": "S01"}, headers=h))
    assert 500 / 667 * 100 < 75
    assert "lowAttendance" in s01["flags"]
    await admin.aclose()
