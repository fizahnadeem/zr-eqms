"""Phase 11, slice 10: the Moodle connector (a fake Moodle behind the outbound guard), the grade item ID number
convention, Moodle's XML export, attendance, and the LMS signals in early warnings."""

import time
import uuid
from typing import Any
from urllib.parse import parse_qs

import httpx
import pytest

from app.core import outbound
from app.services import moodle
from tests.test_academics import ok, program_with_marks
from tests.test_outcomes import course, owner_rows, signed_in
from tests.world import World, needs_database, world

__all__ = ["world"]

TOKEN = "fake-moodle-token-123"
BASE = "https://moodle.example.ac/lms"
DAY = 86400


class FakeMoodle:
    """Answers the four web service functions the connector uses, as Moodle 4.5 does."""

    def __init__(self) -> None:
        self.down = False
        self.calls: list[str] = []
        now = int(time.time())
        student = [{"roleid": 5, "name": "", "shortname": "student", "sortorder": 0}]
        teacher = [{"roleid": 3, "name": "", "shortname": "editingteacher", "sortorder": 0}]
        self.users = [
            {"id": 11, "username": "s01", "idnumber": "S01", "lastcourseaccess": now - DAY, "roles": student},
            {"id": 12, "username": "s02", "idnumber": "S02", "lastcourseaccess": now - 30 * DAY, "roles": student},
            {"id": 13, "username": "s03", "idnumber": "S03", "lastcourseaccess": 0, "roles": student},
            {"id": 14, "username": "guest1", "idnumber": "", "lastcourseaccess": now, "roles": student},
            # A teacher with an ID number and a test attempt: never a student (QA review).
            {"id": 15, "username": "t01", "idnumber": "T01", "lastcourseaccess": now - 40 * DAY, "roles": teacher},
        ]

    @staticmethod
    def item(name: str, idnumber: str, raw: float | None, high: float = 20, kind: str = "mod") -> dict[str, Any]:
        return {
            "id": abs(hash(name)) % 1000,
            "itemname": name,
            "itemtype": kind,
            "idnumber": idnumber,
            "graderaw": raw,
            "grademin": 0,
            "grademax": high,
        }

    def grades(self) -> list[dict[str, Any]]:
        def items(quiz: float | None, mid: float) -> list[dict[str, Any]]:
            return [
                self.item("Quiz 1", "QUIZ1-CLO1", quiz),
                self.item("Midterm", "MIDTERM-CLO2", mid, high=50),
                self.item("Attendance bonus", "", 5),
                self.item("Essay", "ESSAY", 10),
                self.item("Lab", "LAB-CLO9", 10),
                self.item("Course total", "", 70, high=70, kind="course"),
            ]

        return [
            {"userid": 11, "gradeitems": items(18, 40)},
            {"userid": 12, "gradeitems": items(8, 20)},
            {"userid": 13, "gradeitems": items(None, 45)},
            {"userid": 14, "gradeitems": items(10, 10)},
            {"userid": 15, "gradeitems": items(20, 50)},
        ]

    def handle(self, request: httpx.Request) -> httpx.Response:
        assert request.method == "POST" and request.url.path == "/lms/webservice/rest/server.php"
        assert "wstoken" not in str(request.url)
        form = {key: values[0] for key, values in parse_qs(request.content.decode()).items()}
        if self.down:
            return httpx.Response(503, json={})
        if form.get("wstoken") != TOKEN:
            return httpx.Response(
                200, json={"exception": "moodle_exception", "errorcode": "invalidtoken", "message": "x"}
            )
        function = form["wsfunction"]
        self.calls.append(function)
        if function == "core_webservice_get_site_info":
            names = list(moodle.REQUIRED_FUNCTIONS)
            return httpx.Response(
                200, json={"sitename": "Demo LMS", "release": "4.5.2", "functions": [{"name": n} for n in names]}
            )
        if function == "core_course_get_courses_by_field":
            found = [{"id": 77, "shortname": "CS101-F25"}] if form["value"] == "CS101-F25" else []
            return httpx.Response(200, json={"courses": found, "warnings": []})
        if function == "core_enrol_get_enrolled_users":
            assert form["courseid"] == "77" and "idnumber" in form["options[0][value]"]
            assert "roles" in form["options[0][value]"]
            return httpx.Response(200, json=self.users)
        if function == "gradereport_user_get_grade_items":
            assert form["userid"] == "0"
            return httpx.Response(200, json={"usergrades": self.grades(), "warnings": []})
        return httpx.Response(200, json={"exception": "x", "errorcode": "invalidrecord", "message": "x"})


@pytest.fixture
def fake() -> Any:
    site = FakeMoodle()
    outbound.set_transport_for_tests(httpx.MockTransport(site.handle))
    yield site
    outbound.set_transport_for_tests(None)


def test_grade_item_id_numbers_split_at_the_last_hyphen() -> None:
    clos = {"CLO1": uuid.uuid4(), "CLO2": uuid.uuid4()}
    assert moodle.split_idnumber("MIDTERM-Q1-clo2", clos) == ("MIDTERM-Q1", clos["CLO2"], "CLO2")
    assert moodle.split_idnumber("", clos) == "no_idnumber"
    assert moodle.split_idnumber("ESSAY", clos) == "not_convention"
    assert moodle.split_idnumber("-CLO1", clos) == "not_convention"
    assert moodle.split_idnumber("LAB-CLO9", clos) == "clo_unknown"


def test_xml_export_refuses_entities_and_reads_percentages() -> None:
    class Clo:
        def __init__(self, code: str) -> None:
            self.code, self.id = code, uuid.uuid4()

    clos: Any = [Clo("CLO1")]
    bomb = '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaa">]><results></results>'
    with pytest.raises(Exception, match="moodle_xml_invalid"):
        moodle.parse_xml(bomb, uuid.uuid4(), clos)
    xml = (
        "<results batch='x'>"
        "<result><state>new</state><assignment>QUIZ1-CLO1</assignment><student>S01</student>"
        "<score>85,5 %</score></result>"
        "<result><assignment>QUIZ1-CLO1</assignment><student>S02</student><score>17.00</score></result>"
        "<result><assignment>QUIZ1-CLO1</assignment><student></student><score>50.00 %</score></result>"
        "<result><assignment>ESSAY</assignment><student>S03</student><score>50.00 %</score></result>"
        "</results>"
    )
    mapped = moodle.parse_xml(xml, uuid.uuid4(), clos)
    assert [str(m.percent) for m in mapped.marks] == ["85.50"]
    assert mapped.without_number == 1
    assert mapped.skipped == {"QUIZ1-CLO1": "not_percent", "ESSAY": "not_convention"}


@needs_database
async def test_moodle_connection_sync_attendance_and_early_warnings(world: World, fake: FakeMoodle) -> None:
    program = await program_with_marks(world)
    cs101 = course(program, "CS101")["id"]
    admin, headers = await signed_in(world, "a-admin")  # QA Director: Administer and Edit

    bad = await admin.put("/v1/integrations/moodle", json={"baseUrl": BASE, "token": "wrong"}, headers=headers)
    assert bad.status_code == 422 and bad.json() == {"error": "moodle_token_invalid"}
    http = await admin.put(
        "/v1/integrations/moodle", json={"baseUrl": "http://moodle.example.ac", "token": TOKEN}, headers=headers
    )
    assert http.json() == {"error": "moodle_url_invalid"}
    saved = await ok(
        await admin.put("/v1/integrations/moodle", json={"baseUrl": BASE + "/", "token": TOKEN}, headers=headers)
    )
    assert saved["connected"] and saved["siteName"] == "Demo LMS" and saved["missingFunctions"] == []
    assert saved["baseUrl"] == BASE and TOKEN not in str(saved)
    stored = await owner_rows("SELECT token_enc FROM moodle_connections")
    assert TOKEN not in stored[0][0]
    # A new host never receives the stored token: it must be typed again.
    moved = await admin.put(
        "/v1/integrations/moodle", json={"baseUrl": "https://elsewhere.example.org"}, headers=headers
    )
    assert moved.status_code == 422 and moved.json() == {"error": "moodle_token_required"}
    assert "elsewhere" not in str(fake.calls)
    # Saving again without a token keeps the stored one (same host).
    await ok(
        await admin.put("/v1/integrations/moodle", json={"baseUrl": BASE, "studentField": "idnumber"}, headers=headers)
    )

    path = f"/v1/courses/{cs101}/moodle"
    # An unknown course (or another university's, hidden by RLS) is a 404, never a silent 204.
    unknown = await admin.delete(f"/v1/courses/{uuid.uuid4()}/moodle", headers=headers)
    assert unknown.status_code == 404 and unknown.json() == {"error": "course_not_found"}
    missing = await admin.put(path, json={"shortName": "NOPE"}, headers=headers)
    assert missing.status_code == 404 and missing.json() == {"error": "moodle_course_not_found"}
    linked = await ok(await admin.put(path, json={"shortName": "CS101-F25"}, headers=headers))
    assert linked["linked"] and linked["moodleCourseId"] == 77

    preview = await ok(await admin.post(f"{path}/preview", headers=headers))
    assert preview["rows"] == 5 and preview["students"] == 3 and preview["withoutNumber"] == 1
    assert {(s["item"], s["reason"]) for s in preview["skipped"]} == {
        ("Attendance bonus", "no_idnumber"),
        ("Essay", "not_convention"),
        ("Lab", "clo_unknown"),
    }
    assert [(a["assessment"], a["clo"], a["students"]) for a in preview["assessments"]] == [
        ("MIDTERM", "CLO2", 3),
        ("QUIZ1", "CLO1", 2),
    ]

    run = await ok(await admin.post(f"{path}/sync", headers=headers))
    assert run["status"] == "ok" and run["rows"] == 5 and run["source"] == "api"
    marks = await owner_rows(
        "SELECT m.assessment, m.mark_percent FROM marks m JOIN mark_imports i ON i.id = m.import_id "
        "WHERE m.course_id = :c AND i.source = 'moodle-api' ORDER BY m.assessment, m.mark_percent",
        c=cs101,
    )
    # The CSV marks imported before the pull stay (QA review): a Moodle pull replaces only Moodle's own marks.
    csv_marks = await owner_rows(
        "SELECT count(*) FROM marks m JOIN mark_imports i ON i.id = m.import_id "
        "WHERE m.course_id = :c AND i.source = 'csv'",
        c=cs101,
    )
    assert csv_marks[0][0] == 14
    assert [(a, float(p)) for a, p in marks] == [
        ("MIDTERM", 40.0),
        ("MIDTERM", 80.0),
        ("MIDTERM", 90.0),
        ("QUIZ1", 40.0),
        ("QUIZ1", 90.0),
    ]
    audit = await owner_rows(
        "SELECT details FROM audit_log WHERE action = 'marksImported' ORDER BY created_at DESC LIMIT 1"
    )
    assert audit[0][0]["source"] == "moodle-api"
    assert len(await owner_rows("SELECT 1 FROM lms_activity WHERE course_id = :c", c=cs101)) == 3

    # Attendance: all or nothing, then replaces the course's figures.
    bad_csv = await admin.post(
        f"/v1/courses/{cs101}/attendance", json={"csv": "student_id,sessions,attended\nS01,10,12\n"}, headers=headers
    )
    assert bad_csv.status_code == 422 and bad_csv.json()["fields"] == ["row:2:count_invalid"]
    attendance = "student_id,sessions,attended\nS01,20,19\nS02,20,10\n"
    assert (
        await ok(await admin.post(f"/v1/courses/{cs101}/attendance", json={"csv": attendance}, headers=headers), 201)
    ) == {"rows": 2}

    warnings = await ok(await admin.get(f"/v1/programs/{program['id']}/early-warnings"))
    s02 = await ok(
        await admin.post(
            f"/v1/programs/{program['id']}/early-warnings/lookup", json={"studentId": "S02"}, headers=headers
        )
    )
    assert "lowAttendance" in s02["flags"] and "inactive" in s02["flags"]
    row = next(c for c in s02["courses"] if c["code"] == "CS101")
    assert row["attendance"] == 50.0 and row["inactive"] and row["lastActive"]
    s03 = await ok(
        await admin.post(
            f"/v1/programs/{program['id']}/early-warnings/lookup", json={"studentId": "S03"}, headers=headers
        )
    )
    assert "inactive" in s03["flags"]  # never opened the course
    s01 = await ok(
        await admin.post(
            f"/v1/programs/{program['id']}/early-warnings/lookup", json={"studentId": "S01"}, headers=headers
        )
    )
    assert "inactive" not in s01["flags"] and "lowAttendance" not in s01["flags"]
    assert "S02" not in str(warnings)

    # Moodle down: a failed run is kept and the marks stay.
    fake.down = True
    down = await admin.post(f"{path}/sync", headers=headers)
    assert down.status_code == 502 and down.json()["error"] == "moodle_unreachable"
    status = await ok(await admin.get(path))
    assert [(r["status"], r["errorCode"]) for r in status["runs"]][:2] == [
        ("failed", "moodle_unreachable"),
        ("ok", None),
    ]
    assert len(await owner_rows("SELECT 1 FROM marks WHERE course_id = :c", c=cs101)) == 5 + 14

    # The nightly run carries on past failures and records them.
    fake.down = False
    result = await moodle.nightly()
    assert result.synced >= 1
    latest = await ok(await admin.get(path))
    assert latest["runs"][0]["source"] == "nightly" and latest["runs"][0]["requestedBy"] == moodle.NIGHTLY_LABEL

    # XML: a DOCTYPE is refused; a percentage export replaces the marks.
    xml_path = f"/v1/courses/{cs101}/marks/moodle-xml"
    refused = await admin.post(xml_path, json={"xml": "<!DOCTYPE x><results/>"}, headers=headers)
    assert refused.status_code == 422 and refused.json()["error"] == "moodle_xml_invalid"
    xml = (
        "<results><result><assignment>FINAL-CLO1</assignment><student>S04</student>"
        "<score>64.00 %</score></result></results>"
    )
    imported = await ok(await admin.post(xml_path, json={"xml": xml}, headers=headers), 201)
    assert imported["source"] == "xml" and imported["rows"] == 1

    actions = {
        a
        for (a,) in await owner_rows(
            "SELECT action FROM audit_log WHERE action LIKE 'moodle%' OR action = 'attendanceImported'"
        )
    }
    assert actions == {"moodleConnected", "moodleCourseLinked", "attendanceImported"}

    # Disconnecting removes the token and links; the faculty member (Edit, course not theirs) is refused.
    faculty, faculty_h = await signed_in(world, "a-faculty")
    assert (await faculty.post(f"{path}/sync", headers=faculty_h)).status_code in (403, 404)
    assert (await admin.delete("/v1/integrations/moodle", headers=headers)).status_code == 204
    assert await owner_rows("SELECT 1 FROM moodle_connections") == []
    assert await owner_rows("SELECT 1 FROM moodle_course_links") == []
    # ... and the last access read from Moodle (QA review): no "inactive" flag outlives the connection.
    assert await owner_rows("SELECT 1 FROM lms_activity WHERE course_id = :c", c=cs101) == []
    for client in (admin, faculty):
        await client.aclose()


# --- QA pass (phase 11): known bugs, each shown by a strict xfail until the product is fixed ---


async def _connected_and_synced(world: World) -> tuple[dict[str, Any], str, httpx.AsyncClient, dict[str, str]]:
    program = await program_with_marks(world)
    cs101 = course(program, "CS101")["id"]
    admin, headers = await signed_in(world, "a-admin")
    await ok(await admin.put("/v1/integrations/moodle", json={"baseUrl": BASE, "token": TOKEN}, headers=headers))
    await ok(await admin.put(f"/v1/courses/{cs101}/moodle", json={"shortName": "CS101-F25"}, headers=headers))
    assert (await ok(await admin.post(f"/v1/courses/{cs101}/moodle/sync", headers=headers)))["status"] == "ok"
    return program, cs101, admin, headers


@needs_database
@pytest.mark.xfail(
    strict=True,
    reason="QA bug: Disconnect removes the course links but keeps lms_activity (services/moodle.py delete_connection), "
    "unlike Unlink; the 'No Moodle activity' flag then stays on students for good and can no longer be cleared",
)
async def test_disconnecting_moodle_clears_its_activity_signals(world: World, fake: FakeMoodle) -> None:
    program, cs101, admin, headers = await _connected_and_synced(world)
    base = f"/v1/programs/{program['id']}/early-warnings/lookup"
    before = await ok(await admin.post(base, json={"studentId": "S02"}, headers=headers))
    assert "inactive" in before["flags"]
    assert (await admin.delete("/v1/integrations/moodle", headers=headers)).status_code == 204
    assert await owner_rows("SELECT 1 FROM lms_activity WHERE course_id = :c", c=cs101) == []
    after = await ok(await admin.post(base, json={"studentId": "S02"}, headers=headers))
    assert "inactive" not in after["flags"]
    await admin.aclose()


@needs_database
@pytest.mark.xfail(
    strict=True,
    reason="QA bug: the nightly Moodle sync ignores the plan (services/moodle.py nightly); a university moved to "
    "Basic, which has no outcomes module, keeps having its marks pulled and replaced every night",
)
async def test_nightly_sync_skips_universities_without_the_outcomes_plan(world: World, fake: FakeMoodle) -> None:
    _, cs101, admin, _ = await _connected_and_synced(world)
    await world.set_plan("a", "basic")
    before = len(await owner_rows("SELECT 1 FROM moodle_sync_runs WHERE course_id = :c", c=cs101))
    fake.calls.clear()
    await moodle.nightly()
    after = len(await owner_rows("SELECT 1 FROM moodle_sync_runs WHERE course_id = :c", c=cs101))
    assert after == before and "gradereport_user_get_grade_items" not in fake.calls
    await admin.aclose()
