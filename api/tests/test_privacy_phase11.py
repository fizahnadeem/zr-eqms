"""Phase 11, slice 2: "Download my data", notification preferences on the server (with the expiry reminder
opt-out) and the daily purge of expired sign-in links and sessions."""

from datetime import UTC, date, datetime, timedelta

from app.adapters.notifier import MemoryNotifier
from app.db.session import auth_session
from app.services.auth import purge_expired
from app.services.reminders import send_expiry_reminders
from tests.test_outcomes import owner_rows, owner_run, signed_in
from tests.test_reminders import _document
from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

PDF = b"%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n"


async def test_download_my_data_has_my_records_only_and_is_audited(world: World) -> None:
    coordinator, h = await signed_in(world, "a-coordinator")
    admin, ah = await signed_in(world, "a-admin")
    form = {"title": "Coordinator minutes", "type": "minutes", "program": "BSCS", "owner": "QA Office"}
    assert (
        await coordinator.post("/v1/evidence", data=form, files={"file": ("m.pdf", PDF)}, headers=h)
    ).status_code == 201
    other = {**form, "title": "Admin policy"}
    assert (await admin.post("/v1/evidence", data=other, files={"file": ("p.pdf", PDF)}, headers=ah)).status_code == 201

    assert (await coordinator.post("/v1/me/export")).status_code == 403  # writes an audit entry: CSRF needed
    response = await coordinator.post("/v1/me/export", headers=h)
    assert response.status_code == 200
    data = response.json()
    assert data["profile"]["email"] == world.email("a-coordinator") and data["university"] == "University A"
    assert [d["title"] for d in data["documents"]] == ["Coordinator minutes"]
    assert data["documents"][0]["versions"] == 1
    assert {"evidenceUploaded"} <= {e["action"] for e in data["auditEntries"]}
    assert all(set(e) == {"at", "action", "targetType", "targetId"} for e in data["auditEntries"])  # no details
    assert "Admin policy" not in response.text and world.email("a-admin") not in response.text
    assert data["profile"]["notificationPrefs"]["evidenceExpiry"] is True
    log = await owner_rows(
        "SELECT actor_label FROM audit_log WHERE university_id = :u AND action = 'personalDataExported'",
        u=world.universities["a"],
    )
    assert [row[0] for row in log] == ["a-coordinator"]


async def test_notification_preferences_follow_the_person_and_stop_expiry_emails(world: World) -> None:
    client, h = await signed_in(world, "a-coordinator")
    defaults = (await client.get("/v1/me/notification-preferences")).json()
    assert defaults == {"evidenceExpiry": True, "auditDue": True, "earlyWarnings": False, "weeklyDigest": True}
    off = {**defaults, "evidenceExpiry": False}
    assert (await client.put("/v1/me/notification-preferences", json=off, headers=h)).json() == off
    again, _ = await signed_in(world, "a-coordinator")  # a new session sees the same choices
    assert (await again.get("/v1/me/notification-preferences")).json() == off
    bad = await client.put("/v1/me/notification-preferences", json={**off, "evidenceExpiry": "maybe"}, headers=h)
    assert bad.status_code == 422
    changed = await owner_rows(
        "SELECT details FROM audit_log WHERE university_id = :u AND action = 'notificationPreferencesChanged'",
        u=world.universities["a"],
    )
    assert [row[0] for row in changed] == [{"changed": {"evidenceExpiry": False}}]  # unchanged saves not audited

    today = date(2026, 12, 4)
    await _document(world, "a-coordinator", "EV-101", 10)
    await _document(world, "a-admin", "EV-102", 10)
    notifier = MemoryNotifier()
    run = await send_expiry_reminders(notifier, today, 30, "https://eqms.test")
    sent = {m.to for m in notifier.messages}
    assert world.email("a-admin") in sent and world.email("a-coordinator") not in sent
    assert run.opted_out >= 1


async def test_expired_sign_in_links_and_sessions_are_purged(world: World) -> None:
    now = datetime.now(UTC)
    user = world.users["a-admin"]
    old, recent = now - timedelta(days=3), now - timedelta(hours=1)
    for token, expires in (("purge-old", old), ("purge-recent", recent)):
        await owner_run(
            "INSERT INTO login_tokens (id, user_id, token_hash, expires_at) VALUES (gen_random_uuid(), :u, :t, :e)",
            u=user,
            t=f"{token}-{world.suffix}",
            e=expires,
        )
    for token, expires, revoked in (
        ("s-old", old, None),
        ("s-revoked", now + timedelta(hours=5), old),
        ("s-live", now + timedelta(hours=5), None),
    ):
        await owner_run(
            "INSERT INTO user_sessions (id, user_id, token_hash, csrf_hash, last_seen_at, expires_at, revoked_at) "
            "VALUES (gen_random_uuid(), :u, :t, :t, now(), :e, :r)",
            u=user,
            t=f"{token}-{world.suffix}",
            e=expires,
            r=revoked,
        )
    async with auth_session() as session:
        counts = await purge_expired(session, now)
    assert counts["loginTokens"] >= 1 and counts["sessions"] >= 2
    tokens = {r[0] for r in await owner_rows("SELECT token_hash FROM login_tokens WHERE user_id = :u", u=user)}
    sessions = {r[0] for r in await owner_rows("SELECT token_hash FROM user_sessions WHERE user_id = :u", u=user)}
    assert f"purge-old-{world.suffix}" not in tokens and f"purge-recent-{world.suffix}" in tokens  # a day's margin
    assert f"s-live-{world.suffix}" in sessions
    assert not {f"s-old-{world.suffix}", f"s-revoked-{world.suffix}"} & sessions
