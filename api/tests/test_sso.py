"""Single sign-on (phase 10, AUTH-3), against the in-process provider in tests/sso_fake.py.

Covers: console set-up (Entra exact tenant only, Google, other OIDC; discovery checked and frozen; the secret
encrypted and never returned), the sign-in flow (state, nonce, PKCE, browser binding, single use), every ID token
check, linking by verified email only and matching by subject after that, mismatched and unverified emails including
an attacker's provider account with the victim's address, required mode and its break-glass link, the plan gate,
clearing a link, the 8-hour SSO session, and the outbound guard (addresses, https, hosts, ports, redirects, size,
time). The test clock is 2026-12-03 09:00 UTC."""

import asyncio
import os
from collections.abc import AsyncIterator
from datetime import timedelta
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core import encryption, outbound
from app.core.config import get_settings
from app.core.outbound import GuardedBackend, OutboundRefused, address_allowed, check_url, fetch_json
from app.services import oidc
from app.services import secrets as secrets_service
from tests.sso_fake import ENTRA_TENANT, FakeIdp
from tests.test_academics import owner_exec
from tests.test_outcomes import owner_rows
from tests.test_regulators import add_super_admin, platform_sign_in
from tests.world import OWNER_URL, World, needs_database, world

__all__ = ["world"]
APP_URL = os.environ.get("TEST_APP_DATABASE_URL", "")
DOMAIN = "example.test"


@pytest.fixture
async def idp(world: World) -> AsyncIterator[FakeIdp]:
    fake = FakeIdp(clock=world.clock)
    outbound.set_transport_for_tests(fake.transport())
    oidc.clear_key_cache()
    yield fake
    outbound.set_transport_for_tests(None)
    oidc.clear_key_cache()


def use(fake: FakeIdp) -> FakeIdp:
    outbound.set_transport_for_tests(fake.transport())
    oidc.clear_key_cache()
    return fake


async def console(world: World) -> tuple[httpx.AsyncClient, dict[str, str]]:
    client = world.client()
    headers = await platform_sign_in(world, client, await add_super_admin(world))
    return client, headers


def config_body(fake: FakeIdp, **overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "provider": fake.kind,
        "clientId": fake.client_id,
        "clientSecret": fake.client_secret,
        "secretExpiresOn": "2027-06-01",
        "domains": [DOMAIN],
    }
    if fake.kind == "oidc":
        body["issuer"] = fake.issuer
    if fake.kind == "entra":
        body["tenant"] = ENTRA_TENANT
    if fake.kind == "google":
        body["hostedDomain"] = DOMAIN
    body.update(overrides)
    return body


async def configure(
    world: World,
    fake: FakeIdp,
    mode: str = "optional",
    signed_in_console: tuple[httpx.AsyncClient, dict[str, str]] | None = None,
) -> tuple[httpx.AsyncClient, dict[str, str]]:
    client, headers = signed_in_console or await console(world)
    path = f"/v1/platform/universities/{world.universities['a']}/sso"
    saved = await client.put(path, json=config_body(fake), headers=headers)
    assert saved.status_code == 200, saved.text
    if mode != "off":
        response = await client.put(f"{path}/mode", json={"mode": mode}, headers=headers)
        assert response.status_code == 200, response.text
    return client, headers


async def sso(
    world: World, fake: FakeIdp, claims: dict[str, Any], client: httpx.AsyncClient | None = None
) -> tuple[httpx.AsyncClient, httpx.Response]:
    browser = client or world.client()
    start = await browser.get("/v1/auth/sso/start", params={"domain": DOMAIN})
    assert start.status_code == 302, start.text
    location = start.headers["location"]
    code = fake.authorize(location, claims)
    state = parse_qs(urlsplit(location).query)["state"][0]
    return browser, await browser.get("/v1/auth/sso/callback", params={"code": code, "state": state})


def signed_in(response: httpx.Response) -> bool:
    return response.status_code == 303 and response.headers["location"] == "/dashboard"


def refused(response: httpx.Response) -> str:
    assert response.status_code == 303, response.text
    location = response.headers["location"]
    assert location.startswith("/sign-in/sso-refused?reason="), location
    return location.rsplit("=", 1)[1]


async def audit(world: World, action: str) -> list[str]:
    rows = await owner_rows(
        "SELECT coalesce(details::text, '') FROM audit_log WHERE university_id = :u AND action = :a "
        "ORDER BY created_at",
        u=world.universities["a"],
        a=action,
    )
    return [row[0] for row in rows]


# --- Set-up in the console ---


@needs_database
async def test_console_set_up_rules_and_the_secret_is_never_shown(world: World, idp: FakeIdp) -> None:
    client, headers = await console(world)
    path = f"/v1/platform/universities/{world.universities['a']}/sso"
    assert (await client.get(path)).json() is None

    # Entra: only an exact tenant id; the shared issuers are refused in every form.
    entra = FakeIdp(kind="entra", clock=world.clock)
    for tenant in ("common", "organizations", "consumers", "COMMON", "not-a-guid", ""):
        response = await client.put(path, json=config_body(entra, tenant=tenant), headers=headers)
        assert response.status_code == 422 and response.json() == {"error": "sso_tenant_invalid"}, tenant
    for issuer in (
        "https://login.microsoftonline.com/common/v2.0",
        "https://login.microsoftonline.com/organizations/v2.0",
        f"https://login.microsoftonline.com/{ENTRA_TENANT}/v2.0",
        "https://idp.example.test/common",
    ):
        response = await client.put(path, json=config_body(idp, issuer=issuer), headers=headers)
        assert response.json() == {"error": "sso_issuer_shared"}, issuer
    for issuer in ("http://idp.example.test", "https://idp.example.test?x=1", "ftp://idp.example.test"):
        response = await client.put(path, json=config_body(idp, issuer=issuer), headers=headers)
        assert response.json() == {"error": "sso_issuer_invalid"}, issuer
    # Discovery is checked: same issuer, endpoints on the issuer's host, https.
    idp.discovery_overrides = {"issuer": "https://other.example.test"}
    assert (await client.put(path, json=config_body(idp), headers=headers)).json() == {"error": "sso_issuer_mismatch"}
    idp.discovery_overrides = {"token_endpoint": "https://elsewhere.example.test/token"}
    assert (await client.put(path, json=config_body(idp), headers=headers)).json() == {"error": "sso_endpoint_host"}
    idp.discovery_overrides = {}
    assert (await client.put(path, json=config_body(idp, clientSecret=None), headers=headers)).json() == {
        "error": "sso_secret_required"
    }

    saved = await client.put(path, json=config_body(idp), headers=headers)
    assert saved.status_code == 200, saved.text
    out = saved.json()
    assert out["secretSet"] is True and out["mode"] == "off" and out["domains"] == [DOMAIN]
    assert out["endpointHosts"] == ["idp.example.test"] and out["redirectUri"].endswith("/api/v1/auth/sso/callback")
    assert idp.client_secret not in saved.text and "clientSecret" not in out
    stored = await owner_rows(
        "SELECT client_secret_enc FROM sso_configs WHERE university_id = :u", u=world.universities["a"]
    )
    assert stored[0][0].startswith("enc1:") and idp.client_secret not in stored[0][0]
    ring = encryption.keyring(get_settings())
    assert ring.decrypt(stored[0][0], "sso", str(world.universities["a"])) == idp.client_secret
    # A blank secret keeps the stored one; the encrypted value checks out like every other secret.
    kept = await client.put(path, json=config_body(idp, clientSecret="", clientId="eqms-test-client"), headers=headers)
    assert kept.status_code == 200
    engine = create_async_engine(OWNER_URL)
    async with AsyncSession(engine) as session:
        report = await secrets_service.check(session, ring)
    await engine.dispose()
    assert report.ok and report.per_table["sso_configs.client_secret_enc"] >= 1

    # Nobody else may hold the same domain; the university's own sessions cannot read the secret column at all.
    other = await client.put(
        f"/v1/platform/universities/{world.universities['b']}/sso", json=config_body(idp), headers=headers
    )
    assert other.status_code == 409 and other.json() == {"error": "sso_domain_taken"}
    if APP_URL:
        app_engine = create_async_engine(APP_URL)
        with pytest.raises(ProgrammingError, match="permission denied"):
            async with app_engine.begin() as conn:
                await conn.execute(
                    text("SELECT set_config('app.university_id', :u, true)"), {"u": str(world.universities["a"])}
                )
                await conn.execute(text("SELECT client_secret_enc FROM sso_configs"))
        await app_engine.dispose()

    # The university's administrators see the state, read-only, without client id or secret.
    async with world.client() as admin:
        await world.sign_in(admin, "a-admin")
        view = await admin.get("/v1/sso")
        assert view.json()["configured"] is True and view.json()["mode"] == "off"
        assert idp.client_id not in view.text and idp.client_secret not in view.text
    async with world.client() as faculty:
        await world.sign_in(faculty, "a-coordinator")
        assert (await faculty.get("/v1/sso")).status_code == 403
    for row in await owner_rows(
        "SELECT coalesce(details::text, '') FROM audit_log WHERE university_id = :u AND action LIKE 'sso%'",
        u=world.universities["a"],
    ):
        assert idp.client_id not in row[0] and idp.client_secret not in row[0]
    assert await audit(world, "ssoSecretChanged")
    await client.aclose()


# --- Signing in ---


@needs_database
async def test_first_sign_in_links_by_verified_email_then_by_subject(world: World, idp: FakeIdp) -> None:
    await configure(world, idp)
    async with world.client() as public:
        found = await public.post("/v1/auth/sso/discover", json={"email": world.email("a-faculty")})
        unknown = await public.post("/v1/auth/sso/discover", json={"email": f"nobody-{world.suffix}@{DOMAIN}"})
        other = await public.post("/v1/auth/sso/discover", json={"email": "someone@elsewhere.test"})
    # By domain only: an invited and an unknown address get the same answer.
    assert (
        found.json()
        == unknown.json()
        == {"sso": {"mode": "optional", "startUrl": f"/api/v1/auth/sso/start?domain={DOMAIN}"}}
    )
    assert other.json() == {"sso": None}

    claims = idp.default_claims(world.email("a-faculty"), "subject-faculty")
    browser, response = await sso(world, idp, claims)
    assert signed_in(response), response.headers.get("location")
    me = await browser.get("/v1/auth/me")
    assert me.json()["email"] == world.email("a-faculty")
    rows = await owner_rows(
        "SELECT u.sso_subject, u.status, s.method, s.expires_at - s.created_at FROM users u "
        "JOIN user_sessions s ON s.user_id = u.id WHERE u.id = :u ORDER BY s.created_at DESC LIMIT 1",
        u=world.users["a-faculty"],
    )
    subject, status, method, _ = rows[0]
    assert subject == "sub:subject-faculty" and status == "active" and method == "sso"
    expires = await owner_rows(
        "SELECT expires_at FROM user_sessions WHERE user_id = :u AND method = 'sso'", u=world.users["a-faculty"]
    )
    assert expires[0][0] == world.clock.current + timedelta(hours=8)  # SSO_SESSION_MAX_HOURS, not 12
    assert (
        '"method": "sso"'
        in (
            await owner_rows(
                "SELECT details::text FROM audit_log WHERE action = 'signedIn' AND actor_id = :u",
                u=world.users["a-faculty"],
            )
        )[-1][0]
    )
    # The PKCE verifier went to the token endpoint, with the secret; the code is single use at the provider.
    assert idp.token_requests[-1]["code_verifier"] and idp.token_requests[-1]["client_secret"] == idp.client_secret

    # The idle limit still applies; the absolute limit is 8 hours however active the session is.
    for _ in range(9):
        world.clock.advance(minutes=55)
        response = await browser.get("/v1/auth/me")
        if world.clock.current >= expires[0][0]:
            assert response.status_code == 401
            break
        assert response.status_code == 200
    else:
        raise AssertionError("the SSO session outlived 8 hours")
    await browser.aclose()

    # Later: the provider sends another person's address for this subject. The link decides, never the email.
    changed = idp.default_claims(world.email("a-coordinator"), "subject-faculty")
    browser, response = await sso(world, idp, changed)
    assert signed_in(response)
    assert (await browser.get("/v1/auth/me")).json()["email"] == world.email("a-faculty")
    assert any('"linked_subject"' in row for row in await audit(world, "ssoEmailMismatch"))
    await browser.aclose()


@needs_database
async def test_unverified_email_never_links_and_an_attacker_cannot_take_over(world: World, idp: FakeIdp) -> None:
    await configure(world, idp)
    victim = world.email("a-coordinator")
    for claims in (
        idp.default_claims(victim, "attacker-1", email_verified=False),
        idp.default_claims(victim, "attacker-2", email_verified=None),  # claim missing
        idp.default_claims(victim, "attacker-3", email_verified="yes"),
    ):
        _, response = await sso(world, idp, claims)
        assert refused(response) == "unverified"  # the refusal page says why
    assert (await owner_rows("SELECT sso_subject FROM users WHERE id = :u", u=world.users["a-coordinator"]))[0][
        0
    ] is None
    assert '"unverified"' in (await audit(world, "ssoSignInRefused"))[-1]

    # The victim links their own account; then an attacker's provider account carrying the same verified address
    # (a misconfigured provider) is refused, and audited without any address.
    _, response = await sso(world, idp, idp.default_claims(victim, "victim"))
    assert signed_in(response)
    _, response = await sso(world, idp, idp.default_claims(victim, "attacker-4"))
    assert refused(response) == "generic"
    assert (await owner_rows("SELECT sso_subject FROM users WHERE id = :u", u=world.users["a-coordinator"]))[0][
        0
    ] == "sub:victim"
    assert any('"linked_elsewhere"' in row for row in await audit(world, "ssoEmailMismatch"))
    for row in await audit(world, "ssoEmailMismatch") + await audit(world, "ssoSignInRefused"):
        assert victim not in row and "attacker" not in row

    # Uninvited, another university's person, a domain not allowed, a suspended person: one generic refusal.
    for email in (
        f"nobody-{world.suffix}@{DOMAIN}",
        world.email("b-faculty"),
        "x@elsewhere.test",
        world.email("a-suspended"),
    ):
        _, response = await sso(world, idp, idp.default_claims(email, f"s-{email}"))
        assert refused(response) == "generic", email
    reasons = "".join(await audit(world, "ssoSignInRefused"))
    assert all(f'"{reason}"' in reasons for reason in ("no_invitation", "domain", "not_allowed"))


@needs_database
async def test_entra_and_google_rules(world: World) -> None:
    entra = use(FakeIdp(kind="entra", clock=world.clock))
    signed_in_console = await configure(world, entra)
    email = world.email("a-coordinator")
    # Entra's email counts as verified only with the optional claim xms_edov.
    _, response = await sso(world, entra, entra.default_claims(email, "oid-1", xms_edov=None))
    assert refused(response) == "unverified"
    entra.forge = lambda h, c: (h, {**c, "tid": "99999999-2222-4333-8444-555555555555"}, "rs256")
    _, response = await sso(world, entra, entra.default_claims(email, "oid-1"))
    assert refused(response) == "generic"
    entra.forge = lambda h, c: (h, {**c, "iss": "https://login.microsoftonline.com/common/v2.0"}, "rs256")
    _, response = await sso(world, entra, entra.default_claims(email, "oid-1"))
    assert refused(response) == "generic"
    entra.forge = lambda h, c: (h, {**c, "iss": "https://login.microsoftonline.com/organizations/v2.0"}, "rs256")
    _, response = await sso(world, entra, entra.default_claims(email, "oid-1"))
    assert refused(response) == "generic"
    browser, response = await sso(world, entra, entra.default_claims(email, "oid-1"))
    assert signed_in(response)
    assert (await owner_rows("SELECT sso_subject FROM users WHERE id = :u", u=world.users["a-coordinator"]))[0][
        0
    ] == "oid:oid-1"
    reasons = "".join(await audit(world, "ssoSignInRefused"))
    assert '"token_tenant"' in reasons and '"token_issuer"' in reasons
    await browser.aclose()
    await owner_exec("DELETE FROM sso_configs WHERE university_id = :u", u=world.universities["a"])
    await owner_exec("DELETE FROM sso_domains WHERE university_id = :u", u=world.universities["a"])

    google = use(FakeIdp(kind="google", clock=world.clock))
    await configure(world, google, signed_in_console=signed_in_console)
    async with world.client() as browser:
        start = await browser.get("/v1/auth/sso/start", params={"domain": DOMAIN})
    assert parse_qs(urlsplit(start.headers["location"]).query)["hd"] == [DOMAIN]
    google.forge = lambda h, c: (h, {**c, "hd": "gmail.com"}, "rs256")
    _, response = await sso(world, google, google.default_claims(world.email("a-admin"), "g-1"))
    assert refused(response) == "generic"
    _, response = await sso(world, google, google.default_claims(world.email("a-admin"), "g-1"))
    assert signed_in(response)
    outbound.set_transport_for_tests(None)
    await signed_in_console[0].aclose()


@needs_database
async def test_every_id_token_check(world: World, idp: FakeIdp) -> None:
    await configure(world, idp)
    email = world.email("a-coordinator")
    now = int(world.clock.current.timestamp())
    cases: dict[str, Any] = {
        "token_signature": lambda h, c: (h, c, "other-key"),
        "token_algorithm": lambda h, c: ({**h, "alg": "none"}, c, "none"),
        "token_algorithm ": lambda h, c: ({**h, "alg": "HS256"}, c, "hs256"),
        "token_issuer": lambda h, c: (h, {**c, "iss": "https://evil.example.test"}, "rs256"),
        "token_audience": lambda h, c: (h, {**c, "aud": "someone-else"}, "rs256"),
        "token_authorized_party": lambda h, c: (h, {**c, "aud": [c["aud"], "other"], "azp": "other"}, "rs256"),
        "token_expired": lambda h, c: (h, {**c, "exp": now - 300}, "rs256"),
        "token_not_yet_valid": lambda h, c: (h, {**c, "iat": now + 3600}, "rs256"),
        "token_not_yet_valid ": lambda h, c: (h, {**c, "nbf": now + 3600}, "rs256"),
        "token_nonce": lambda h, c: (h, {**c, "nonce": "replayed-nonce"}, "rs256"),
        "token_nonce ": lambda h, c: (h, {**c, "nonce": None}, "rs256"),
        "token_key": lambda h, c: ({**h, "kid": "unknown-key"}, c, "rs256"),
        "token_subject": lambda h, c: (h, {**c, "sub": None}, "rs256"),
    }
    for reason, forge in cases.items():
        idp.forge = forge
        _, response = await sso(world, idp, idp.default_claims(email, "subject"))
        assert refused(response) == "generic", reason
        assert f'"{reason.strip()}"' in (await audit(world, "ssoSignInRefused"))[-1], reason
    assert await owner_rows("SELECT 1 FROM user_sessions WHERE user_id = :u", u=world.users["a-coordinator"]) == []
    # An unknown key id fetched the keys again only once a minute, not on every token.
    fetches = idp.jwks_fetches
    idp.forge = lambda h, c: ({**h, "kid": "still-unknown"}, c, "rs256")
    _, response = await sso(world, idp, idp.default_claims(email, "subject"))
    assert refused(response) == "generic" and idp.jwks_fetches == fetches
    _, response = await sso(world, idp, idp.default_claims(email, "subject"))
    assert signed_in(response)


@needs_database
async def test_state_browser_binding_pkce_and_replay(world: World, idp: FakeIdp) -> None:
    await configure(world, idp)
    claims = idp.default_claims(world.email("a-coordinator"), "subject")
    browser = world.client()
    start = await browser.get("/v1/auth/sso/start", params={"domain": DOMAIN})
    query = parse_qs(urlsplit(start.headers["location"]).query)
    state, code = query["state"][0], idp.authorize(start.headers["location"], claims)
    assert query["nonce"][0] != state and len(query["code_challenge"][0]) == 43

    # The callback from another browser (no binding cookie) is refused, and the state is then used up.
    async with world.client() as stranger:
        assert refused(await stranger.get("/v1/auth/sso/callback", params={"code": code, "state": state})) == "expired"
    assert refused(await browser.get("/v1/auth/sso/callback", params={"code": code, "state": state})) == "expired"

    # A good sign-in; replaying its callback (state and code) is refused.
    start = await browser.get("/v1/auth/sso/start", params={"domain": DOMAIN})
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    code = idp.authorize(start.headers["location"], claims)
    assert signed_in(await browser.get("/v1/auth/sso/callback", params={"code": code, "state": state}))
    assert refused(await browser.get("/v1/auth/sso/callback", params={"code": code, "state": state})) == "expired"

    # A code without the right verifier is refused by the provider (PKCE), and so the sign-in fails.
    start = await browser.get("/v1/auth/sso/start", params={"domain": DOMAIN})
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    code = idp.authorize(start.headers["location"], claims)
    idp.codes[code].challenge = "not-the-challenge"
    assert refused(await browser.get("/v1/auth/sso/callback", params={"code": code, "state": state})) == "generic"
    assert '"token_provider_refused"' in (await audit(world, "ssoSignInRefused"))[-1]

    # A started sign-in lasts 10 minutes; an error from the provider is refused; a forged state is refused.
    start = await browser.get("/v1/auth/sso/start", params={"domain": DOMAIN})
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    code = idp.authorize(start.headers["location"], claims)
    world.clock.advance(minutes=11)
    assert refused(await browser.get("/v1/auth/sso/callback", params={"code": code, "state": state})) == "expired"
    start = await browser.get("/v1/auth/sso/start", params={"domain": DOMAIN})
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    assert (
        refused(await browser.get("/v1/auth/sso/callback", params={"error": "access_denied", "state": state}))
        == "generic"
    )
    assert refused(await browser.get("/v1/auth/sso/callback", params={"code": "x", "state": "forged"})) == "expired"
    # Unknown domains never start anything.
    assert refused(await browser.get("/v1/auth/sso/start", params={"domain": "elsewhere.test"})) == "unavailable"
    await browser.aclose()


# --- Modes, lock-out protection, plan ---


@needs_database
async def test_required_mode_keeps_break_glass_links_and_needs_a_success_first(world: World, idp: FakeIdp) -> None:
    client, headers = await configure(world, idp, mode="optional")
    path = f"/v1/platform/universities/{world.universities['a']}/sso/mode"
    refused_mode = await client.put(path, json={"mode": "required"}, headers=headers)
    assert refused_mode.status_code == 409 and refused_mode.json() == {"error": "sso_not_proven"}
    _, response = await sso(world, idp, idp.default_claims(world.email("a-coordinator"), "s-1"))
    assert signed_in(response)
    assert (await client.put(path, json={"mode": "required"}, headers=headers)).status_code == 200

    await owner_exec(
        "INSERT INTO users (university_id, email, name, role, status, access_expires_at) "
        "VALUES (:u, :e, 'Reviewer', 'externalReviewer', 'active', now() + interval '10 days')",
        u=world.universities["a"],
        e=world.email("a-reviewer"),
    )
    answers = {}
    async with world.client() as public:
        for key in ("a-coordinator", "a-faculty", "a-admin", "a-reviewer"):
            before = len(world.notifier.messages)
            response = await public.post("/v1/auth/link", json={"email": world.email(key)})
            answers[key] = (response.status_code, response.text, len(world.notifier.messages) > before)
        discovered = await public.post("/v1/auth/sso/discover", json={"email": world.email("a-coordinator")})
    # The same answer for everyone; links only for QA Director, University Admin and External Reviewer.
    assert len({(status, body) for status, body, _ in answers.values()}) == 1
    assert {key: sent for key, (_, _, sent) in answers.items()} == {
        "a-coordinator": False,
        "a-faculty": False,
        "a-admin": True,
        "a-reviewer": True,
    }
    assert discovered.json()["sso"]["mode"] == "required"

    # The Super Admin can switch it off at any time: links work again for everyone.
    assert (await client.put(path, json={"mode": "off"}, headers=headers)).status_code == 200
    async with world.client() as public:
        before = len(world.notifier.messages)
        await public.post("/v1/auth/link", json={"email": world.email("a-coordinator")})
        assert len(world.notifier.messages) == before + 1
        assert (await public.post("/v1/auth/sso/discover", json={"email": world.email("a-coordinator")})).json() == {
            "sso": None
        }
    assert any('"to": "required"' in row for row in await audit(world, "ssoModeChanged"))

    # Leaving Enterprise stops SSO at once and the link comes back; it cannot be switched on again.
    assert (await client.put(path, json={"mode": "required"}, headers=headers)).status_code == 200
    await world.set_plan("a", "pro")
    async with world.client() as public:
        assert (await public.post("/v1/auth/sso/discover", json={"email": world.email("a-coordinator")})).json() == {
            "sso": None
        }
        assert refused(await public.get("/v1/auth/sso/start", params={"domain": DOMAIN})) == "unavailable"
        before = len(world.notifier.messages)
        await public.post("/v1/auth/link", json={"email": world.email("a-coordinator")})
        assert len(world.notifier.messages) == before + 1
    await client.put(path, json={"mode": "off"}, headers=headers)
    blocked = await client.put(path, json={"mode": "optional"}, headers=headers)
    assert blocked.status_code == 402 and blocked.json() == {"error": "plan_required"}
    await world.set_plan("a", "enterprise")
    await client.aclose()


@needs_database
async def test_clearing_a_link_is_audited_emailed_and_changes_nothing_else(world: World, idp: FakeIdp) -> None:
    client, headers = await configure(world, idp, mode="optional")
    _, response = await sso(world, idp, idp.default_claims(world.email("a-coordinator"), "s-old"))
    assert signed_in(response)
    await client.put(
        f"/v1/platform/universities/{world.universities['a']}/sso/mode", json={"mode": "required"}, headers=headers
    )
    path = f"/v1/users/{world.users['a-coordinator']}/sso-link"
    async with world.client() as other:
        csrf = await world.sign_in(other, "b-admin")
        assert (await other.delete(path, headers={"x-csrf-token": csrf})).status_code == 404  # another university
    async with world.client() as admin:
        csrf = await world.sign_in(admin, "a-admin")
        users = (await admin.get("/v1/users")).json()
        assert next(u for u in users if u["id"] == str(world.users["a-coordinator"]))["ssoLinked"] is True
        cleared = await admin.delete(path, headers={"x-csrf-token": csrf})
        assert cleared.status_code == 200 and cleared.json()["ssoLinked"] is False
        assert cleared.json()["role"] == "programCoordinator"
        again = await admin.delete(path, headers={"x-csrf-token": csrf})
        assert again.status_code == 409 and again.json() == {"error": "sso_not_linked"}
    mail = [m for m in world.notifier.messages if m.kind == "sso_link_cleared"]
    assert mail and mail[-1].to == world.email("a-coordinator")
    rows = await owner_rows(
        "SELECT u.role, c.mode FROM users u JOIN sso_configs c ON c.university_id = u.university_id WHERE u.id = :u",
        u=world.users["a-coordinator"],
    )
    assert rows == [("programCoordinator", "required")]  # neither the role nor the mode moved
    assert await audit(world, "ssoLinkCleared")
    async with world.client() as break_glass:
        assert await world.sign_in(break_glass, "a-admin")  # administrators keep the link under required
    # The next SSO sign-in links again, and again only with a verified email.
    _, response = await sso(world, idp, idp.default_claims(world.email("a-coordinator"), "s-new", email_verified=False))
    assert refused(response) == "unverified"
    _, response = await sso(world, idp, idp.default_claims(world.email("a-coordinator"), "s-new"))
    assert signed_in(response)
    assert (await owner_rows("SELECT sso_subject FROM users WHERE id = :u", u=world.users["a-coordinator"]))[0][
        0
    ] == "sub:s-new"
    async with world.client() as faculty:
        csrf = await world.sign_in(faculty, "a-admin")
        await owner_exec("UPDATE users SET role = 'faculty' WHERE id = :u", u=world.users["a-admin"])
        assert (await faculty.delete(path, headers={"x-csrf-token": csrf})).status_code == 403
        await owner_exec("UPDATE users SET role = 'qaDirector' WHERE id = :u", u=world.users["a-admin"])
    await client.aclose()


@needs_database
async def test_secret_expiry_reminders_once_per_threshold(world: World, idp: FakeIdp) -> None:
    from app.db.session import platform_session
    from app.services import sso as sso_service

    await configure(world, idp, mode="off")
    await owner_exec(
        "UPDATE sso_configs SET secret_expires_on = :d WHERE university_id = :u",
        d=world.clock.current.date() + timedelta(days=25),
        u=world.universities["a"],
    )
    today = world.clock.current.date()

    async def due(day: Any) -> list[str]:
        async with platform_session() as session:
            return [r.university for r in await sso_service.due_secret_reminders(session, day)]

    assert "University A" in await due(today)
    assert "University A" not in await due(today)  # once for the 30-day threshold
    assert "University A" in await due(today + timedelta(days=20))  # then once for 7 days
    assert "University A" not in await due(today + timedelta(days=21))


# --- The outbound guard ---


def test_only_globally_routable_addresses() -> None:
    for blocked in (
        "127.0.0.1",
        "10.1.2.3",
        "172.16.0.1",
        "192.168.1.1",
        "169.254.169.254",
        "100.64.0.1",
        "0.0.0.0",  # noqa: S104 - a value under test, nothing binds to it
        "224.0.0.1",
        "::1",
        "fe80::1",
        "fc00::1",
        "::ffff:127.0.0.1",
        "::ffff:10.0.0.1",
        "not-an-address",
    ):
        assert not address_allowed(blocked), blocked
    for allowed in ("20.190.160.1", "142.250.180.14", "2606:4700::1111"):
        assert address_allowed(allowed), allowed


async def test_the_backend_refuses_private_addresses_after_resolving() -> None:
    backend = GuardedBackend()
    for host in ("localhost", "127.0.0.1", "169.254.169.254", "10.0.0.1", "::1"):
        with pytest.raises(outbound.BlockedAddress):
            await backend.connect_tcp(host, 443, timeout=1)
    # And through a real request, with no injected transport: refused before any connection.
    outbound.set_transport_for_tests(None)
    with pytest.raises(OutboundRefused) as error:
        await fetch_json(
            "GET", "https://localhost/.well-known/openid-configuration", frozenset({"localhost"}), get_settings()
        )
    assert error.value.code == "address_not_allowed"


def test_urls_https_allowed_hosts_and_port() -> None:
    settings = get_settings()
    allowed = frozenset({"idp.example.test"})
    for url, code in [
        ("http://idp.example.test/x", "url_not_https"),
        ("https://user:pw@idp.example.test/x", "url_not_https"),
        ("https://other.example.test/x", "host_not_allowed"),
        ("https://idp.example.test:8443/x", "port_not_allowed"),
        ("https://idp.example.test:bad/x", "url_invalid"),
    ]:
        with pytest.raises(OutboundRefused) as error:
            check_url(url, allowed, settings)
        assert error.value.code == code, url
    assert check_url("https://idp.example.test:443/x", allowed, settings) == "idp.example.test"
    # The Dex exception exists only on a local site with the outbox, never on a real one.
    local = settings.model_copy(
        update={"public_url": "https://eqms.localhost", "notifier": "outbox", "sso_test_hosts": "idp.localhost"}
    )
    real = local.model_copy(update={"public_url": "https://eqms.example.edu", "notifier": "smtp"})
    assert local.sso_test_hosts_enabled == {"idp.localhost"} and real.sso_test_hosts_enabled == frozenset()
    assert "SSO_TEST_HOSTS must be empty" in real.model_copy(update={"real_data_allowed": True}).real_data_problems()


async def test_no_redirects_and_the_size_and_time_limits() -> None:
    settings = get_settings()
    allowed = frozenset({"idp.example.test"})

    async def chunks() -> AsyncIterator[bytes]:
        for _ in range(12):
            yield b" " * 100_000

    async def slow(_: httpx.Request) -> httpx.Response:
        await asyncio.sleep(2)
        return httpx.Response(200, json={})

    answers: dict[str, Any] = {
        "redirect_refused": lambda _: httpx.Response(302, headers={"location": "https://169.254.169.254/"}),
        "response_too_large": lambda _: httpx.Response(200, content=b" " * 1_100_000),
        "response_too_large ": lambda _: httpx.Response(200, content=chunks()),
        "not_json": lambda _: httpx.Response(200, content=b"<html>"),
    }
    try:
        for code, handler in answers.items():
            outbound.set_transport_for_tests(httpx.MockTransport(handler))
            with pytest.raises(OutboundRefused) as error:
                await fetch_json("GET", "https://idp.example.test/x", allowed, settings)
            assert error.value.code == code.strip(), code
        outbound.set_transport_for_tests(httpx.MockTransport(slow))
        with pytest.raises(OutboundRefused) as error:
            await fetch_json("GET", "https://idp.example.test/x", allowed, settings, time_limit=0.2)
        assert error.value.code == "timeout"
        assert outbound.TIME_LIMIT == 10.0 and outbound.MAX_BYTES == 1_000_000
    finally:
        outbound.set_transport_for_tests(None)
