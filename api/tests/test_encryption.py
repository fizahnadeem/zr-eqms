"""Secrets encrypted at rest (security review O-7): AES-GCM bound to purpose and row, key ids for rotation, the
operator's rotate and check commands (the restore test runs the check against the restored copy), and a plain or
unreadable authenticator key never signs anyone in."""

import base64
import os
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core import encryption, totp
from app.core.config import get_settings
from app.core.encryption import EncryptionKeyMissing, Keyring, SecretUnreadable, parse_key
from app.services import secrets as secrets_service
from tests.world import OWNER_URL, World, needs_database, world

__all__ = ["world"]


def new_key() -> bytes:
    return os.urandom(32)


def test_round_trip_and_binding() -> None:
    ring = Keyring(new_key())
    sealed = ring.encrypt("JBSWY3DPEHPK3PXP", "totp", "row-1")
    assert sealed.startswith(f"enc1:{ring.current_id}:") and "JBSWY3DPEHPK3PXP" not in sealed
    assert ring.decrypt(sealed, "totp", "row-1") == "JBSWY3DPEHPK3PXP"
    assert ring.encrypt("same", "totp", "row-1") != ring.encrypt("same", "totp", "row-1")  # fresh nonce each time
    # Moved to another row or purpose, tampered, plain, or under another key: unreadable, and the error says nothing.
    for value, purpose, row in [
        (sealed, "totp", "row-2"),
        (sealed, "sso", "row-1"),
        (sealed[:-2] + ("AA" if not sealed.endswith("AA") else "BB"), "totp", "row-1"),
        ("JBSWY3DPEHPK3PXP", "totp", "row-1"),
        ("enc1:deadbeef:AAAA:AAAA", "totp", "row-1"),
    ]:
        with pytest.raises(SecretUnreadable) as refused:
            ring.decrypt(value, purpose, row)
        assert "JBSWY3DPEHPK3PXP" not in str(refused.value)
    with pytest.raises(SecretUnreadable):
        Keyring(new_key()).decrypt(sealed, "totp", "row-1")


def test_rotation_reads_the_previous_key() -> None:
    old, new = new_key(), new_key()
    sealed = Keyring(old).encrypt("secret", "sso", "u1")
    rotating = Keyring(new, previous=old)
    assert rotating.decrypt(sealed, "sso", "u1") == "secret"
    assert rotating.needs_rotation(sealed)
    resealed = rotating.encrypt("secret", "sso", "u1")
    assert not rotating.needs_rotation(resealed)
    assert Keyring(new).decrypt(resealed, "sso", "u1") == "secret"


def test_keys_must_be_32_bytes_of_base64() -> None:
    assert len(parse_key(base64.b64encode(new_key()).decode())) == 32
    for bad in ["", "not base64!", base64.b64encode(b"short").decode()]:
        with pytest.raises(EncryptionKeyMissing):
            parse_key(bad)
    with pytest.raises(EncryptionKeyMissing):
        encryption.keyring(get_settings().model_copy(update={"secret_encryption_key": None}))


@needs_database
async def test_rotate_and_check_every_stored_secret(world: World) -> None:
    test_ring = encryption.keyring(get_settings())
    plain_id, sealed_id = uuid.uuid4(), uuid.uuid4()
    plain_key, sealed_key = totp.new_secret(), totp.new_secret()
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO platform_admins (id, email, name, totp_secret) VALUES (:i, :e, 'Plain', :s)"),
            {"i": plain_id, "e": f"plain-{world.suffix}@example.test", "s": plain_key},
        )
        await conn.execute(
            text("INSERT INTO platform_admins (id, email, name, totp_secret) VALUES (:i, :e, 'Sealed', :s)"),
            {
                "i": sealed_id,
                "e": f"sealed-{world.suffix}@example.test",
                "s": test_ring.encrypt(sealed_key, "totp", str(sealed_id)),
            },
        )

    async def stored(admin_id: uuid.UUID) -> str:
        async with engine.connect() as conn:
            value: str = (
                await conn.execute(text("SELECT totp_secret FROM platform_admins WHERE id = :i"), {"i": admin_id})
            ).scalar_one()
        return value

    new = Keyring(new_key(), previous=test_ring.current)
    try:
        async with AsyncSession(engine) as session:
            report = await secrets_service.check(session, test_ring)
        assert report.plain >= 1 and not report.ok  # a plain key fails the check (as after a careless restore)

        # encrypt-secrets / rotate with the same key: the plain value is encrypted, the sealed one left alone.
        async with AsyncSession(engine) as session, session.begin():
            report = await secrets_service.rotate(session, test_ring)
        assert report.unreadable == 0 and report.rewritten >= 1
        assert test_ring.decrypt(await stored(plain_id), "totp", str(plain_id)) == plain_key
        async with AsyncSession(engine) as session:
            assert (await secrets_service.check(session, test_ring)).ok

        # Rotation to a new key, reading old values with the previous key.
        async with AsyncSession(engine) as session, session.begin():
            report = await secrets_service.rotate(session, new)
        assert report.unreadable == 0 and report.rewritten == report.values
        only_new = Keyring(new.current)
        assert only_new.decrypt(await stored(sealed_id), "totp", str(sealed_id)) == sealed_key
        async with AsyncSession(engine) as session:
            assert (await secrets_service.check(session, only_new)).ok
            # The restore check with the wrong (old) key fails loudly.
            wrong = await secrets_service.check(session, test_ring)
        assert wrong.unreadable == wrong.values and not wrong.ok

        # Without the previous key, rotation refuses and writes nothing.
        async with AsyncSession(engine) as session, session.begin():
            refused = await secrets_service.rotate(session, Keyring(new_key()))
        assert refused.unreadable > 0 and refused.rewritten == 0
        assert only_new.decrypt(await stored(sealed_id), "totp", str(sealed_id)) == sealed_key
    finally:
        # Put every value back under the test key for the other tests.
        back = Keyring(test_ring.current, previous=new.current)
        async with AsyncSession(engine) as session, session.begin():
            await secrets_service.rotate(session, back)
            await session.execute(
                text("DELETE FROM platform_admins WHERE id IN (:a, :b)"), {"a": plain_id, "b": sealed_id}
            )
        await engine.dispose()


@needs_database
async def test_a_plain_authenticator_key_never_signs_in(world: World) -> None:
    email = f"plain-sa-{world.suffix}@example.test"
    key = totp.new_secret()
    engine = create_async_engine(OWNER_URL)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO platform_admins (email, name, totp_secret) VALUES (:e, 'Plain', :s)"),
            {"e": email, "s": key},
        )
    try:
        async with world.client() as client:
            assert (await client.post("/v1/platform/auth/link", json={"email": email})).status_code == 202
            token = world.last_token(email)
            code = totp.code_for(key, totp.step_at(world.clock.current))
            response = await client.post("/v1/platform/auth/verify", json={"token": token, "code": code})
            assert response.status_code == 400 and response.json() == {"error": "link_invalid"}
    finally:
        async with engine.begin() as conn:
            await conn.execute(text("DELETE FROM platform_admins WHERE email = :e"), {"e": email})
        await engine.dispose()
