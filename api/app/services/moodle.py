"""Moodle connector (phase 11, slice 10; owner decision: the EQMS pulls from Moodle's web service API, with Moodle's
XML grade export as the way in before a token exists). docs/features/moodle-integration.md.

The CLO problem is solved by a naming convention on Moodle's grade items: each assessed part has the ID number
``<ASSESSMENT>-<CLO>`` (for example ``MIDTERM-CLO2``), split at the last hyphen. Items without an ID number, not in
the convention, naming a CLO the course does not have, or without a grade range are skipped and listed by name and
reason, never guessed. Course totals and category totals are ignored.

Students are matched on Moodle's ID number field (or username, per the connection) and turned into the same keyed
reference as a marks CSV (services/marks.py); student numbers, names and marks never reach the logs or the sync
records. A sync replaces the course's marks only when it found some, so an empty grade book cannot wipe them.
"""

import csv
import io
import re
import uuid
import xml.etree.ElementTree as ET
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import delete, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import encryption
from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.core.outbound import MOODLE_MAX_BYTES, OutboundRefused, fetch_any_json
from app.core.plans import Feature, has_feature
from app.core.principal import Principal
from app.db.session import system_session, tenant_session
from app.models import AttendanceRecord, Clo, Course, LmsActivity, MoodleConnection, MoodleCourseLink, MoodleSyncRun
from app.schemas.moodle import (
    MoodleConnectionIn,
    MoodleConnectionOut,
    MoodleCourseOut,
    PreviewAssessment,
    PreviewOut,
    SkippedItem,
    SyncRunOut,
)
from app.services import audit
from app.services.marks import (
    ParsedMark,
    course_file_approved,
    editable_course,
    lock_course,
    replace_marks,
    student_ref,
)

ENDPOINT = "/webservice/rest/server.php"
REQUIRED_FUNCTIONS = (
    "core_webservice_get_site_info",
    "core_course_get_courses_by_field",
    "core_enrol_get_enrolled_users",
    "gradereport_user_get_grade_items",
)
TIME_LIMIT = 30.0
NIGHTLY_LABEL = "Nightly Moodle sync"
RUNS_SHOWN = 10
MAX_SKIPPED = 50
MAX_ERRORS = 50
# Moodle errorcodes a University Admin can act on; anything else is "moodle_error" with the errorcode as a field.
ERRORS = {
    "invalidtoken": "moodle_token_invalid",
    "accessexception": "moodle_access_denied",
    "webservicesnotenabled": "moodle_access_denied",
    "servicerequireslogin": "moodle_access_denied",
}
PERCENT = re.compile(r"^\s*(\d{1,3}(?:[.,]\d{1,5})?)\s*%\s*$")


# --- Talking to Moodle ---


def clean_base_url(raw: str) -> tuple[str, str]:
    """(base URL without a trailing slash, host). https only, no query, user info or fragment."""
    value = raw.strip().rstrip("/")
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        raise ApiError(422, "moodle_url_invalid") from None
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or not host or parts.username or parts.password or parts.query or parts.fragment:
        raise ApiError(422, "moodle_url_invalid")
    if port not in (None, 443):
        raise ApiError(422, "moodle_url_invalid")
    return value, host


ADDRESS_REFUSALS = frozenset(
    {"url_invalid", "url_not_https", "host_not_allowed", "port_not_allowed", "address_not_allowed"}
)


async def call(base_url: str, token: str, function: str, params: dict[str, str], settings: Settings) -> Any:
    """One web service call: POST with the token in the form body (never the URL), JSON answer."""
    url, host = clean_base_url(base_url)
    form = {"wstoken": token, "wsfunction": function, "moodlewsrestformat": "json", **params}
    try:
        status, body = await fetch_any_json(
            "POST",
            url + ENDPOINT,
            frozenset({host}),
            settings,
            form=form,
            time_limit=TIME_LIMIT,
            max_bytes=MOODLE_MAX_BYTES,
        )
    except OutboundRefused as refused:
        # An address that is not allowed (inside the network, not https, another port) is the caller's input: 422.
        status_code = 422 if refused.code in ADDRESS_REFUSALS else 502
        raise ApiError(status_code, "moodle_unreachable", [refused.code]) from None
    if status != 200:
        raise ApiError(502, "moodle_unreachable", [f"http_{status}"])
    if isinstance(body, dict) and "exception" in body:
        errorcode = str(body.get("errorcode", ""))[:60]
        code = ERRORS.get(errorcode)
        if code:
            raise ApiError(422, code)
        raise ApiError(502, "moodle_error", [errorcode or "unknown"])
    return body


@dataclass
class Connection:
    base_url: str
    token: str
    student_field: str


async def _connection_row(session: AsyncSession, university_id: uuid.UUID) -> MoodleConnection | None:
    return await session.get(MoodleConnection, university_id)


def _token(row: MoodleConnection, settings: Settings) -> str:
    try:
        return encryption.keyring(settings).decrypt(row.token_enc, "moodle", str(row.university_id))
    except encryption.EncryptionKeyMissing:
        raise ApiError(503, "encryption_key_missing") from None
    except encryption.SecretUnreadable:
        # Encrypted with a key that is no longer configured (or damaged): the admin saves the token again.
        raise ApiError(409, "moodle_token_unreadable") from None


async def connection(session: AsyncSession, university_id: uuid.UUID) -> Connection:
    row = await _connection_row(session, university_id)
    if row is None:
        raise ApiError(409, "moodle_not_connected")
    return Connection(row.base_url, _token(row, get_settings()), row.student_field)


def connection_out(row: MoodleConnection | None) -> MoodleConnectionOut:
    if row is None:
        return MoodleConnectionOut(connected=False)
    return MoodleConnectionOut(
        connected=True,
        base_url=row.base_url,
        student_field=row.student_field,
        site_name=row.site_name,
        release=row.release,
        missing_functions=list(row.missing_functions),
        checked_at=row.checked_at.isoformat() if row.checked_at else None,
        updated_by=row.updated_by_label,
    )


async def _site_info(base_url: str, token: str) -> tuple[str, str, list[str]]:
    info = await call(base_url, token, "core_webservice_get_site_info", {}, get_settings())
    if not isinstance(info, dict):
        raise ApiError(502, "moodle_error", ["site_info"])
    allowed = {str(f.get("name")) for f in info.get("functions") or [] if isinstance(f, dict)}
    missing = [name for name in REQUIRED_FUNCTIONS if name not in allowed]
    return str(info.get("sitename", ""))[:200], str(info.get("release", ""))[:60], missing


async def get_connection(session: AsyncSession, university_id: uuid.UUID) -> MoodleConnectionOut:
    return connection_out(await _connection_row(session, university_id))


async def save_connection(session: AsyncSession, admin: Principal, body: MoodleConnectionIn) -> MoodleConnectionOut:
    """Checks the site and token before saving: a connection that cannot answer is never stored."""
    base_url, _ = clean_base_url(body.base_url)
    row = await _connection_row(session, admin.university_id)
    token = body.token.get_secret_value().strip() if body.token else ""
    if not token:
        # The stored token is only ever sent to the host it was entered for: a new host needs it typed again.
        if row is None or urlsplit(row.base_url).hostname != urlsplit(base_url).hostname:
            raise ApiError(422, "moodle_token_required")
        token = _token(row, get_settings())
    site_name, release, missing = await _site_info(base_url, token)
    try:
        sealed = encryption.keyring(get_settings()).encrypt(token, "moodle", str(admin.university_id))
    except encryption.EncryptionKeyMissing:
        raise ApiError(503, "encryption_key_missing") from None
    now = datetime.now(UTC)
    if row is None:
        row = MoodleConnection(university_id=admin.university_id)
        session.add(row)
    row.base_url = base_url
    row.token_enc = sealed
    row.student_field = body.student_field
    row.site_name = site_name
    row.release = release
    row.missing_functions = missing
    row.checked_at = now
    row.updated_by = admin.user_id
    row.updated_by_label = admin.name
    row.updated_at = now
    await session.flush()
    await audit.record(
        session,
        "moodleConnected",
        university_id=admin.university_id,
        actor_id=admin.user_id,
        actor_label=admin.name,
        target_type="moodle",
        target_id=urlsplit(base_url).hostname or "",
        details={"missingFunctions": len(missing)},
    )
    return connection_out(row)


async def test_connection(session: AsyncSession, university_id: uuid.UUID) -> MoodleConnectionOut:
    row = await _connection_row(session, university_id)
    if row is None:
        raise ApiError(409, "moodle_not_connected")
    row.site_name, row.release, row.missing_functions = await _site_info(row.base_url, _token(row, get_settings()))
    row.checked_at = datetime.now(UTC)
    await session.flush()
    return connection_out(row)


async def delete_connection(session: AsyncSession, admin: Principal) -> None:
    """Removes the site, its token and every course link; marks already pulled stay."""
    row = await _connection_row(session, admin.university_id)
    if row is None:
        return
    host = urlsplit(row.base_url).hostname or ""
    # Every linked course's lock, in one order (no deadlock with a pull, which takes one): a pull that fetched
    # before this finishes first, or finds no link and no connection (Emma, re-review).
    for course_id in await session.scalars(select(MoodleCourseLink.course_id).order_by(MoodleCourseLink.course_id)):
        await lock_course(session, course_id, check=False)
    await session.execute(delete(MoodleCourseLink))
    # Last access read from Moodle goes with the connection, or "inactive" flags would stay with no way to refresh.
    await session.execute(delete(LmsActivity))
    await session.delete(row)
    await session.flush()
    await audit.record(
        session,
        "moodleDisconnected",
        university_id=admin.university_id,
        actor_id=admin.user_id,
        actor_label=admin.name,
        target_type="moodle",
        target_id=host,
    )


# --- Course links ---


def _run_out(run: MoodleSyncRun) -> SyncRunOut:
    return SyncRunOut(
        id=str(run.id),
        source=run.source,
        status=run.status,
        error_code=run.error_code,
        rows=run.rows,
        students=run.students,
        without_number=run.without_number,
        skipped=[SkippedItem.model_validate(item) for item in run.skipped],
        requested_by=run.requested_by_label,
        started_at=run.started_at.isoformat(),
    )


async def course_status(session: AsyncSession, university_id: uuid.UUID, course_id: uuid.UUID) -> MoodleCourseOut:
    if await session.get(Course, course_id) is None:
        raise ApiError(404, "course_not_found")
    connected = await _connection_row(session, university_id) is not None
    link = await session.get(MoodleCourseLink, course_id)
    runs = await session.scalars(
        select(MoodleSyncRun)
        .where(MoodleSyncRun.course_id == course_id)
        .order_by(MoodleSyncRun.started_at.desc())
        .limit(RUNS_SHOWN)
    )
    return MoodleCourseOut(
        connected=connected,
        linked=link is not None,
        moodle_course_id=link.moodle_course_id if link else None,
        short_name=link.moodle_short_name if link else "",
        linked_by=link.linked_by_label if link else "",
        runs=[_run_out(run) for run in runs],
    )


LINK_UNIQUE = "uq_moodle_course_links_moodle_course"


def already_linked(error: IntegrityError) -> bool:
    """Only the one-course-per-Moodle-course constraint means "already linked"; any other violation is a bug."""
    return getattr(getattr(error.orig, "diag", None), "constraint_name", None) == LINK_UNIQUE


async def link_course(session: AsyncSession, editor: Principal, course_id: uuid.UUID, short_name: str) -> None:
    course = await session.get(Course, course_id)
    if course is None:
        raise ApiError(404, "course_not_found")
    conn = await connection(session, editor.university_id)
    found = await call(
        conn.base_url,
        conn.token,
        "core_course_get_courses_by_field",
        {"field": "shortname", "value": short_name.strip()},
        get_settings(),
    )
    courses = found.get("courses") if isinstance(found, dict) else None
    if not courses or not isinstance(courses[0], dict) or not isinstance(courses[0].get("id"), int):
        raise ApiError(404, "moodle_course_not_found")
    link = await session.get(MoodleCourseLink, course_id)
    if link is None:
        link = MoodleCourseLink(university_id=editor.university_id, course_id=course_id)
        session.add(link)
    link.moodle_course_id = courses[0]["id"]
    link.moodle_short_name = str(courses[0].get("shortname") or short_name)[:255]
    link.linked_by = editor.user_id
    link.linked_by_label = editor.name
    link.linked_at = datetime.now(UTC)
    try:
        await session.flush()
    except IntegrityError as error:
        # One EQMS course per Moodle course (migration 0023): marks and activity would otherwise be pulled twice.
        if not already_linked(error):
            raise
        raise ApiError(409, "moodle_course_already_linked") from None
    await audit.record(
        session,
        "moodleCourseLinked",
        university_id=editor.university_id,
        actor_id=editor.user_id,
        actor_label=editor.name,
        target_type="course",
        target_id=f"{course.code} {course.term}",
        details={"moodleCourseId": link.moodle_course_id},
    )


async def unlink_course(session: AsyncSession, editor: Principal, course_id: uuid.UUID) -> None:
    course = await session.get(Course, course_id)
    if course is None:  # another university's course is invisible here (RLS): the same 404 as an unknown one
        raise ApiError(404, "course_not_found")
    # The course's lock, as disconnecting takes it: a pull that fetched before this finishes first, or finds no
    # link once it holds the lock (Oscar M-1).
    await lock_course(session, course_id, check=False)
    link = await session.get(MoodleCourseLink, course_id)
    if link is None:
        return
    await session.delete(link)
    await session.execute(delete(LmsActivity).where(LmsActivity.course_id == course_id))
    await session.flush()
    await audit.record(
        session,
        "moodleCourseUnlinked",
        university_id=editor.university_id,
        actor_id=editor.user_id,
        actor_label=editor.name,
        target_type="course",
        target_id=f"{course.code} {course.term}",
    )


# --- Grade mapping ---


@dataclass
class Mapped:
    marks: list[ParsedMark] = field(default_factory=list)
    skipped: dict[str, str] = field(default_factory=dict)  # item name -> reason, first reason wins
    without_number: int = 0
    pairs: dict[tuple[str, str], set[str]] = field(default_factory=lambda: defaultdict(set))  # (assessment, CLO)
    seen: set[tuple[str, str, uuid.UUID]] = field(default_factory=set)

    @property
    def students(self) -> int:
        return len({mark.student_ref for mark in self.marks})

    def skipped_list(self) -> list[dict[str, str]]:
        return [{"item": item, "reason": reason} for item, reason in list(self.skipped.items())[:MAX_SKIPPED]]


def split_idnumber(idnumber: str, clo_codes: dict[str, uuid.UUID]) -> tuple[str, uuid.UUID, str] | str:
    """(assessment, CLO id, CLO code) or a skip reason. ``MIDTERM-Q1-CLO2`` -> ("MIDTERM-Q1", CLO2)."""
    value = idnumber.strip()
    if not value:
        return "no_idnumber"
    assessment, dash, clo = value.rpartition("-")
    if not dash or not assessment.strip() or not clo.strip() or len(assessment) > 100:
        return "not_convention"
    clo_id = clo_codes.get(clo.strip().upper())
    if clo_id is None:
        return "clo_unknown"
    return assessment.strip(), clo_id, clo.strip().upper()


def _add(mapped: Mapped, ref: str, assessment: str, clo_id: uuid.UUID, clo: str, percent: Decimal) -> None:
    key = (ref, assessment.casefold(), clo_id)
    if key in mapped.seen:
        return  # the same item twice for one student (Moodle never sends it; a hand-edited XML might)
    mapped.seen.add(key)
    mapped.marks.append(ParsedMark(ref, assessment, clo_id, percent))
    mapped.pairs[(assessment, clo)].add(ref)


def _percent(value: Decimal) -> Decimal:
    return min(max(value, Decimal(0)), Decimal(100)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


DEFAULT_STUDENT_ROLES = frozenset({"student"})


def is_student(user: Any, student_roles: frozenset[str]) -> bool:
    """Only enrolled users holding a student role count: teachers, assistants and managers are enrolled too, and
    may have grades (for example a test attempt). Users without role information are not counted."""
    if not isinstance(user, dict):
        return False
    roles = user.get("roles")
    if not isinstance(roles, list):
        return False
    return any(isinstance(r, dict) and str(r.get("shortname") or "").lower() in student_roles for r in roles)


def map_grades(
    university_id: uuid.UUID,
    users: list[Any],
    usergrades: list[Any],
    clos: list[Clo],
    student_field: str,
    student_roles: frozenset[str] = DEFAULT_STUDENT_ROLES,
) -> Mapped:
    """Turns enrolled students and their grade items into marks; pure, so tests check it without Moodle. Grades of
    users who are not students are ignored, and not counted as without a number."""
    clo_codes = {clo.code.upper(): clo.id for clo in clos}
    numbers: dict[int, str] = {}
    for user in users:
        if is_student(user, student_roles) and isinstance(user.get("id"), int):
            numbers[user["id"]] = str(user.get(student_field) or "").strip()[:64]
    mapped = Mapped()
    for entry in usergrades:
        if not isinstance(entry, dict) or entry.get("userid") not in numbers:
            continue  # not an enrolled student
        number = numbers.get(entry.get("userid"), "")  # type: ignore[arg-type]
        if not number:
            mapped.without_number += 1
            continue
        ref = student_ref(university_id, number)
        for item in entry.get("gradeitems") or []:
            if not isinstance(item, dict) or item.get("itemtype") in ("course", "category"):
                continue
            name = str(item.get("itemname") or item.get("idnumber") or f"item {item.get('id')}")[:100]
            parts = split_idnumber(str(item.get("idnumber") or ""), clo_codes)
            if isinstance(parts, str):
                mapped.skipped.setdefault(name, parts)
                continue
            raw, low, high = item.get("graderaw"), item.get("grademin"), item.get("grademax")
            if raw is None:
                continue  # not graded yet: no mark, not a zero
            try:
                low_d, high_d, raw_d = Decimal(str(low)), Decimal(str(high)), Decimal(str(raw))
            except (InvalidOperation, ValueError):
                mapped.skipped.setdefault(name, "no_range")
                continue
            if not (low_d.is_finite() and high_d.is_finite() and raw_d.is_finite()) or not high_d > low_d:
                mapped.skipped.setdefault(name, "no_range")
                continue
            assessment, clo_id, clo = parts
            _add(mapped, ref, assessment, clo_id, clo, _percent((raw_d - low_d) / (high_d - low_d) * 100))
    return mapped


async def _pull(
    session: AsyncSession, university_id: uuid.UUID, course_id: uuid.UUID, grades_too: bool = True
) -> tuple[Mapped, list[Any]]:
    """Enrolled users (last access) and, unless grades_too is False, the grade report mapped to marks."""
    link = await session.get(MoodleCourseLink, course_id)
    if link is None:
        raise ApiError(409, "moodle_course_not_linked")
    conn = await connection(session, university_id)
    clos = list(await session.scalars(select(Clo).where(Clo.course_id == course_id)))
    settings = get_settings()
    course_param = {"courseid": str(link.moodle_course_id)}
    users = await call(
        conn.base_url,
        conn.token,
        "core_enrol_get_enrolled_users",
        {
            **course_param,
            "options[0][name]": "userfields",
            "options[0][value]": "id,username,idnumber,lastcourseaccess,roles",
        },
        settings,
    )
    if not isinstance(users, list):
        raise ApiError(502, "moodle_error", ["unexpected_answer"])
    roles = settings.moodle_student_role_set
    mapped = Mapped()
    if grades_too:
        grades = await call(
            conn.base_url, conn.token, "gradereport_user_get_grade_items", {**course_param, "userid": "0"}, settings
        )
        if not isinstance(grades, dict):
            raise ApiError(502, "moodle_error", ["unexpected_answer"])
        mapped = map_grades(university_id, users, grades.get("usergrades") or [], clos, conn.student_field, roles)
    activity = [
        (student_ref(university_id, str(user.get(conn.student_field)).strip()), user.get("lastcourseaccess"))
        for user in users
        if is_student(user, roles) and str(user.get(conn.student_field) or "").strip()
    ]
    return mapped, activity


async def preview(session: AsyncSession, university_id: uuid.UUID, course_id: uuid.UUID) -> PreviewOut:
    """What a sync would import, without writing anything."""
    mapped, _ = await _pull(session, university_id, course_id)
    return PreviewOut(
        rows=len(mapped.marks),
        students=mapped.students,
        without_number=mapped.without_number,
        skipped=[SkippedItem.model_validate(item) for item in mapped.skipped_list()],
        assessments=[
            PreviewAssessment(assessment=assessment, clo=clo, students=len(refs))
            for (assessment, clo), refs in sorted(mapped.pairs.items())
        ],
    )


async def _record_run(
    session: AsyncSession,
    course: Course,
    source: str,
    actor: tuple[uuid.UUID | None, str],
    mapped: Mapped | None,
    error_code: str | None,
    stored: tuple[int, int] = (0, 0),
) -> MoodleSyncRun:
    """rows and students are what was stored (stored: replace_marks' answer), never what Moodle sent: a CSV mark
    for the same student, assessment and CLO wins over Moodle's (Emma, re-review). Failed runs store nothing."""
    run = MoodleSyncRun(
        university_id=course.university_id,
        course_id=course.id,
        source=source,
        status="failed" if error_code else "ok",
        error_code=error_code,
        rows=0 if error_code else stored[0],
        students=0 if error_code else stored[1],
        without_number=mapped.without_number if mapped else 0,
        skipped=mapped.skipped_list() if mapped else [],
        requested_by=actor[0],
        requested_by_label=actor[1],
        started_at=datetime.now(UTC),
    )
    session.add(run)
    await session.flush()
    return run


def _day(timestamp: object) -> date | None:
    """Moodle's lastcourseaccess: seconds since 1970, 0 for never; anything out of range counts as never."""
    if not isinstance(timestamp, int) or isinstance(timestamp, bool) or not 0 < timestamp < 32_503_680_000:
        return None
    return datetime.fromtimestamp(timestamp, UTC).date()


async def _store_activity(session: AsyncSession, course: Course, activity: list[Any], today: date) -> None:
    await session.execute(delete(LmsActivity).where(LmsActivity.course_id == course.id))
    seen: set[str] = set()
    for ref, last in activity:
        if ref in seen:
            continue
        seen.add(ref)
        last_on = _day(last)
        session.add(
            LmsActivity(
                university_id=course.university_id,
                course_id=course.id,
                student_ref=ref,
                last_access_on=last_on,
                read_on=today,
            )
        )
    await session.flush()


async def _still_linked(session: AsyncSession, university_id: uuid.UUID, course_id: uuid.UUID) -> bool:
    fresh = {"populate_existing": True}
    link = await session.scalar(
        select(MoodleCourseLink).where(MoodleCourseLink.course_id == course_id).execution_options(**fresh)
    )
    conn = await session.scalar(
        select(MoodleConnection).where(MoodleConnection.university_id == university_id).execution_options(**fresh)
    )
    return link is not None and conn is not None


async def sync(
    session: AsyncSession,
    university_id: uuid.UUID,
    course_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    actor_label: str,
    source: str = "api",
) -> SyncRunOut:
    """Pulls grades and last access; marks are replaced only when the pull found some. A Moodle failure is raised;
    the caller records it with record_failure (the failed transaction cannot keep it)."""
    course = await session.get(Course, course_id)
    if course is None:
        raise ApiError(404, "course_not_found")
    # An approved file takes no Moodle marks: do not fetch them (last access is still read). The check is made
    # again after the fetch, under the course's lock, for an approval made meanwhile.
    approved_before = await course_file_approved(session, course_id)
    mapped, activity = await _pull(session, university_id, course_id, grades_too=not approved_before)
    actor = (actor_id, actor_label)
    try:
        # After the fetch, which may take seconds: hold the course (two pulls, or an approval, wait their turn).
        await lock_course(session, course_id, check=False)
        # A disconnect or unlink that committed during the fetch (it waited for this lock or finished before it):
        # read the link and the connection again, past the session's cache, and write nothing (Oscar M-1).
        if not await _still_linked(session, university_id, course_id):
            return _run_out(await _record_run(session, course, source, actor, None, "moodle_course_not_linked"))
        # Last access is refreshed even when the file is approved: it is not part of the approved figures, and an
        # old reading would keep "inactive" flags up for good.
        await _store_activity(session, course, activity, datetime.now(UTC).date())
        if await course_file_approved(session, course_id):
            return _run_out(await _record_run(session, course, source, actor, mapped, "course_file_locked"))
        if not mapped.marks:
            return _run_out(await _record_run(session, course, source, actor, mapped, "no_marks"))
        stored = await replace_marks(session, course, mapped.marks, actor_id, actor_label, source=f"moodle-{source}")
        return _run_out(await _record_run(session, course, source, actor, mapped, None, stored))
    except IntegrityError:
        raise ApiError(409, "sync_in_progress") from None


RECORDED_FAILURES = ("moodle_unreachable", "moodle_error", "moodle_token_invalid", "moodle_access_denied")


async def record_failure(
    university_id: uuid.UUID, course_id: uuid.UUID, source: str, actor: tuple[uuid.UUID | None, str], code: str
) -> None:
    """A failed pull, kept in its own transaction so the course page and the nightly report can show it."""
    if code not in RECORDED_FAILURES:
        return
    async with tenant_session(university_id) as session:
        course = await session.get(Course, course_id)
        if course is not None:
            await _record_run(session, course, source, actor, None, code)


# --- Moodle's XML grade export (before a token exists) ---


def parse_xml(text: str, university_id: uuid.UUID, clos: list[Clo]) -> Mapped:
    """Moodle's XML export: <results><result><assignment>ID number</assignment><student>student ID number</student>
    <score>85.00 %</score></result>... Exported with the grade display type "Percentage"; other scores are skipped.
    DOCTYPE and entity declarations are refused before parsing."""
    head = text[:4096].lower()
    if "<!doctype" in head or "<!entity" in text.lower():
        raise ApiError(422, "moodle_xml_invalid", ["doctype"])
    try:
        root = ET.fromstring(text.lstrip("﻿"))  # noqa: S314 (DOCTYPE and entities refused above)
    except ET.ParseError:
        raise ApiError(422, "moodle_xml_invalid", ["parse"]) from None
    if root.tag != "results":
        raise ApiError(422, "moodle_xml_invalid", ["not_results"])
    clo_codes = {clo.code.upper(): clo.id for clo in clos}
    mapped = Mapped()
    without: set[int] = set()
    for index, result in enumerate(root.findall("result")):
        idnumber = (result.findtext("assignment") or "").strip()
        number = (result.findtext("student") or "").strip()[:64]
        score = (result.findtext("score") or "").strip()
        name = idnumber[:100] or "(no ID number)"
        if not number:
            without.add(index)
            continue
        parts = split_idnumber(idnumber, clo_codes)
        if isinstance(parts, str):
            mapped.skipped.setdefault(name, parts)
            continue
        if not score or score == "-":
            continue
        match = PERCENT.match(score)
        if match is None:
            mapped.skipped.setdefault(name, "not_percent")
            continue
        assessment, clo_id, clo = parts
        value = Decimal(match.group(1).replace(",", "."))
        _add(mapped, student_ref(university_id, number), assessment, clo_id, clo, _percent(value))
    mapped.without_number = len(without)
    return mapped


async def import_xml(session: AsyncSession, editor: Principal, course_id: uuid.UUID, text_value: str) -> SyncRunOut:
    course, clos = await editable_course(session, course_id)
    mapped = parse_xml(text_value, editor.university_id, clos)
    if not mapped.marks:
        return _run_out(await _record_run(session, course, "xml", (editor.user_id, editor.name), mapped, "no_marks"))
    stored = await replace_marks(session, course, mapped.marks, editor.user_id, editor.name, source="moodle-xml")
    return _run_out(await _record_run(session, course, "xml", (editor.user_id, editor.name), mapped, None, stored))


# --- Attendance (CSV: student_id, sessions, attended) ---

ATTENDANCE_HEADER = ("student_id", "sessions", "attended")


def parse_attendance(text_value: str, university_id: uuid.UUID) -> dict[str, tuple[int, int]]:
    """All or nothing, like marks: 422 invalid_attendance with fields "row:<line>:<reason>"."""
    errors: list[str] = []
    rows: dict[str, tuple[int, int]] = {}
    for line, cells in enumerate(csv.reader(io.StringIO(text_value.lstrip("﻿"))), start=1):
        cells = [cell.strip() for cell in cells]
        if not any(cells):
            continue
        if line == 1 and cells and cells[0].lower() == ATTENDANCE_HEADER[0]:
            continue
        problem = None
        if len(cells) != len(ATTENDANCE_HEADER):
            problem = "columns"
        elif not cells[0] or len(cells[0]) > 64:
            problem = "student_id"
        elif not (cells[1].isdigit() and cells[2].isdigit()):
            problem = "count_invalid"
        else:
            sessions, attended = int(cells[1]), int(cells[2])
            ref = student_ref(university_id, cells[0])
            if not 0 < sessions <= 1000 or attended > sessions:
                problem = "count_invalid"
            elif ref in rows:
                problem = "duplicate"
            else:
                rows[ref] = (sessions, attended)
        if problem:
            errors.append(f"row:{line}:{problem}")
            if len(errors) >= MAX_ERRORS:
                break
    if errors:
        raise ApiError(422, "invalid_attendance", errors)
    if not rows:
        raise ApiError(422, "no_rows")
    return rows


async def import_attendance(session: AsyncSession, editor: Principal, course_id: uuid.UUID, text_value: str) -> int:
    course = await session.get(Course, course_id)
    if course is None:
        raise ApiError(404, "course_not_found")
    rows = parse_attendance(text_value, editor.university_id)
    await session.execute(delete(AttendanceRecord).where(AttendanceRecord.course_id == course_id))
    now = datetime.now(UTC)
    session.add_all(
        AttendanceRecord(
            university_id=editor.university_id,
            course_id=course_id,
            student_ref=ref,
            sessions=sessions,
            attended=attended,
            imported_at=now,
        )
        for ref, (sessions, attended) in rows.items()
    )
    await session.flush()
    await audit.record(
        session,
        "attendanceImported",
        university_id=editor.university_id,
        actor_id=editor.user_id,
        actor_label=editor.name,
        target_type="course",
        target_id=f"{course.code} {course.term}",
        details={"rows": len(rows)},
    )
    return len(rows)


# --- Nightly sync (cli.py moodle-sync, deploy/vm/scripts/reminders.sh) ---


@dataclass
class NightlyRun:
    universities: int = 0
    courses: int = 0
    synced: int = 0
    locked: int = 0  # the course file is approved: last access read, marks left alone
    failed: int = 0
    errors: dict[str, int] = field(default_factory=dict)


async def nightly() -> NightlyRun:
    """Every linked course of every connected, active university whose plan has the outcomes module (QA bug #8: a
    university moved to a plan without it keeps its link and marks, but nothing is pulled; I-4: nor is a suspended
    university or one whose access has ended); one course failing never stops the others."""
    run = NightlyRun()
    async with system_session() as session:
        rows = await session.execute(
            text(
                "SELECT id, plan FROM universities "
                "WHERE status = 'active' AND (access_expires_at IS NULL OR access_expires_at > now())"
            )
        )
        universities = [uid for uid, plan in rows if has_feature(plan, Feature.OUTCOMES)]
    for university_id in universities:
        async with tenant_session(university_id) as session:
            if await session.get(MoodleConnection, university_id) is None:
                continue
            courses = list(await session.scalars(select(MoodleCourseLink.course_id)))
        run.universities += 1
        for course_id in courses:
            run.courses += 1
            try:
                async with tenant_session(university_id) as session:
                    result = await sync(session, university_id, course_id, None, NIGHTLY_LABEL, source="nightly")
                if result.error_code == "course_file_locked":
                    run.locked += 1
                else:
                    run.synced += 1
            except ApiError as error:
                run.failed += 1
                run.errors[error.code] = run.errors.get(error.code, 0) + 1
                await record_failure(university_id, course_id, "nightly", (None, NIGHTLY_LABEL), error.code)
    return run
