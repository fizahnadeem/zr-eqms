"""AUTH-1: invite-only sign-in by emailed link. The link expires and works once."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.world import OWNER_URL, World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]


async def test_unknown_and_known_addresses_get_the_same_answer(world: World) -> None:
    async with world.client() as client:
        unknown = await client.post("/v1/auth/link", json={"email": "nobody@example.test"})
        known = await client.post("/v1/auth/link", json={"email": world.email("a-admin")})
    assert unknown.status_code == known.status_code == 202
    assert unknown.json() == known.json() == {"linkMinutes": 15}
    assert [message.to for message in world.notifier.messages] == [world.email("a-admin")]


async def test_link_signs_in_once_and_activates_an_invited_user(world: World) -> None:
    async with world.client() as client:
        email = world.email("a-faculty")
        await client.post("/v1/auth/link", json={"email": email.upper()})
        token = world.last_token(email)
        assert token
        first = await client.post("/v1/auth/verify", json={"token": token})
        again = await client.post("/v1/auth/verify", json={"token": token})
        me = await client.get("/v1/auth/me")
    assert first.status_code == 200 and first.json()["csrfToken"]
    assert again.status_code == 400 and again.json() == {"error": "link_invalid"}
    assert me.json()["role"] == "faculty" and me.json()["universityName"] == "University A"
    assert "csrfToken" not in me.json() or me.json()["csrfToken"] is None


async def test_links_expire(world: World) -> None:
    async with world.client() as client:
        await client.post("/v1/auth/link", json={"email": world.email("a-admin")})
        token = world.last_token(world.email("a-admin"))
        world.clock.advance(minutes=16)
        response = await client.post("/v1/auth/verify", json={"token": token})
    assert response.status_code == 400


async def test_suspended_users_get_no_link(world: World) -> None:
    async with world.client() as client:
        response = await client.post("/v1/auth/link", json={"email": world.email("a-suspended")})
    assert response.status_code == 202 and world.notifier.messages == []


async def test_sessions_end_after_idle_and_absolute_limits(world: World) -> None:
    async with world.client() as client:
        await world.sign_in(client, "a-admin")
        world.clock.advance(minutes=50)
        assert (await client.get("/v1/auth/me")).status_code == 200
        world.clock.advance(minutes=61)
        assert (await client.get("/v1/auth/me")).json() == {"error": "unauthenticated"}
    async with world.client() as client:
        await world.sign_in(client, "a-admin")
        for _ in range(13):
            world.clock.advance(minutes=55)
            await client.get("/v1/auth/me")
        world.clock.advance(hours=1)
        assert (await client.get("/v1/auth/me")).status_code == 401


async def test_logout_needs_the_csrf_token_and_ends_the_session(world: World) -> None:
    async with world.client() as client:
        csrf = await world.sign_in(client, "b-admin")
        refused = await client.post("/v1/auth/logout")
        done = await client.post("/v1/auth/logout", headers={"x-csrf-token": csrf})
        after = await client.get("/v1/auth/me")
    assert refused.status_code == 403 and refused.json() == {"error": "csrf_invalid"}
    assert done.status_code == 204 and after.status_code == 401


async def test_a_refreshed_csrf_token_replaces_the_old_one(world: World) -> None:
    async with world.client() as client:
        old = await world.sign_in(client, "b-admin")
        new = (await client.post("/v1/auth/csrf")).json()["csrfToken"]
        assert (await client.post("/v1/auth/logout", headers={"x-csrf-token": old})).status_code == 403
        assert (await client.post("/v1/auth/logout", headers={"x-csrf-token": new})).status_code == 204


async def test_link_requests_are_rate_limited_per_address(world: World) -> None:
    async with world.client() as client:
        statuses = [
            (await client.post("/v1/auth/link", json={"email": world.email("b-faculty")})).status_code for _ in range(6)
        ]
    assert statuses == [202] * 5 + [429]


async def test_expired_university_access_blocks_sign_in(world: World) -> None:
    owner = create_async_engine(OWNER_URL)
    async with owner.begin() as conn:
        await conn.execute(
            text("UPDATE universities SET access_expires_at = '2026-12-01T00:00:00Z' WHERE id = :id"),
            {"id": world.universities["b"]},
        )
    await owner.dispose()
    async with world.client() as client:
        await client.post("/v1/auth/link", json={"email": world.email("b-admin")})
    assert world.notifier.messages == []


async def test_dev_sign_in_is_off_unless_switched_on_for_a_local_address(world: World, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    from app.core.config import get_settings

    settings = get_settings()
    async with world.client() as client:
        assert (await client.get("/v1/auth/dev-sign-in")).status_code == 404
        monkeypatch.setattr(settings, "dev_sign_in", True)
        monkeypatch.setattr(settings, "public_url", "https://eqms.example.com")
        assert (await client.post("/v1/auth/dev-sign-in", json={"email": world.email("a-admin")})).status_code == 404
        monkeypatch.setattr(settings, "public_url", "https://eqms.localhost:8443")
        listed = (await client.get("/v1/auth/dev-sign-in")).json()
        suspended = await client.post("/v1/auth/dev-sign-in", json={"email": world.email("a-suspended")})
        signed_in = await client.post("/v1/auth/dev-sign-in", json={"email": world.email("a-faculty")})
        me = await client.get("/v1/auth/me")
    emails = [user["email"] for user in listed]
    assert world.email("a-admin") in emails and world.email("a-suspended") not in emails
    assert suspended.status_code == 400
    assert signed_in.status_code == 200 and signed_in.json()["csrfToken"]
    assert me.json()["role"] == "faculty"
