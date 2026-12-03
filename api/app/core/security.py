"""Random tokens, hashing and email checks. Adapted from the recruitment-screening agent."""

import hashlib
import hmac
import re
import secrets

_EMAIL_RE = re.compile(r"^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$")


def new_token() -> str:
    """256 bits of randomness, URL-safe."""
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    """Tokens are stored only as hashes, so a leaked database cannot be used to sign in."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def same_secret(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def normalize_email(raw: str) -> str | None:
    email = raw.strip().lower()
    return email if len(email) <= 320 and _EMAIL_RE.match(email) else None


def email_ref(email: str) -> str:
    """A stable, non-reversible reference to an address, for rate limits and correlation without storing it."""
    return hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()[:16]
