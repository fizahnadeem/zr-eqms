"""AUTH-2 and rule 3.6: permissions and tenant isolation through the HTTP API, plus audit entries (rule 3.4)."""

from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]


async def test_admins_see_only_their_own_university(world: World) -> None:
    async with world.client() as client:
        await world.sign_in(client, "a-admin")
        emails = {user["email"] for user in (await client.get("/v1/users")).json()}
    assert world.email("a-faculty") in emails
    assert not any(email.startswith("b-") for email in emails)


async def test_another_universitys_user_cannot_be_changed(world: World) -> None:
    async with world.client() as client:
        csrf = await world.sign_in(client, "a-admin")
        response = await client.patch(
            f"/v1/users/{world.users['b-faculty']}", json={"role": "dean"}, headers={"x-csrf-token": csrf}
        )
    assert response.status_code == 404 and response.json() == {"error": "not_found"}


async def test_audit_log_shows_only_own_university(world: World) -> None:
    async with world.client() as client:
        await world.sign_in(client, "b-admin")
    async with world.client() as client:
        await world.sign_in(client, "a-admin")
        entries = (await client.get("/v1/audit-log")).json()
    actors = {entry["actor"] for entry in entries}
    assert "a-admin" in actors and "b-admin" not in actors


async def test_only_administrators_manage_users(world: World) -> None:
    async with world.client() as client:
        await world.sign_in(client, "b-faculty")
        assert (await client.get("/v1/users")).json() == {"error": "forbidden"}
        assert (await client.get("/v1/audit-log")).status_code == 403
    async with world.client() as anonymous:
        assert (await anonymous.get("/v1/users")).status_code == 401


async def test_inviting_needs_csrf_sends_an_invitation_and_is_audited(world: World) -> None:
    body = {"email": f"new-{world.suffix}@example.test", "name": "New Coordinator", "role": "programCoordinator"}
    async with world.client() as client:
        csrf = await world.sign_in(client, "b-admin")
        assert (await client.post("/v1/users", json=body)).status_code == 403
        created = await client.post("/v1/users", json=body, headers={"x-csrf-token": csrf})
        duplicate = await client.post(
            "/v1/users", json={**body, "email": world.email("a-faculty")}, headers={"x-csrf-token": csrf}
        )
        entries = (await client.get("/v1/audit-log")).json()
    assert created.status_code == 201 and created.json()["status"] == "invited"
    assert duplicate.status_code == 409 and duplicate.json() == {"error": "email_unavailable"}
    assert any(message.kind == "invitation" and message.to == body["email"] for message in world.notifier.messages)
    assert entries[0]["action"] == "userInvited" and entries[0]["target"] == created.json()["id"]


async def test_role_changes_are_audited_and_admins_cannot_change_themselves(world: World) -> None:
    async with world.client() as client:
        csrf = await world.sign_in(client, "a-admin")
        headers = {"x-csrf-token": csrf}
        changed = await client.patch(f"/v1/users/{world.users['a-faculty']}", json={"role": "dean"}, headers=headers)
        self_change = await client.patch(
            f"/v1/users/{world.users['a-admin']}", json={"status": "suspended"}, headers=headers
        )
        entries = (await client.get("/v1/audit-log")).json()
    assert changed.json()["role"] == "dean"
    assert self_change.status_code == 409 and self_change.json() == {"error": "cannot_change_self"}
    assert entries[0]["action"] == "roleChanged"


async def test_suspension_ends_open_sessions_at_once(world: World) -> None:
    async with world.client() as admin, world.client() as faculty:
        csrf = await world.sign_in(admin, "a-admin")
        await world.sign_in(faculty, "a-faculty")
        assert (await faculty.get("/v1/auth/me")).status_code == 200
        await admin.patch(
            f"/v1/users/{world.users['a-faculty']}", json={"status": "suspended"}, headers={"x-csrf-token": csrf}
        )
        assert (await faculty.get("/v1/auth/me")).status_code == 401
        entries = (await admin.get("/v1/audit-log")).json()
    assert entries[0]["action"] == "accountSuspended"
