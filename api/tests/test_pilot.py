"""Phase 9, pilot readiness: time-limited access (reviewer rules, reminders, university end) and the legal gate for
real data (installation flag, written approval, revocation), with audit entries and tenant isolation."""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.adapters.notifier import MemoryNotifier
from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.core.permissions import Role
from app.main import create_app
from app.routers import deps as deps_module
from app.routers import pilot as pilot_router
from app.schemas.pilot import ApprovalIn
from app.services import access, pilot
from tests.world import OWNER_URL, World, needs_database, world

__all__ = ["world"]

AUDITED = "SELECT action, details FROM audit_log WHERE target_id = :target ORDER BY created_at"
APPROVAL = ApprovalIn(
    approved_by="Synthetic Approver",
    approver_role="Registrar, test university",
    approved_on=date(2026, 12, 1),
    agreement_ref="DPA-TEST-1",
    legal_review_ref="LEGAL-TEST-1",
    security_review_ref="docs/security/security-review-2026-12.md",
    label_check_ref="LABELS-TEST-1",
)


async def owner_rows(sql: str, **params: Any) -> list[Any]:
    engine = create_async_engine(OWNER_URL)
    async with engine.connect() as conn:
        rows = list((await conn.execute(text(sql), params)).all())
    await engine.dispose()
    return rows


async def as_owner(action: Any) -> None:
    """Runs an operator action with the schema owner, as app.cli does in the migrate container."""
    engine = create_async_engine(OWNER_URL)
    async with AsyncSession(engine) as session, session.begin():
        await action(session)
    await engine.dispose()


async def signed_in(world: World, key: str) -> tuple[httpx.AsyncClient, dict[str, str]]:
    client = world.client()
    return client, {"x-csrf-token": await world.sign_in(client, key)}


def allow_real_data(monkeypatch: pytest.MonkeyPatch) -> Settings:
    settings = get_settings().model_copy(update={"real_data_allowed": True})
    monkeypatch.setattr(deps_module, "get_settings", lambda: settings)
    monkeypatch.setattr(pilot_router, "get_settings", lambda: settings)
    return settings


# --- Rules without a database ---


def test_end_dates_are_whole_days_and_reviewers_are_time_limited() -> None:
    settings, today = get_settings(), date(2026, 12, 3)
    assert access.end_of(today) == datetime(2026, 12, 4, tzinfo=UTC)
    assert access.last_day(access.end_of(today)) == today
    assert access.default_reviewer_end(today, settings) == access.end_of(today + timedelta(days=30))
    reviewer, faculty = Role.EXTERNAL_REVIEWER, Role.FACULTY
    assert access.checked_end(faculty, None, today, settings) is None
    assert access.checked_end(reviewer, today + timedelta(days=90), today, settings)
    for role, day, code in [
        (reviewer, None, "access_end_required"),
        (reviewer, today + timedelta(days=91), "access_end_invalid"),
        (faculty, today - timedelta(days=1), "access_end_invalid"),
    ]:
        with pytest.raises(ApiError) as refused:
            access.checked_end(role, day, today, settings)
        assert refused.value.code == code


def test_real_data_needs_a_real_site_configuration() -> None:
    base = get_settings()
    assert base.real_data_problems() == []  # not allowed: nothing to check
    unsafe = base.model_copy(
        update={"real_data_allowed": True, "public_url": "https://eqms.localhost", "notifier": "outbox"}
    )
    problems = unsafe.real_data_problems()
    assert any("PUBLIC_URL" in problem for problem in problems)
    assert any("NOTIFIER" in problem for problem in problems)
    with pytest.raises(RuntimeError, match="REAL_DATA_ALLOWED"):
        create_app(unsafe)
    real = unsafe.model_copy(
        update={
            "environment": "production",
            "public_url": "https://eqms.example.edu",
            "notifier": "smtp",
            "dev_sign_in": False,
            "session_cookie_secure": True,
        }
    )
    assert real.real_data_problems() == []


# --- Access expiry through the API ---


@needs_database
async def test_reviewers_get_an_end_date_and_lose_access_after_it(world: World) -> None:
    admin, headers = await signed_in(world, "a-admin")
    today = world.clock.current.date()
    invited = await admin.post(
        "/v1/users",
        json={"email": f"rev-{world.suffix}@example.test", "name": "Reviewer", "role": "externalReviewer"},
        headers=headers,
    )
    assert invited.status_code == 201, invited.text
    reviewer = invited.json()
    assert reviewer["accessExpiresOn"] == (today + timedelta(days=30)).isoformat()
    assert reviewer["accessExpired"] is False

    too_long = await admin.post(
        "/v1/users",
        json={
            "email": f"rev2-{world.suffix}@example.test",
            "name": "Reviewer 2",
            "role": "externalReviewer",
            "accessExpiresOn": (today + timedelta(days=120)).isoformat(),
        },
        headers=headers,
    )
    assert too_long.status_code == 422 and too_long.json()["error"] == "access_end_invalid"

    path = f"/v1/users/{reviewer['id']}"
    cleared = await admin.patch(path, json={"accessExpiresOn": None}, headers=headers)
    assert cleared.status_code == 422 and cleared.json()["error"] == "access_end_required"
    shorter = await admin.patch(
        path, json={"accessExpiresOn": (today + timedelta(days=2)).isoformat()}, headers=headers
    )
    assert shorter.json()["accessExpiresOn"] == (today + timedelta(days=2)).isoformat()

    # Faculty become reviewers: the default period applies. Back to faculty: the end may be removed.
    faculty_id = str(world.users["a-faculty"])
    promoted = await admin.patch(f"/v1/users/{faculty_id}", json={"role": "externalReviewer"}, headers=headers)
    assert promoted.json()["accessExpiresOn"] == (today + timedelta(days=30)).isoformat()
    demoted = await admin.patch(
        f"/v1/users/{faculty_id}", json={"role": "faculty", "accessExpiresOn": None}, headers=headers
    )
    assert demoted.json()["accessExpiresOn"] is None

    audited = [row.action for row in await owner_rows(AUDITED, target=faculty_id)]
    assert audited == ["roleChanged", "accessChanged", "roleChanged", "accessChanged"]

    # The reviewer signs in, then the last day passes: the open session stops and a new link is not sent.
    client, _ = await signed_in(world, "rev")
    assert (await client.get("/v1/auth/me")).status_code == 200
    world.clock.current = access.end_of(today + timedelta(days=2))
    assert (await client.get("/v1/auth/me")).status_code == 401
    sent = len(world.notifier.messages)
    await client.post("/v1/auth/link", json={"email": f"rev-{world.suffix}@example.test"})
    assert len(world.notifier.messages) == sent
    admin, _ = await signed_in(world, "a-admin")  # the clock jump also ended the administrator's idle session
    listed = {user["id"]: user for user in (await admin.get("/v1/users")).json()}
    assert listed[reviewer["id"]]["accessExpired"] is True


@needs_database
async def test_access_reminders_once_per_end_date_and_university_end(world: World) -> None:
    now = world.clock.current
    reviewer = str(world.users["a-coordinator"])
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE users SET access_expires_at = :end WHERE id = :id"),
            {"end": access.end_of(now.date() + timedelta(days=5)), "id": reviewer},
        )
    await engine.dispose()
    notifier = MemoryNotifier()
    await access.send_access_reminders(notifier, now, 7, "https://eqms.test")
    mine = [m for m in notifier.messages if m.to == world.email("a-coordinator")]
    assert len(mine) == 1 and mine[0].kind == "access_ending"
    assert (now.date() + timedelta(days=5)).isoformat() in mine[0].body
    await access.send_access_reminders(notifier, now, 7, "https://eqms.test")
    assert len([m for m in notifier.messages if m.to == world.email("a-coordinator")]) == 1

    # The operator ends university B's pilot in three days: every active person there is told once.
    await as_owner(lambda s: pilot.set_access_end(s, f"b-{world.suffix}", now.date() + timedelta(days=3), now))
    await access.send_access_reminders(notifier, now, 7, "https://eqms.test")
    told = {m.to for m in notifier.messages if m.kind == "access_ending"}
    assert {world.email("b-admin"), world.email("b-faculty"), world.email("b-qa")} <= told
    audited = await owner_rows(AUDITED, target=str(world.universities["b"]))
    assert [row.action for row in audited] == ["universityAccessChanged"]

    b_admin = world.client()
    await world.sign_in(b_admin, "b-admin")
    world.clock.current = access.end_of(now.date() + timedelta(days=3))
    assert (await b_admin.get("/v1/auth/me")).status_code == 401


# --- Legal gate ---


@needs_database
async def test_real_data_needs_the_installation_and_a_written_approval(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    slug, now = f"a-{world.suffix}", world.clock.current
    admin, _ = await signed_in(world, "a-admin")
    assert (await admin.get("/v1/auth/me")).json()["dataMode"] == "synthetic"
    status = (await admin.get("/v1/pilot")).json()
    assert status == {
        "dataMode": "synthetic",
        "installationAllowsRealData": False,
        "universityAccessExpiresOn": None,
        "approval": None,
    }

    with pytest.raises(pilot.GateError, match="REAL_DATA_ALLOWED"):
        await as_owner(lambda s: pilot.approve(s, get_settings(), slug, APPROVAL, now))

    settings = allow_real_data(monkeypatch)
    await as_owner(lambda s: pilot.approve(s, settings, slug, APPROVAL, now))
    with pytest.raises(pilot.GateError, match="already in force"):
        await as_owner(lambda s: pilot.approve(s, settings, slug, APPROVAL, now))
    assert (await admin.get("/v1/auth/me")).json()["dataMode"] == "real"
    approval = (await admin.get("/v1/pilot")).json()["approval"]
    assert approval["agreementRef"] == "DPA-TEST-1" and approval["approvedOn"] == "2026-12-01"

    # University B sees neither the approval nor real-data mode; faculty may not read the pilot status.
    b_admin, _ = await signed_in(world, "b-admin")
    assert (await b_admin.get("/v1/pilot")).json()["approval"] is None
    assert (await b_admin.get("/v1/auth/me")).json()["dataMode"] == "synthetic"
    faculty, _ = await signed_in(world, "b-faculty")
    assert (await faculty.get("/v1/pilot")).status_code == 403

    await as_owner(lambda s: pilot.revoke(s, slug, "Pilot ended", now))
    assert (await admin.get("/v1/auth/me")).json()["dataMode"] == "synthetic"
    kept = await owner_rows(
        "SELECT revoked_reason FROM real_data_approvals WHERE university_id = :u", u=world.universities["a"]
    )
    assert [row.revoked_reason for row in kept] == ["Pilot ended"]
    audited = await owner_rows(AUDITED, target=str(world.universities["a"]))
    assert [row.action for row in audited] == ["realDataApproved", "realDataRevoked"]
    assert audited[0].details["agreementRef"] == "DPA-TEST-1"
    assert "Synthetic Approver" not in str(audited[0].details)

    # The app role can read approvals under row-level security but never write them.
    app_url = get_settings().database_url
    engine = create_async_engine(app_url)
    async with engine.connect() as conn:
        with pytest.raises(Exception, match="permission denied"):
            await conn.execute(
                text("UPDATE real_data_approvals SET revoked_at = NULL WHERE university_id = :u"),
                {"u": world.universities["a"]},
            )
    await engine.dispose()
