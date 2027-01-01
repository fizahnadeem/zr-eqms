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
from tests.test_outcomes import PROGRAM, course, import_program, owner_rows, scope_to, signed_in, teach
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

    # Loopback, and the Docker bridge gateway a published 127.0.0.1 port delivers from (172.27.0.1 measured on
    # Docker Desktop for Windows; Docker's default pools are in 172.16/12).
    assert local_client("127.0.0.1") and local_client("::1") and local_client("172.18.0.1")
    assert local_client("172.27.0.1")
    assert not local_client("203.0.113.9") and not local_client("8.8.8.8") and not local_client("unknown")
    # Oscar L2: home and office LANs are not this computer.
    assert not local_client("10.0.0.5") and not local_client("192.168.0.107") and not local_client("fd00::5")


def test_dev_sign_in_needs_a_loopback_bind_and_the_api_refuses_to_start_without_one() -> None:
    """Oscar L2 (re-review): the bind is the real protection, so DEV_SIGN_IN works only when Caddy is bound to
    the loopback address, and the API refuses to start with DEV_SIGN_IN=true on any other bind."""
    from app.core.config import get_settings
    from app.main import create_app

    local = get_settings().model_copy(
        update={"dev_sign_in": True, "public_url": "https://eqms.localhost:8443", "notifier": "outbox"}
    )
    assert local.caddy_bind_address == "127.0.0.1" and local.dev_sign_in_enabled
    create_app(local)
    every = "0.0.0.0"  # noqa: S104 (a CADDY_BIND_ADDRESS value under test; nothing listens)
    for bind in (every, "192.168.0.107", "", "eqms.localhost"):
        open_bind = local.model_copy(update={"caddy_bind_address": bind})
        assert not open_bind.dev_sign_in_enabled
        with pytest.raises(RuntimeError, match="CADDY_BIND_ADDRESS"):
            create_app(open_bind)
    assert local.model_copy(update={"caddy_bind_address": "::1"}).dev_sign_in_enabled
    # Without DEV_SIGN_IN any bind starts (the VM binds 0.0.0.0).
    create_app(local.model_copy(update={"dev_sign_in": False, "caddy_bind_address": every}))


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


async def test_the_api_lifespan_installs_the_quiet_asyncio_handler() -> None:
    """Oscar M3 (re-review): asyncio's default handler logs "Task exception was never retrieved" with the
    exception's repr, which can quote SQL values. The API installs the same type-name-only handler as the worker."""
    from app.core.logging import loop_exception_handler
    from app.main import create_app

    loop = asyncio.get_running_loop()
    before = loop.get_exception_handler()
    app = create_app()
    async with app.router.lifespan_context(app):
        assert loop.get_exception_handler() is loop_exception_handler
        stream = io.StringIO()
        root = logging.getLogger()
        root.handlers[0].setStream(stream)  # type: ignore[attr-defined]
        loop.call_exception_handler(
            {"message": "Task exception was never retrieved", "exception": ValueError("secret.person@example.test")}
        )
        out = stream.getvalue()
        assert "secret.person" not in out and json.loads(out.strip().splitlines()[-1])["error_type"] == "ValueError"
    assert loop.get_exception_handler() is before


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
    # Emma (re-review): a time without a zone cannot be compared with the stored one: 422, not a 500 or a pass.
    naive = cleared["updatedAt"].replace("Z", "").split("+")[0]
    refused = await admin.put(url, json={**body, "title": "New", "updatedAt": naive}, headers=h)
    assert refused.status_code == 422, refused.json()
    assert refused.json()["fields"] == ["updatedAt"], refused.json()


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


# --- Emma (re-review): migration 0023's one-off data steps ---


def _migration_0023() -> Any:
    import importlib.util
    from pathlib import Path

    path = Path(__file__).resolve().parents[1] / "migrations" / "versions" / "0023_qa_fixes.py"
    spec = importlib.util.spec_from_file_location("migration_0023", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@needs_database
async def test_migration_0023_keeps_the_latest_moodle_link_and_labels_imports_without_a_window(world: World) -> None:
    """Two links to one Moodle course keep the latest (the current term) and each removed one is a NOTICE; the
    latest import of a course takes the source of the newest successful run after it, however long the pull took.
    Run in a transaction that is rolled back (the unique constraint is dropped for the duplicates)."""
    from sqlalchemy.ext.asyncio import create_async_engine

    from tests.world import OWNER_URL

    migration = _migration_0023()
    admin, h = await signed_in(world, "a-admin")
    program = await import_program(admin, h)
    other = await import_program(admin, h, {**PROGRAM, "code": "OTHER"})
    one, two, three = program["courses"][0]["id"], program["courses"][1]["id"], other["courses"][0]["id"]
    uni = world.universities["a"]
    engine = create_async_engine(OWNER_URL)
    notices: list[str] = []
    try:
        async with engine.connect() as conn:
            raw = await conn.get_raw_connection()
            raw.driver_connection.add_notice_handler(lambda d: notices.append(d.message_primary or ""))  # type: ignore[union-attr]
            transaction = await conn.begin()
            await conn.execute(
                text("ALTER TABLE moodle_course_links DROP CONSTRAINT uq_moodle_course_links_moodle_course")
            )
            link = (
                "INSERT INTO moodle_course_links (university_id, course_id, moodle_course_id, moodle_short_name, "
                "linked_by_label, linked_at) VALUES (:u, :c, :m, 'X', 'QA', :at)"
            )
            for course_id, moodle_id, at in (
                (one, 77, "2026-01-10"),
                (two, 77, "2026-09-01"),
                (three, 78, "2026-01-10"),
            ):
                await conn.execute(text(link), {"u": uni, "c": course_id, "m": moodle_id, "at": at})
            # What the migration prints before deleting (alembic hides NOTICEs; Emma, round 4).
            listed = (await conn.execute(text(migration.LINKS_TO_REMOVE))).all()
            assert [(str(u), str(c), m) for u, c, m in listed] == [(str(uni), one, 77)]
            await conn.execute(text(migration.LINKS_KEEP_LATEST))
            kept = (
                await conn.execute(text("SELECT course_id::text FROM moodle_course_links WHERE moodle_course_id = 77"))
            ).all()
            assert kept == [(two,)]
            assert len(notices) == 1 and one in notices[0] and "77" in notices[0]

            imp = (
                "INSERT INTO mark_imports (id, university_id, course_id, row_count, student_count, imported_by_label, "
                "source, created_at) VALUES (gen_random_uuid(), :u, :c, 1, 1, 'QA', 'csv', :at) RETURNING id::text"
            )
            run = (
                "INSERT INTO moodle_sync_runs (id, university_id, course_id, source, status, rows, students, "
                "without_number, skipped, requested_by_label, started_at) "
                "VALUES (gen_random_uuid(), :u, :c, :s, :st, 1, 1, 0, '[]', 'QA', :at)"
            )

            async def add_import(course_id: str, at: str) -> str:
                return str((await conn.execute(text(imp), {"u": uni, "c": course_id, "at": at})).scalar_one())

            async def add_run(course_id: str, source: str, status: str, at: str) -> None:
                await conn.execute(text(run), {"u": uni, "c": course_id, "s": source, "st": status, "at": at})

            # Course one: a nightly pull whose Moodle calls took 90 s (outside the old 1-minute window).
            nightly = await add_import(one, "2026-10-01T10:00:00Z")
            await add_run(one, "api", "ok", "2026-09-30T09:00:00Z")  # before the import: not its run
            await add_run(one, "nightly", "ok", "2026-10-01T10:01:30Z")
            # Course two: a Moodle import, then a CSV import with no run after it (only a failed one).
            older = await add_import(two, "2026-10-01T10:00:00Z")
            await add_run(two, "api", "ok", "2026-10-01T10:00:20Z")
            csv = await add_import(two, "2026-10-02T10:00:00Z")
            await add_run(two, "api", "failed", "2026-10-02T11:00:00Z")
            # Course three: an XML import.
            xml = await add_import(three, "2026-10-01T10:00:00Z")
            await add_run(three, "xml", "ok", "2026-10-01T10:00:01Z")
            await conn.execute(text(migration.MARK_SOURCE_BACKFILL))
            sources: dict[str, str] = dict(
                (
                    await conn.execute(
                        text("SELECT id::text, source FROM mark_imports WHERE university_id = :u"), {"u": uni}
                    )
                ).all()
            )
            assert sources[nightly] == "moodle-nightly" and sources[xml] == "moodle-xml"
            assert sources[csv] == "csv" and sources[older] == "csv"  # older: its marks were replaced already
            await transaction.rollback()
    finally:
        await engine.dispose()


# --- Emma (re-review): Moodle counts, approval before the fetch, and the course lock everywhere ---

ALL_MOODLE_CSV = "student_id,course_code,assessment,clo_code,mark_percent\n" + "".join(
    f"{s},CS101,{a},{c},50\n" for s in ("S01", "S02", "S03") for a, c in (("QUIZ1", "CLO1"), ("MIDTERM", "CLO2"))
)


@needs_database
async def test_a_sync_run_counts_what_was_stored_and_writes_no_empty_import(world: World, racing: RacingMoodle) -> None:
    _, cs101, admin, h = await _linked(world)
    csv = "student_id,course_code,assessment,clo_code,mark_percent\nS01,CS101,QUIZ1,CLO1,12\n"
    await ok(await admin.post(f"/v1/courses/{cs101}/marks", json={"csv": csv}, headers=h), 201)
    run = await ok(await admin.post(f"/v1/courses/{cs101}/moodle/sync", headers=h))
    stored = await owner_rows(
        "SELECT count(*), count(DISTINCT m.student_ref) FROM marks m JOIN mark_imports i ON i.id = m.import_id "
        "WHERE m.course_id = :c AND i.source = 'moodle-api'",
        c=cs101,
    )
    assert (run["rows"], run["students"]) == tuple(stored[0]) == (4, 3)
    # A CSV that covers every Moodle mark: the pull stores nothing, and records no empty import.
    await ok(await admin.post(f"/v1/courses/{cs101}/marks", json={"csv": ALL_MOODLE_CSV}, headers=h), 201)
    run = await ok(await admin.post(f"/v1/courses/{cs101}/moodle/sync", headers=h))
    assert (run["status"], run["rows"], run["students"]) == ("ok", 0, 0)
    empty = await owner_rows("SELECT count(*) FROM mark_imports WHERE course_id = :c AND row_count = 0", c=cs101)
    assert empty[0][0] == 0
    # Nor a 0-row marksImported audit (Emma, round 4): only the first pull, which stored marks, is audited.
    audited = await owner_rows(
        "SELECT details->>'rows' FROM audit_log WHERE university_id = :u AND action = 'marksImported' "
        "AND details->>'source' = 'moodle-api'",
        u=world.universities["a"],
    )
    assert audited == [("4",)]


@needs_database
async def test_an_approved_course_is_not_fetched_and_nightly_counts_it_as_locked(
    world: World, racing: RacingMoodle
) -> None:
    _, cs101, admin, h = await _linked(world)
    await owner_exec("UPDATE course_files SET report_status = 'approved' WHERE course_id = :c", c=cs101)
    racing.calls.clear()
    run = await ok(await admin.post(f"/v1/courses/{cs101}/moodle/sync", headers=h))
    assert (run["status"], run["errorCode"]) == ("failed", "course_file_locked")
    assert "gradereport_user_get_grade_items" not in racing.calls  # checked before the fetch
    assert "core_enrol_get_enrolled_users" in racing.calls  # last access is still read
    assert len(await owner_rows("SELECT 1 FROM lms_activity WHERE course_id = :c", c=cs101)) == 3
    from app.services import moodle

    nightly = await moodle.nightly()
    assert (nightly.locked, nightly.synced, nightly.failed) == (1, 0, 0)


class HeldCourse:
    """Holds a course's marks lock (marks.lock_course) in a separate owner connection, as a pull would."""

    def __init__(self, course_id: str) -> None:
        from sqlalchemy.ext.asyncio import create_async_engine

        from tests.world import OWNER_URL

        self.course_id = course_id
        self.engine = create_async_engine(OWNER_URL)

    async def __aenter__(self) -> Any:
        self.conn = await self.engine.connect()
        self.transaction = await self.conn.begin()
        await self.conn.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended('eqms-course-marks:' || :c, 0))"), {"c": self.course_id}
        )
        return self.conn

    async def __aexit__(self, *_: object) -> None:
        if self.transaction.is_active:
            await self.transaction.commit()
        await self.conn.close()
        await self.engine.dispose()


async def _waits(request: Any) -> asyncio.Task[httpx.Response]:
    task: asyncio.Task[httpx.Response] = asyncio.ensure_future(request)
    await asyncio.sleep(0.6)
    assert not task.done(), "the request did not wait for the course lock"
    return task


@needs_database
async def test_approving_a_course_file_waits_for_the_course_lock(world: World) -> None:
    program = await program_with_marks(world)
    cs101 = course(program, "CS101")["id"]
    await owner_exec(
        "UPDATE course_files SET report_status = 'drafted', narrative = 'Done.' WHERE course_id = :c", c=cs101
    )
    await owner_exec(
        "UPDATE course_file_items SET done = true "
        "WHERE course_file_id = (SELECT id FROM course_files WHERE course_id = :c)",
        c=cs101,
    )
    admin, h = await signed_in(world, "a-admin")
    async with HeldCourse(cs101):
        approving = await _waits(admin.post(f"/v1/course-files/{cs101}/report/approve", headers=h))
    assert (await approving).status_code == 204


@needs_database
async def test_mapping_and_clo_edits_check_approval_under_the_course_lock(world: World) -> None:
    program = await program_with_marks(world)
    cs101 = course(program, "CS101")
    clo, plo = cs101["clos"][0]["id"], program["plos"][1]["id"]
    admin, h = await signed_in(world, "a-admin")
    async with HeldCourse(cs101["id"]) as held:
        mapping = await _waits(admin.put(f"/v1/clos/{clo}/plos/{plo}", json={"level": 2}, headers=h))
        editing = await _waits(admin.patch(f"/v1/clos/{clo}", json={"statement": "Changed."}, headers=h))
        # Approved while they waited (as an approval holding the lock would): both must see it.
        await held.execute(
            text("UPDATE course_files SET report_status = 'approved' WHERE course_id = :c"), {"c": cs101["id"]}
        )
    for task in (mapping, editing):
        response = await task
        assert (response.status_code, response.json()) == (409, {"error": "course_file_locked"})


@needs_database
async def test_disconnecting_moodle_waits_for_the_course_locks(world: World, racing: RacingMoodle) -> None:
    _, cs101, admin, h = await _linked(world)
    async with HeldCourse(cs101):
        disconnecting = await _waits(admin.delete("/v1/integrations/moodle", headers=h))
    assert (await disconnecting).status_code == 204


def test_only_the_unique_link_violation_is_already_linked() -> None:
    from sqlalchemy.exc import IntegrityError

    from app.services.moodle import already_linked

    def violation(constraint: str) -> IntegrityError:
        orig = SimpleNamespace(diag=SimpleNamespace(constraint_name=constraint))
        return IntegrityError("INSERT", {}, orig)  # type: ignore[arg-type]

    assert already_linked(violation("uq_moodle_course_links_moodle_course"))
    assert not already_linked(violation("fk_moodle_course_links_course"))
    assert not already_linked(IntegrityError("INSERT", {}, Exception("no diag")))


async def test_assistant_database_failure_logs_its_type(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    unreachable = SimpleNamespace(database_url="postgresql+psycopg://nobody:nothing@127.0.0.1:1/none")
    monkeypatch.setattr(assistant_service, "get_settings", lambda: unreachable)
    with caplog.at_level(logging.WARNING), pytest.raises(ApiError):
        await assistant_service.ask(uuid.uuid4(), "ask", "en", "Who approved the plan?", programs=None)
    logged = [r for r in caplog.records if r.getMessage() == "assistant_database_error"]
    assert logged and logged[0].error_type == "OperationalError"  # type: ignore[attr-defined]


# --- QA pass, bug #12: blank names are refused everywhere the bug report names, not only risk titles ---


@needs_database
async def test_blank_workflow_names_titles_and_risk_edits_are_refused(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    base = "/v1/governance/workflows"
    step = {"name": "QA", "role": "qaDirector"}
    for template in (
        {"name": "  ", "targetType": "other", "steps": [step]},
        {"name": "Sign-off", "targetType": "other", "steps": [{**step, "name": "\t "}]},
    ):
        assert (await admin.post(f"{base}/templates", json=template, headers=h)).status_code == 422
    created = await ok(
        await admin.post(
            f"{base}/templates", json={"name": "  Sign-off ", "targetType": "other", "steps": [step]}, headers=h
        ),
        201,
    )
    assert created[0]["name"] == "Sign-off"  # stripped, as before
    run = await admin.post(f"{base}/runs", json={"templateId": created[0]["id"], "title": "   "}, headers=h)
    assert run.status_code == 422
    body = {"title": "Late returns", "category": "compliance", "likelihood": 2, "impact": 2, "ownerName": "QA Office"}
    risk = await ok(await admin.post("/v1/risks", json=body, headers=h), 201)
    risk_id = risk["id"] if isinstance(risk, dict) else risk[0]["id"]
    assert (await admin.patch(f"/v1/risks/{risk_id}", json={"title": "  "}, headers=h)).status_code == 422
    await admin.aclose()


# --- Round 4: Oscar M-1 and I-4 ---


@needs_database
async def test_a_pull_that_meets_a_disconnect_writes_nothing(world: World, racing: RacingMoodle) -> None:
    """M-1: the disconnect commits between the fetch and the pull's course lock; the pull then finds no link and
    no connection, records moodle_course_not_linked and writes no last access and no marks."""
    _, cs101, admin, h = await _linked(world)
    other, oh = await signed_in(world, "a-admin")
    before = await owner_rows("SELECT id FROM marks WHERE course_id = :c ORDER BY id", c=cs101)

    async def disconnect() -> None:
        assert (await other.delete("/v1/integrations/moodle", headers=oh)).status_code == 204

    racing.during_grades = disconnect
    run = await ok(await admin.post(f"/v1/courses/{cs101}/moodle/sync", headers=h))
    assert (run["status"], run["errorCode"], run["rows"]) == ("failed", "moodle_course_not_linked", 0)
    assert await owner_rows("SELECT id FROM marks WHERE course_id = :c ORDER BY id", c=cs101) == before
    assert await owner_rows("SELECT 1 FROM lms_activity WHERE course_id = :c", c=cs101) == []
    assert await owner_rows("SELECT 1 FROM mark_imports WHERE course_id = :c AND source LIKE 'moodle-%'", c=cs101) == []
    for client in (admin, other):
        await client.aclose()


@needs_database
async def test_nightly_skips_suspended_and_expired_universities(world: World, racing: RacingMoodle) -> None:
    """I-4: a suspended university, or one whose access has ended, is not pulled; an active one is."""
    from app.services import moodle

    _, cs101, admin, _ = await _linked(world)
    university = world.universities["a"]
    runs = "SELECT 1 FROM moodle_sync_runs WHERE course_id = :c"
    for change in (
        "UPDATE universities SET status = 'suspended' WHERE id = :u",
        "UPDATE universities SET status = 'active', access_expires_at = now() - interval '1 day' WHERE id = :u",
    ):
        await owner_exec(change, u=university)
        await moodle.nightly()
        assert await owner_rows(runs, c=cs101) == []
    await owner_exec(
        "UPDATE universities SET access_expires_at = now() + interval '30 days' WHERE id = :u", u=university
    )
    await moodle.nightly()
    assert len(await owner_rows(runs, c=cs101)) == 1
    await admin.aclose()


@needs_database
async def test_a_pull_that_meets_an_unlink_writes_nothing(world: World, racing: RacingMoodle) -> None:
    """M-1, the same for unlinking one course during the fetch (unlinking takes the course's lock too)."""
    _, cs101, admin, h = await _linked(world)
    other, oh = await signed_in(world, "a-admin")

    async def unlink() -> None:
        assert (await other.delete(f"/v1/courses/{cs101}/moodle", headers=oh)).status_code == 204

    racing.during_grades = unlink
    run = await ok(await admin.post(f"/v1/courses/{cs101}/moodle/sync", headers=h))
    assert (run["status"], run["errorCode"]) == ("failed", "moodle_course_not_linked")
    assert await owner_rows("SELECT 1 FROM lms_activity WHERE course_id = :c", c=cs101) == []
    assert await owner_rows("SELECT 1 FROM mark_imports WHERE course_id = :c AND source LIKE 'moodle-%'", c=cs101) == []
    for client in (admin, other):
        await client.aclose()
