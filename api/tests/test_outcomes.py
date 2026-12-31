"""OBE-1, OBE-2 and CRS-1 through the HTTP API: programme import, mapping edits, marks import (all or nothing,
pseudonymous), attainment matching the hand-worked example, course files and approval, permissions, tenant
isolation and deletion of names (rule 3.4, 3.6)."""

import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.services.course_files import CHECKLIST
from tests.world import OWNER_URL, World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

DATA = Path(__file__).parent / "data"
PROGRAM: dict[str, Any] = json.loads(
    (Path(__file__).parents[1] / "app" / "seed" / "sample-program.json").read_text("utf-8")
)
CS101 = (DATA / "marks-cs101.csv").read_text("utf-8")
CS201 = (DATA / "marks-cs201.csv").read_text("utf-8")


async def owner_rows(sql: str, **params: Any) -> list[Any]:
    engine = create_async_engine(OWNER_URL)
    async with engine.connect() as conn:
        rows = list((await conn.execute(text(sql), params)).all())
    await engine.dispose()
    return rows


async def signed_in(world: World, key: str) -> tuple[httpx.AsyncClient, dict[str, str]]:
    client = world.client()
    csrf = await world.sign_in(client, key)
    return client, {"x-csrf-token": csrf}


async def import_program(
    client: httpx.AsyncClient, headers: dict[str, str], body: dict[str, Any] = PROGRAM
) -> dict[str, Any]:
    response = await client.post("/v1/programs", json=body, headers=headers)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def owner_run(sql: str, **params: Any) -> None:
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        await conn.execute(text(sql), params)
    await engine.dispose()


async def scope_to(world: World, key: str, program: dict[str, Any]) -> None:
    """Gives a Programme Coordinator the programme (phase 11, role scoping)."""
    await owner_run(
        "INSERT INTO user_programs (university_id, user_id, program_id) "
        "SELECT university_id, id, :p FROM users WHERE id = :u",
        p=program["id"],
        u=world.users[key],
    )


async def teach(world: World, key: str, course_id: str) -> None:
    """Makes the account the course's instructor (phase 11, role scoping)."""
    await owner_run("UPDATE courses SET instructor_id = :u WHERE id = :c", u=world.users[key], c=course_id)


def course(program: dict[str, Any], code: str) -> dict[str, Any]:
    found: dict[str, Any] = next(c for c in program["courses"] if c["code"] == code)
    return found


async def test_marks_reproduce_the_hand_worked_example(world: World) -> None:
    client, headers = await signed_in(world, "a-admin")
    program = await import_program(client, headers)
    assert [p["attainment"] for p in program["plos"]] == [None, None, None]  # no marks: no data, not 0%
    for code, csv in (("CS101", CS101), ("CS201", CS201)):
        response = await client.post(
            f"/v1/courses/{course(program, code)['id']}/marks", json={"csv": csv}, headers=headers
        )
        assert response.status_code == 201, response.text
    assert response.json()["rows"] == 11 and response.json()["students"] == 4

    detail = (await client.get(f"/v1/programs/{program['id']}")).json()
    clos = {
        (c["code"], clo["code"]): (clo["attainment"], clo["students"], clo["attained"])
        for c in detail["courses"]
        for clo in c["clos"]
    }
    assert clos == {
        ("CS101", "CLO1"): (60.0, 5, False),
        ("CS101", "CLO2"): (80.0, 5, True),
        ("CS201", "CLO1"): (50.0, 4, False),
        ("CS201", "CLO2"): (66.7, 3, False),
        ("CS201", "CLO3"): (None, 0, None),
    }
    assert course(detail, "CS101")["ploAttainment"] == {"PLO1": 65.0, "PLO2": 80.0}
    assert course(detail, "CS201")["ploAttainment"] == {"PLO2": 50.0, "PLO3": 66.7}
    assert [(p["code"], p["attainment"], p["attained"]) for p in detail["plos"]] == [
        ("PLO1", 65.0, False),
        ("PLO2", 62.0, False),
        ("PLO3", 66.7, True),
    ]
    assert [(t["term"], t["attainment"]) for t in detail["trend"]] == [("2025-26 Fall", 72.5), ("2025-26 Spring", 58.3)]


async def test_marks_import_is_all_or_nothing_with_line_numbers(world: World) -> None:
    client, headers = await signed_in(world, "a-admin")
    program = await import_program(client, headers)
    url = f"/v1/courses/{course(program, 'CS101')['id']}/marks"
    assert (await client.post(url, json={"csv": CS101}, headers=headers)).status_code == 201
    bad = "\n".join(
        [
            "student_id,course_code,assessment,clo_code,mark_percent",
            "S01,CS101,Quiz 1,CLO1,80",
            "S02,CS999,Quiz 1,CLO1,80",
            "S03,CS101,Quiz 1,CLO9,80",
            "S04,CS101,Quiz 1,CLO1,101",
            "S05,CS101,Quiz 1,CLO1,12.345",
            "S01,CS101,quiz 1,CLO1,70",
            "S06,CS101,Quiz 1",
            ",CS101,Quiz 1,CLO1,50",
        ]
    )
    response = await client.post(url, json={"csv": bad}, headers=headers)
    assert response.status_code == 422
    assert response.json() == {
        "error": "invalid_marks",
        "fields": [
            "row:3:course_mismatch",
            "row:4:clo_unknown",
            "row:5:mark_invalid",
            "row:6:mark_invalid",
            "row:7:duplicate",
            "row:8:columns",
            "row:9:student_id",
        ],
    }
    # The earlier import is untouched.
    detail = (await client.get(f"/v1/programs/{program['id']}")).json()
    assert course(detail, "CS101")["marksRows"] == 14
    empty = await client.post(
        url, json={"csv": "student_id,course_code,assessment,clo_code,mark_percent\n"}, headers=headers
    )
    assert empty.json()["error"] == "no_rows"
    # A new good import replaces the marks; the import history stays.
    one = "S01,CS101,Final,CLO2,90\n"
    assert (await client.post(url, json={"csv": "﻿" + one}, headers=headers)).json()["rows"] == 1
    assert (
        len(await owner_rows("SELECT 1 FROM mark_imports WHERE course_id = :c", c=course(program, "CS101")["id"])) == 2
    )


async def test_student_ids_are_never_stored(world: World) -> None:
    client, headers = await signed_in(world, "a-admin")
    program = await import_program(client, headers)
    await client.post(f"/v1/courses/{course(program, 'CS101')['id']}/marks", json={"csv": CS101}, headers=headers)
    refs = {
        row[0]
        for row in await owner_rows("SELECT student_ref FROM marks WHERE university_id = :u", u=world.universities["a"])
    }
    assert len(refs) == 5 and all(len(ref) == 32 and not ref.startswith("S0") for ref in refs)
    dumped = await owner_rows(
        "SELECT row_to_json(m)::text FROM marks m WHERE university_id = :u", u=world.universities["a"]
    )
    assert not any('"S01"' in row[0] for row in dumped)


async def test_mapping_edits_change_attainment_and_are_audited(world: World) -> None:
    client, headers = await signed_in(world, "a-coordinator")
    admin, admin_headers = await signed_in(world, "a-admin")
    program = await import_program(admin, admin_headers)
    await scope_to(world, "a-coordinator", program)
    cs101 = course(program, "CS101")
    await client.post(f"/v1/courses/{cs101['id']}/marks", json={"csv": CS101}, headers=headers)
    plo1 = next(p for p in program["plos"] if p["code"] == "PLO1")
    clo2 = next(c for c in cs101["clos"] if c["code"] == "CLO2")
    url = f"/v1/clos/{clo2['id']}/plos/{plo1['id']}"
    assert (await client.put(url, json={"level": 3}, headers=headers)).status_code == 204
    detail = (await client.get(f"/v1/programs/{program['id']}")).json()
    assert course(detail, "CS101")["ploAttainment"]["PLO1"] == 70.0  # (60*3 + 80*3) / 6
    assert (await client.put(url, json={"level": 0}, headers=headers)).status_code == 204
    detail = (await client.get(f"/v1/programs/{program['id']}")).json()
    assert course(detail, "CS101")["ploAttainment"]["PLO1"] == 60.0
    assert (await client.put(url, json={"level": 4}, headers=headers)).status_code == 422
    audit = await owner_rows(
        "SELECT details FROM audit_log WHERE university_id = :u AND action = 'mappingChanged' ORDER BY created_at",
        u=world.universities["a"],
    )
    assert [(row[0]["from"], row[0]["to"]) for row in audit] == [(1, 3), (3, 0)]
    # A CLO and a PLO from different programmes cannot be linked.
    other = await import_program(admin, admin_headers, {**PROGRAM, "code": "OTHER"})
    foreign_plo = other["plos"][0]["id"]
    assert (
        await client.put(f"/v1/clos/{clo2['id']}/plos/{foreign_plo}", json={"level": 1}, headers=headers)
    ).status_code == 404


async def test_import_rules_and_permissions(world: World) -> None:
    admin, admin_headers = await signed_in(world, "a-admin")
    program = await import_program(admin, admin_headers)
    assert (await admin.post("/v1/programs", json=PROGRAM, headers=admin_headers)).json()["error"] == "program_exists"
    broken = {
        **PROGRAM,
        "code": "BROKEN",
        "courses": [{**PROGRAM["courses"][0], "clos": [{"code": "CLO1", "statement": "x", "plos": {"PLO9": 1}}]}],
    }
    assert (await admin.post("/v1/programs", json=broken, headers=admin_headers)).status_code == 422
    coordinator, coordinator_headers = await signed_in(world, "a-coordinator")
    assert (
        await coordinator.post("/v1/programs", json={**PROGRAM, "code": "X"}, headers=coordinator_headers)
    ).status_code == 403
    # University Admin administers but does not edit outcomes.
    b_admin, b_headers = await signed_in(world, "b-admin")
    b_program = await import_program(b_admin, b_headers)
    b_course = course(b_program, "CS101")
    assert (
        await b_admin.post(f"/v1/courses/{b_course['id']}/marks", json={"csv": CS101}, headers=b_headers)
    ).status_code == 403
    assert (
        await coordinator.post(f"/v1/courses/{course(program, 'CS101')['id']}/marks", json={"csv": CS101})
    ).status_code == 403  # no CSRF
    audit = await owner_rows(
        "SELECT action FROM audit_log WHERE university_id = :u AND action IN ('programImported', 'marksImported')",
        u=world.universities["a"],
    )
    assert [row[0] for row in audit] == ["programImported"]


async def test_another_university_cannot_see_or_change_outcomes(world: World) -> None:
    admin, admin_headers = await signed_in(world, "a-admin")
    program = await import_program(admin, admin_headers)
    cs101 = course(program, "CS101")
    other, other_headers = await signed_in(world, "b-qa")
    assert (await other.get("/v1/programs")).json() == []
    assert (await other.get(f"/v1/programs/{program['id']}")).status_code == 404
    assert (
        await other.post(f"/v1/courses/{cs101['id']}/marks", json={"csv": CS101}, headers=other_headers)
    ).status_code == 404
    plo = program["plos"][0]["id"]
    assert (
        await other.put(f"/v1/clos/{cs101['clos'][0]['id']}/plos/{plo}", json={"level": 1}, headers=other_headers)
    ).status_code == 404
    assert (await other.get("/v1/course-files")).json() == []
    assert (await other.get(f"/v1/course-files/{cs101['id']}")).status_code == 404
    assert (
        await other.patch(
            f"/v1/course-files/{cs101['id']}/items/courseOutline", json={"done": True}, headers=other_headers
        )
    ).status_code == 404
    # B importing the same programme code is fine: codes are per university.
    await import_program(other, other_headers)
    assert len((await admin.get("/v1/programs")).json()) == 1


async def test_course_file_checklist_report_and_approval(world: World) -> None:
    admin, admin_headers = await signed_in(world, "a-admin")
    coordinator, headers = await signed_in(world, "a-coordinator")
    program = await import_program(admin, admin_headers)
    await scope_to(world, "a-coordinator", program)
    course_id = course(program, "CS101")["id"]
    files = (await coordinator.get("/v1/course-files")).json()
    assert [(f["code"], f["itemsTotal"], f["requiredRemaining"], f["reportStatus"]) for f in files] == [
        ("CS101", len(CHECKLIST), 8, "empty"),
        ("CS201", len(CHECKLIST), 8, "empty"),
    ]
    empty_draft = (
        await coordinator.post(f"/v1/course-files/{course_id}/report/draft", json={"locale": "en"}, headers=headers)
    ).json()
    assert "No marks have been imported" in empty_draft["narrative"] and empty_draft["sources"] == []

    await coordinator.post(f"/v1/courses/{course_id}/marks", json={"csv": CS101}, headers=headers)
    draft = (
        await coordinator.post(f"/v1/course-files/{course_id}/report/draft", json={"locale": "en"}, headers=headers)
    ).json()
    assert "5 students were assessed" in draft["narrative"]
    assert "CLO1: 60.0% of 5 students achieved it (target 70%): not attained." in draft["narrative"]
    assert "CLO2: 80.0% of 5 students achieved it (target 70%): attained." in draft["narrative"]
    assert "PLO1 65.0%, PLO2 80.0%" in draft["narrative"]
    assert draft["sources"][1:] == ["CLO1", "CLO2"]
    arabic = (
        await coordinator.post(f"/v1/course-files/{course_id}/report/draft", json={"locale": "ar"}, headers=headers)
    ).json()
    assert "غير متحقق" in arabic["narrative"]
    assert (await coordinator.get(f"/v1/course-files/{course_id}")).json()[
        "reportStatus"
    ] == "empty"  # drafts are not stored

    approve = f"/v1/course-files/{course_id}/report/approve"
    assert (await coordinator.post(approve, headers=headers)).status_code == 403  # coordinators do not approve
    assert (
        await coordinator.put(f"/v1/course-files/{course_id}/report", json=draft, headers=headers)
    ).status_code == 204
    assert (await admin.post(approve, headers=admin_headers)).json()["error"] == "required_items_remaining"
    for key, required in CHECKLIST:
        if required:
            response = await coordinator.patch(
                f"/v1/course-files/{course_id}/items/{key}", json={"done": True}, headers=headers
            )
            assert response.status_code == 204
    assert (
        await coordinator.patch(f"/v1/course-files/{course_id}/items/nope", json={"done": True}, headers=headers)
    ).status_code == 404
    assert (await admin.post(approve, headers=admin_headers)).status_code == 204

    detail = (await admin.get(f"/v1/course-files/{course_id}")).json()
    assert (
        detail["reportStatus"] == "approved" and detail["approvedBy"] == "a-admin" and detail["requiredRemaining"] == 0
    )
    assert detail["items"][0]["doneBy"] == "a-coordinator"
    assert detail["outcomes"]["clos"][0]["attainment"] == 60.0
    # Approval locks the file: checklist, report and marks.
    locked = [
        await coordinator.patch(
            f"/v1/course-files/{course_id}/items/courseOutline", json={"done": False}, headers=headers
        ),
        await coordinator.put(f"/v1/course-files/{course_id}/report", json={"narrative": "changed"}, headers=headers),
        await coordinator.post(f"/v1/courses/{course_id}/marks", json={"csv": CS101}, headers=headers),
        await admin.post(approve, headers=admin_headers),
    ]
    assert [r.json()["error"] for r in locked] == ["course_file_locked"] * 4
    actions = await owner_rows(
        "SELECT action, count(*) FROM audit_log WHERE university_id = :u AND target_type = 'courseFile' "
        "GROUP BY action ORDER BY action",
        u=world.universities["a"],
    )
    assert [(a, n) for a, n in actions] == [
        ("courseFileUpdated", 8),
        ("courseReportApproved", 1),
        ("courseReportSaved", 1),
    ]


async def test_deleting_a_user_removes_their_name_from_outcome_records(world: World) -> None:
    admin, admin_headers = await signed_in(world, "a-admin")
    coordinator, headers = await signed_in(world, "a-coordinator")
    program = await import_program(admin, admin_headers)
    await scope_to(world, "a-coordinator", program)
    course_id = course(program, "CS101")["id"]
    await coordinator.post(f"/v1/courses/{course_id}/marks", json={"csv": CS101}, headers=headers)
    await coordinator.patch(f"/v1/course-files/{course_id}/items/courseOutline", json={"done": True}, headers=headers)
    assert (await coordinator.post("/v1/me/deletion", headers=headers)).status_code == 200
    labels = await owner_rows(
        "SELECT imported_by_label FROM mark_imports WHERE university_id = :u "
        "UNION ALL SELECT done_by_label FROM course_file_items WHERE university_id = :u AND done",
        u=world.universities["a"],
    )
    assert [row[0] for row in labels] == ["Deleted user", "Deleted user"]
    # The marks and the attainment they give stay: they belong to the university, not to the person.
    detail = (await admin.get(f"/v1/programs/{program['id']}")).json()
    assert course(detail, "CS101")["ploAttainment"] == {"PLO1": 65.0, "PLO2": 80.0}


# --- QA pass (phase 11): known bugs, each shown by a strict xfail until the product is fixed ---


@pytest.mark.xfail(
    strict=True,
    reason="QA bug: the CLO-to-PLO mapping can still be changed while the course file is approved "
    "(services/outcomes.py set_mapping has no course_file_locked check), so an approved course's PLO figures move",
)
async def test_an_approved_course_file_locks_its_clo_to_plo_mapping(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h)
    cs101 = course(program, "CS101")
    await admin.post(f"/v1/courses/{cs101['id']}/marks", json={"csv": CS101}, headers=h)
    files = f"/v1/course-files/{cs101['id']}"
    for key, required in CHECKLIST:
        if required:
            assert (await admin.patch(f"{files}/items/{key}", json={"done": True}, headers=h)).status_code == 204
    assert (
        await admin.put(f"{files}/report", json={"narrative": "Both outcomes assessed."}, headers=h)
    ).status_code == 204
    assert (await admin.post(f"{files}/report/approve", headers=h)).status_code == 204
    before = course((await admin.get(f"/v1/programs/{program['id']}")).json(), "CS101")["ploAttainment"]

    plo1 = next(p for p in program["plos"] if p["code"] == "PLO1")
    clo2 = next(c for c in cs101["clos"] if c["code"] == "CLO2")
    changed = await admin.put(f"/v1/clos/{clo2['id']}/plos/{plo1['id']}", json={"level": 3}, headers=h)
    after = course((await admin.get(f"/v1/programs/{program['id']}")).json(), "CS101")["ploAttainment"]
    assert changed.status_code == 409 and changed.json() == {"error": "course_file_locked"}
    assert after == before
    await admin.aclose()


@pytest.mark.xfail(
    strict=True,
    reason="QA bug: 'Delete my data' leaves the instructor's name on their courses (courses.instructor is not in the "
    "relabel list in services/privacy.py; only instructor_id is cleared), so the deleted person stays named",
)
async def test_deleting_my_data_removes_my_name_from_the_courses_i_taught(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h)
    cs101 = course(program, "CS101")["id"]
    assigned = await admin.put(
        f"/v1/courses/{cs101}/instructor", json={"userId": str(world.users["a-faculty"])}, headers=h
    )
    assert assigned.status_code in (200, 204), assigned.text
    await owner_run("UPDATE users SET status = 'active' WHERE id = :id", id=world.users["a-faculty"])
    faculty, fh = await signed_in(world, "a-faculty")
    assert (await faculty.post("/v1/me/deletion", headers=fh)).status_code == 200
    detail = (await admin.get(f"/v1/programs/{program['id']}")).json()
    assert course(detail, "CS101")["instructorId"] is None
    assert course(detail, "CS101")["instructor"] != "a-faculty"
    await admin.aclose()


@pytest.mark.xfail(
    strict=True,
    reason="QA bug: 'Delete my data' leaves the name of whoever reopened an approved course file "
    "(course_files.reopened_by_label, phase 11 migration 0018, has no account id and is not relabelled)",
)
async def test_deleting_my_data_removes_my_name_from_reopened_course_files(world: World) -> None:
    await owner_run(
        "INSERT INTO users (university_id, email, name, role, status) VALUES (:u, :e, 'a-qa2', 'qaDirector', 'active')",
        u=world.universities["a"],
        e=world.email("a-qa2"),
    )
    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h)
    cs101 = course(program, "CS101")["id"]
    await admin.post(f"/v1/courses/{cs101}/marks", json={"csv": CS101}, headers=h)
    files = f"/v1/course-files/{cs101}"
    for key, required in CHECKLIST:
        if required:
            await admin.patch(f"{files}/items/{key}", json={"done": True}, headers=h)
    await admin.put(f"{files}/report", json={"narrative": "Both outcomes assessed."}, headers=h)
    assert (await admin.post(f"{files}/report/approve", headers=h)).status_code == 204
    second, sh = await signed_in(world, "a-qa2")
    assert (await second.post(f"{files}/reopen", json={"note": "Wrong marks file."}, headers=sh)).status_code == 204
    assert (await admin.get(files)).json()["reopenedBy"] == "a-qa2"
    assert (await second.post("/v1/me/deletion", headers=sh)).status_code == 200
    assert (await admin.get(files)).json()["reopenedBy"] != "a-qa2"
    await admin.aclose()
