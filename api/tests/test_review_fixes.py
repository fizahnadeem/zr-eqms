"""Phase 11 QA review (Emma) and security review (Oscar) fixes, each with the test that failed before it:
deletion of copied names, curriculum locks and separation of duties, Moodle students only, a Moodle pull racing an
approval, CSV marks kept by Moodle, the mapping lock, stale strategy saves, the assistant's payload checks, the
dev sign-in caller check, Moodle link rights and uniqueness, an unreadable Moodle token, and logs without SQL values
or tracebacks. Workflow scope (AUTH-2) is in test_scoping.py."""

import asyncio
import io
import json
import logging
import uuid
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.core import outbound
from app.core.errors import ApiError
from app.core.logging import configure_logging
from app.services import assistant as assistant_service
from tests.test_academics import VERSION, owner_exec, program_with_marks
from tests.test_moodle import BASE, TOKEN, FakeMoodle
from tests.test_outcomes import course, import_program, owner_rows, scope_to, signed_in, teach
from tests.test_quality import ok
from tests.world import World, needs_database, world

__all__ = ["world"]


# --- 7 (low): the assistant's NOTIFY payload ---


def test_assistant_payload_is_utf8_and_refused_above_the_worker_and_notify_limits() -> None:
    arabic = "ما هي خطة الجامعة الاستراتيجية؟"
    payload = assistant_service.request_payload("a" * 32, {"kind": "ask", "text": arabic, "programs": None})
    assert arabic in payload  # not \\uXXXX escapes, which take three times the room
    long_arabic = "ب" * 3999  # under MAX_TEXT characters, but 7998 bytes in UTF-8: over the NOTIFY limit with the rest
    with pytest.raises(ApiError) as too_big:
        assistant_service.request_payload("a" * 32, {"kind": "ask", "text": long_arabic})
    assert (too_big.value.status_code, too_big.value.code) == (422, "request_too_large")
    with pytest.raises(ApiError) as too_long:
        assistant_service.request_payload("a" * 32, {"kind": "digest", "text": "x" * 4001})
    assert (too_long.value.status_code, too_long.value.code) == (422, "request_too_large")


async def test_assistant_database_failure_is_a_502(monkeypatch: pytest.MonkeyPatch) -> None:
    unreachable = SimpleNamespace(database_url="postgresql+psycopg://nobody:nothing@127.0.0.1:1/none")
    monkeypatch.setattr(assistant_service, "get_settings", lambda: unreachable)
    with pytest.raises(ApiError) as failed:
        await assistant_service.ask(uuid.uuid4(), "ask", "en", "Who approved the plan?", programs=None)
    assert (failed.value.status_code, failed.value.code) == (502, "assistant_failed")


# --- Oscar L2: dev sign-in only from this computer ---


def test_dev_sign_in_callers_must_be_local() -> None:
    from app.routers.auth import local_client

    assert local_client("127.0.0.1") and local_client("::1") and local_client("172.18.0.1")
    assert not local_client("203.0.113.9") and not local_client("8.8.8.8") and not local_client("unknown")


@needs_database
async def test_dev_sign_in_refuses_a_public_caller(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "dev_sign_in", True)
    monkeypatch.setattr(settings, "public_url", "https://eqms.localhost:8443")
    async with world.client() as client:
        public = {"x-proxy-client-ip": "203.0.113.9"}
        assert (await client.get("/v1/auth/dev-sign-in", headers=public)).status_code == 404
        refused = await client.post("/v1/auth/dev-sign-in", json={"email": world.email("a-admin")}, headers=public)
        assert refused.status_code == 404
        local = {"x-proxy-client-ip": "127.0.0.1"}
        assert (await client.get("/v1/auth/dev-sign-in", headers=local)).status_code == 200


# --- Oscar M3: no SQL values or tracebacks in logs ---


def test_log_records_never_carry_tracebacks_and_uvicorn_goes_through_our_handler() -> None:
    configure_logging("INFO")
    stream = io.StringIO()
    root = logging.getLogger()
    root.handlers[0].setStream(stream)  # type: ignore[attr-defined]
    try:
        raise ValueError("duplicate key: Key (email)=(secret.person@example.test)")
    except ValueError:
        logging.getLogger("uvicorn.error").exception("Exception in ASGI application")
    out = stream.getvalue()
    assert "secret.person" not in out and "Traceback" not in out
    assert json.loads(out.strip().splitlines()[-1])["error_type"] == "ValueError"
    assert logging.getLogger("uvicorn.error").handlers == [] and logging.getLogger("uvicorn").handlers == []


@needs_database
async def test_a_forced_database_error_carries_no_parameter_values(world: World) -> None:
    from app.db.session import tenant_session

    with pytest.raises(DBAPIError) as failed:
        async with tenant_session(world.universities["a"]) as session:
            await session.execute(text("SELECT CAST(:v AS text), 1 / 0"), {"v": "secret-value-42"})
    # Without hide_parameters SQLAlchemy appends "[parameters: {'v': 'secret-value-42'}]" to the error.
    assert "secret-value-42" not in str(failed.value) and "parameters hidden" in str(failed.value)


# --- 1 (high): Delete my data leaves no names behind ---


@needs_database
async def test_delete_my_data_relabels_the_instructor_and_the_reopener(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h)
    cs101 = course(program, "CS101")["id"]
    # A second QA Director reopens; a faculty member teaches. Both then delete their data.
    await owner_exec(
        "UPDATE users SET role = 'qaDirector', status = 'active' WHERE id = :u", u=world.users["a-suspended"]
    )
    await owner_exec("UPDATE users SET status = 'active' WHERE id = :u", u=world.users["a-faculty"])
    assigned = await admin.put(
        f"/v1/courses/{cs101}/instructor", json={"userId": str(world.users["a-faculty"])}, headers=h
    )
    assert assigned.status_code == 204
    await owner_exec("UPDATE course_files SET report_status = 'approved' WHERE course_id = :c", c=cs101)
    director, dh = await signed_in(world, "a-suspended")
    assert (
        await director.post(f"/v1/course-files/{cs101}/reopen", json={"note": "Fix"}, headers=dh)
    ).status_code == 204
    reopened = await owner_rows("SELECT reopened_by, reopened_by_label FROM course_files WHERE course_id = :c", c=cs101)
    assert reopened == [(world.users["a-suspended"], "a-suspended")]

    faculty, fh = await signed_in(world, "a-faculty")
    assert (await faculty.post("/v1/me/deletion", headers=fh)).status_code == 200
    assert (await director.post("/v1/me/deletion", headers=dh)).status_code == 200
    rows = await owner_rows(
        "SELECT c.instructor, c.instructor_id, f.reopened_by_label, f.reopened_by FROM courses c "
        "JOIN course_files f ON f.course_id = c.id WHERE c.id = :c",
        c=cs101,
    )
    assert rows == [("Deleted user", None, "Deleted user", None)]


# --- 3 and 4 (medium): curriculum locks and separation of duties ---


@needs_database
async def test_curriculum_approval_is_never_by_its_author_and_one_step_per_person(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h)
    base = f"/v1/programs/{program['id']}/curriculum"
    own = await ok(await admin.post(base, json=VERSION, headers=h), 201)
    await ok(await admin.post(f"/v1/curriculum/{own['id']}/submit", headers=h))
    refused = await admin.post(f"/v1/curriculum/{own['id']}/approve-step", headers=h)
    assert refused.status_code == 409 and refused.json() == {"error": "own_curriculum"}


@needs_database
async def test_two_approvals_of_the_last_step_at_once_pass_only_once(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h)
    await scope_to(world, "a-coordinator", program)
    coordinator, ch = await signed_in(world, "a-coordinator")
    single = {**VERSION, "steps": ["Academic council"]}
    version = await ok(await coordinator.post(f"/v1/programs/{program['id']}/curriculum", json=single, headers=ch), 201)
    await ok(await coordinator.post(f"/v1/curriculum/{version['id']}/submit", headers=ch))
    await owner_exec(
        "UPDATE users SET role = 'qaDirector', status = 'active' WHERE id = :u", u=world.users["a-suspended"]
    )
    other, oh = await signed_in(world, "a-suspended")
    url = f"/v1/curriculum/{version['id']}/approve-step"
    results = await asyncio.gather(admin.post(url, headers=h), other.post(url, headers=oh))
    assert sorted(r.status_code for r in results) == [200, 409]
    approvals = await owner_rows(
        "SELECT count(*) FROM audit_log WHERE action = 'curriculumApproved' AND target_id = :v", v=version["id"]
    )
    assert approvals[0][0] == 1


# --- 10 (low): the mapping is locked with the course file ---


@needs_database
async def test_mapping_is_refused_while_the_course_file_is_approved(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h)
    cs101 = course(program, "CS101")
    await owner_exec("UPDATE course_files SET report_status = 'approved' WHERE course_id = :c", c=cs101["id"])
    clo, plo = cs101["clos"][0]["id"], program["plos"][2]["id"]
    refused = await admin.put(f"/v1/clos/{clo}/plos/{plo}", json={"level": 3}, headers=h)
    assert refused.status_code == 409 and refused.json() == {"error": "course_file_locked"}


# --- 12 (low): strategy saves check what was read, and an empty owner clears it ---


@needs_database
async def test_a_stale_goal_save_is_refused_and_an_empty_owner_clears_it(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    body = {"title": "Accredit every programme", "ownerName": "Board"}
    goal = await ok(await admin.post("/v1/governance/strategy", json=body, headers=h), 201)
    url = f"/v1/governance/strategy/{goal['id']}"
    world.clock.advance(minutes=1)
    first = await ok(await admin.put(url, json={**body, "title": "New", "updatedAt": goal["updatedAt"]}, headers=h))
    stale = await admin.put(url, json={**body, "title": "Other", "updatedAt": goal["updatedAt"]}, headers=h)
    assert stale.status_code == 409 and stale.json() == {"error": "goal_changed"}
    cleared = await ok(
        await admin.put(url, json={"title": "New", "ownerName": "", "updatedAt": first["updatedAt"]}, headers=h)
    )
    assert (cleared["ownerName"], cleared["ownerId"]) == ("", None)


# --- Moodle: 2, 6, 9, 11 (Emma) and L3, I3 (Oscar) ---


class RacingMoodle(FakeMoodle):
    """A fake Moodle that runs a hook while it answers the grade report, as if someone acted during the fetch."""

    def __init__(self) -> None:
        super().__init__()
        self.during_grades: Any = None

    async def handle_async(self, request: httpx.Request) -> httpx.Response:
        if self.during_grades and b"gradereport_user_get_grade_items" in request.content:
            await self.during_grades()
        return self.handle(request)


@pytest.fixture
def racing() -> Any:
    site = RacingMoodle()
    outbound.set_transport_for_tests(httpx.MockTransport(site.handle_async))
    yield site
    outbound.set_transport_for_tests(None)


async def _linked(world: World) -> tuple[dict[str, Any], str, httpx.AsyncClient, dict[str, str]]:
    program = await program_with_marks(world)
    cs101 = course(program, "CS101")["id"]
    admin, h = await signed_in(world, "a-admin")
    await ok(await admin.put("/v1/integrations/moodle", json={"baseUrl": BASE, "token": TOKEN}, headers=h))
    await ok(await admin.put(f"/v1/courses/{cs101}/moodle", json={"shortName": "CS101-F25"}, headers=h))
    return program, cs101, admin, h


@needs_database
async def test_teachers_are_not_students(world: World, racing: RacingMoodle) -> None:
    _, cs101, admin, h = await _linked(world)
    preview = await ok(await admin.post(f"/v1/courses/{cs101}/moodle/preview", headers=h))
    assert preview["students"] == 3 and preview["rows"] == 5  # the teacher T01's attempt is not a mark
    await ok(await admin.post(f"/v1/courses/{cs101}/moodle/sync", headers=h))
    assert len(await owner_rows("SELECT 1 FROM lms_activity WHERE course_id = :c", c=cs101)) == 3


@needs_database
async def test_a_pull_that_meets_an_approval_leaves_the_marks_and_refreshes_activity(
    world: World, racing: RacingMoodle
) -> None:
    _, cs101, admin, h = await _linked(world)
    before = await owner_rows("SELECT id FROM marks WHERE course_id = :c ORDER BY id", c=cs101)

    async def approve() -> None:
        await owner_exec("UPDATE course_files SET report_status = 'approved' WHERE course_id = :c", c=cs101)

    racing.during_grades = approve
    run = await ok(await admin.post(f"/v1/courses/{cs101}/moodle/sync", headers=h))
    assert (run["status"], run["errorCode"]) == ("failed", "course_file_locked")
    assert await owner_rows("SELECT id FROM marks WHERE course_id = :c ORDER BY id", c=cs101) == before
    activity = await owner_rows("SELECT read_on FROM lms_activity WHERE course_id = :c", c=cs101)
    assert len(activity) == 3 and all(read_on == datetime.now(UTC).date() for (read_on,) in activity)


@needs_database
async def test_two_pulls_at_once_never_fail(world: World, racing: RacingMoodle) -> None:
    _, cs101, admin, h = await _linked(world)
    other, oh = await signed_in(world, "a-admin")
    url = f"/v1/courses/{cs101}/moodle/sync"
    results = await asyncio.gather(*(client.post(url, headers=hh) for client, hh in ((admin, h), (other, oh)) * 2))
    assert [r.status_code for r in results] == [200] * 4
    moodle = await owner_rows(
        "SELECT count(*) FROM marks m JOIN mark_imports i ON i.id = m.import_id "
        "WHERE m.course_id = :c AND i.source = 'moodle-api'",
        c=cs101,
    )
    assert moodle[0][0] == 5


@needs_database
async def test_moodle_never_removes_csv_marks_and_a_csv_mark_wins(world: World, racing: RacingMoodle) -> None:
    _, cs101, admin, h = await _linked(world)
    # A CSV that has S01's QUIZ1 for CLO1, which Moodle also sends: the person's file wins.
    csv = "student_id,course_code,assessment,clo_code,mark_percent\nS01,CS101,QUIZ1,CLO1,12\n"
    await ok(await admin.post(f"/v1/courses/{cs101}/marks", json={"csv": csv}, headers=h), 201)
    await ok(await admin.post(f"/v1/courses/{cs101}/moodle/sync", headers=h))
    from app.services import moodle

    await moodle.nightly()
    rows = await owner_rows(
        "SELECT i.source, m.assessment, m.mark_percent FROM marks m JOIN mark_imports i ON i.id = m.import_id "
        "WHERE m.course_id = :c ORDER BY i.source, m.assessment, m.mark_percent",
        c=cs101,
    )
    assert [(s, a, float(p)) for s, a, p in rows if s == "csv"] == [("csv", "QUIZ1", 12.0)]
    assert len([r for r in rows if r[0].startswith("moodle-")]) == 4  # S01's QUIZ1 left out


@needs_database
async def test_linking_needs_review_and_one_course_per_moodle_course(world: World, racing: RacingMoodle) -> None:
    program, cs101, admin, h = await _linked(world)
    cs201 = course(program, "CS201")["id"]
    await owner_exec("UPDATE users SET status = 'active' WHERE id = :u", u=world.users["a-faculty"])
    await teach(world, "a-faculty", cs201)
    faculty, fh = await signed_in(world, "a-faculty")
    refused = await faculty.put(f"/v1/courses/{cs201}/moodle", json={"shortName": "CS101-F25"}, headers=fh)
    assert refused.status_code == 403
    twice = await admin.put(f"/v1/courses/{cs201}/moodle", json={"shortName": "CS101-F25"}, headers=h)
    assert twice.status_code == 409 and twice.json() == {"error": "moodle_course_already_linked"}
    assert cs101 != cs201


@needs_database
async def test_an_unreadable_moodle_token_is_a_clean_409(world: World, racing: RacingMoodle) -> None:
    _, cs101, admin, h = await _linked(world)
    await owner_exec(
        "UPDATE moodle_connections SET token_enc = 'v1:x:y:z' WHERE university_id = :u", u=world.universities["a"]
    )
    response = await admin.post(f"/v1/courses/{cs101}/moodle/preview", headers=h)
    assert response.status_code == 409 and response.json() == {"error": "moodle_token_unreadable"}


# --- Mia: 429 answers say when to try again ---


@needs_database
async def test_rate_limited_answers_carry_retry_after_in_seconds(world: World) -> None:
    from app.core.config import get_settings
    from app.routers.public_transparency import READS_PER_IP

    window = str(get_settings().rate_limit_window_seconds)
    async with world.client() as client:
        headers = {"x-proxy-client-ip": "198.51.100.7"}
        for _ in range(READS_PER_IP):
            await client.get("/v1/public/transparency/no-such-university", headers=headers)
        limited = await client.get("/v1/public/transparency/no-such-university", headers=headers)
        assert limited.status_code == 429 and limited.headers["retry-after"] == window
        for _ in range(6):
            link = await client.post("/v1/auth/link", json={"email": world.email("b-faculty")})
        assert link.status_code == 429 and link.headers["retry-after"] == window
        ordinary = await client.get("/v1/auth/me")
        assert "retry-after" not in ordinary.headers
