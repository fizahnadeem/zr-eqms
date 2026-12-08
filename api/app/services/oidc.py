"""OpenID Connect for single sign-on (AUTH-3): issuers, discovery, signing keys, the code exchange and every ID
token check. Generic OIDC with exact issuer matching; documented and tested for Microsoft Entra ID and Google.

* Entra: only the tenant's own issuer ``https://login.microsoftonline.com/<tenant id>/v2.0``. The shared issuers
  (``common``, ``organizations``, ``consumers``) are refused when saving and in tokens, and ``tid`` must match.
* Google: the fixed issuer ``https://accounts.google.com``; ``hd`` must be the Workspace domain.
* Other OIDC (the local Dex test provider, or a customer's own after a real-provider test): an https issuer whose
  endpoints all stay on the issuer's host.

ID tokens: RS256 only (``none``, HS256 and everything else refused), signed by a key from the frozen JWKS URL, the
exact issuer, audience and authorized party, expiry, not-before and issued-at with 2 minutes of skew, and the nonce
of the sign-in that started it. Errors carry a short reason only, never a token or a claim.
"""

import base64
import binascii
import json
import re
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from urllib.parse import urlencode, urlsplit

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from app.core.config import Settings
from app.core.outbound import OutboundRefused, fetch_json
from app.core.security import normalize_email, same_secret, token_hash

ENTRA_HOST = "login.microsoftonline.com"
ENTRA_SHARED_TENANTS = frozenset({"common", "organizations", "consumers"})
GOOGLE_ISSUER = "https://accounts.google.com"
GOOGLE_HOSTS = frozenset(
    {"accounts.google.com", "oauth2.googleapis.com", "www.googleapis.com", "openidconnect.googleapis.com"}
)
TENANT_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
SKEW_SECONDS = 120
JWKS_REFETCH_SECONDS = 60
SCOPES = "openid email profile"


class ConfigInvalid(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class TokenInvalid(Exception):
    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class Endpoints:
    authorization: str
    token: str
    jwks: str

    def as_json(self) -> dict[str, str]:
        return {"authorization": self.authorization, "token": self.token, "jwks": self.jwks}

    @classmethod
    def from_json(cls, data: dict[str, Any]) -> "Endpoints":
        return cls(str(data["authorization"]), str(data["token"]), str(data["jwks"]))

    @property
    def hosts(self) -> frozenset[str]:
        return frozenset((urlsplit(url).hostname or "").lower() for url in (self.authorization, self.token, self.jwks))


@dataclass(frozen=True)
class Provider:
    """What a token is checked against: one university's saved set-up."""

    kind: str  # entra, google, oidc
    issuer: str
    client_id: str
    tenant: str | None
    hosted_domain: str | None
    endpoints: Endpoints


def host_of(url: str) -> str:
    return (urlsplit(url).hostname or "").lower()


def issuer_for(kind: str, tenant: str | None, issuer: str | None) -> str:
    """The exact issuer a saved set-up must match. Refuses Entra's shared issuers in every form."""
    if kind == "entra":
        value = (tenant or "").strip().lower()
        if value in ENTRA_SHARED_TENANTS or not TENANT_RE.match(value):
            raise ConfigInvalid("sso_tenant_invalid")
        return f"https://{ENTRA_HOST}/{value}/v2.0"
    if kind == "google":
        return GOOGLE_ISSUER
    raw = (issuer or "").strip().rstrip("/")
    try:
        parts = urlsplit(raw)
        parts.port  # noqa: B018 - raises on a bad port
    except ValueError:
        raise ConfigInvalid("sso_issuer_invalid") from None
    if parts.scheme != "https" or not parts.hostname or parts.query or parts.fragment or parts.username:
        raise ConfigInvalid("sso_issuer_invalid")
    segments = {segment.lower() for segment in parts.path.split("/")}
    if parts.hostname.lower() == ENTRA_HOST or segments & ENTRA_SHARED_TENANTS:
        # Entra goes through the Entra provider, with an exact tenant; never a typed shared issuer.
        raise ConfigInvalid("sso_issuer_shared")
    return raw


def _hosts_allowed(kind: str, issuer: str, endpoints: Endpoints) -> bool:
    if kind == "entra":
        return endpoints.hosts == {ENTRA_HOST}
    if kind == "google":
        return endpoints.hosts <= GOOGLE_HOSTS
    return endpoints.hosts == {host_of(issuer)}


async def discover(kind: str, issuer: str, settings: Settings) -> Endpoints:
    """The issuer's discovery document, checked: same issuer, https endpoints on permitted hosts."""
    try:
        status, document = await fetch_json(
            "GET", f"{issuer}/.well-known/openid-configuration", frozenset({host_of(issuer)}), settings
        )
    except OutboundRefused as refused:
        raise ConfigInvalid(f"sso_discovery_{refused.code}") from None
    if status != 200:
        raise ConfigInvalid("sso_discovery_failed")
    if document.get("issuer") != issuer:
        raise ConfigInvalid("sso_issuer_mismatch")
    try:
        endpoints = Endpoints(
            str(document["authorization_endpoint"]), str(document["token_endpoint"]), str(document["jwks_uri"])
        )
    except KeyError:
        raise ConfigInvalid("sso_discovery_incomplete") from None
    if not all(url.startswith("https://") for url in endpoints.as_json().values()):
        raise ConfigInvalid("sso_endpoint_not_https")
    if not _hosts_allowed(kind, issuer, endpoints):
        raise ConfigInvalid("sso_endpoint_host")
    algorithms = document.get("id_token_signing_alg_values_supported")
    if isinstance(algorithms, list) and "RS256" not in algorithms:
        raise ConfigInvalid("sso_algorithm_unsupported")
    return endpoints


def authorization_url(provider: Provider, redirect_uri: str, state: str, nonce: str, challenge: str) -> str:
    query = {
        "response_type": "code",
        "client_id": provider.client_id,
        "redirect_uri": redirect_uri,
        "scope": SCOPES,
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    if provider.kind == "google" and provider.hosted_domain:
        query["hd"] = provider.hosted_domain
    return f"{provider.endpoints.authorization}?{urlencode(query)}"


async def exchange_code(
    provider: Provider, client_secret: str, code: str, verifier: str, redirect_uri: str, settings: Settings
) -> str:
    """The ID token for an authorization code. The code is worthless without the verifier and the secret."""
    if not code or len(code) > 4096:
        raise TokenInvalid("code")
    try:
        status, body = await fetch_json(
            "POST",
            provider.endpoints.token,
            provider.endpoints.hosts,
            settings,
            form={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
                "code_verifier": verifier,
                "client_id": provider.client_id,
                "client_secret": client_secret,
            },
        )
    except OutboundRefused as refused:
        raise TokenInvalid(f"provider_{refused.code}") from None
    token = body.get("id_token")
    if status != 200 or not isinstance(token, str):
        raise TokenInvalid("provider_refused")
    return token


# --- Signing keys, cached per JWKS URL: refetched once on an unknown key id, at most once a minute ---

_jwks_cache: dict[str, tuple[float, dict[str, rsa.RSAPublicKey]]] = {}


def clear_key_cache() -> None:
    _jwks_cache.clear()


def _b64url(segment: str) -> bytes:
    return base64.urlsafe_b64decode(segment + "=" * (-len(segment) % 4))


def _int(segment: str) -> int:
    return int.from_bytes(_b64url(segment), "big")


def _parse_jwks(document: dict[str, Any]) -> dict[str, rsa.RSAPublicKey]:
    keys: dict[str, rsa.RSAPublicKey] = {}
    for entry in document.get("keys", []) if isinstance(document.get("keys"), list) else []:
        if not isinstance(entry, dict) or entry.get("kty") != "RSA" or not isinstance(entry.get("kid"), str):
            continue
        if entry.get("use") not in (None, "sig") or entry.get("alg") not in (None, "RS256"):
            continue
        try:
            keys[entry["kid"]] = rsa.RSAPublicNumbers(_int(entry["e"]), _int(entry["n"])).public_key()
        except (KeyError, ValueError, TypeError, binascii.Error):
            continue
    return keys


async def _signing_key(provider: Provider, kid: str, settings: Settings) -> rsa.RSAPublicKey | None:
    url = provider.endpoints.jwks
    cached = _jwks_cache.get(url)
    if cached and kid in cached[1]:
        return cached[1][kid]
    if cached and time.monotonic() - cached[0] < JWKS_REFETCH_SECONDS:
        return None
    try:
        status, document = await fetch_json("GET", url, provider.endpoints.hosts, settings)
    except OutboundRefused:
        return None
    if status != 200:
        return None
    keys = _parse_jwks(document)
    _jwks_cache[url] = (time.monotonic(), keys)
    return keys.get(kid)


def _segment_json(segment: str) -> dict[str, Any]:
    try:
        value = json.loads(_b64url(segment))
    except (ValueError, binascii.Error):
        raise TokenInvalid("malformed") from None
    if not isinstance(value, dict):
        raise TokenInvalid("malformed")
    return value


def _number(claims: dict[str, Any], name: str, required: bool) -> float | None:
    value = claims.get(name)
    if value is None and not required:
        return None
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise TokenInvalid(name)
    return float(value)


async def validate_id_token(
    token: str, provider: Provider, nonce_hash: str, now: datetime, settings: Settings
) -> dict[str, Any]:
    parts = token.split(".") if isinstance(token, str) and len(token) < 16_384 else []
    if len(parts) != 3:
        raise TokenInvalid("malformed")
    header = _segment_json(parts[0])
    if header.get("alg") != "RS256":
        raise TokenInvalid("algorithm")
    kid = header.get("kid")
    if not isinstance(kid, str) or not kid:
        raise TokenInvalid("key")
    key = await _signing_key(provider, kid, settings)
    if key is None:
        raise TokenInvalid("key")
    try:
        key.verify(_b64url(parts[2]), f"{parts[0]}.{parts[1]}".encode("ascii"), padding.PKCS1v15(), hashes.SHA256())
    except (InvalidSignature, ValueError, binascii.Error):
        raise TokenInvalid("signature") from None
    claims = _segment_json(parts[1])
    if claims.get("iss") != provider.issuer:
        raise TokenInvalid("issuer")
    audience = claims.get("aud")
    audiences = audience if isinstance(audience, list) else [audience]
    if provider.client_id not in audiences:
        raise TokenInvalid("audience")
    azp = claims.get("azp")
    if (azp is not None or len(audiences) > 1) and azp != provider.client_id:
        raise TokenInvalid("authorized_party")
    moment = now.timestamp()
    expires = _number(claims, "exp", True)
    issued = _number(claims, "iat", True)
    not_before = _number(claims, "nbf", False)
    if expires is None or expires <= moment - SKEW_SECONDS:
        raise TokenInvalid("expired")
    if (
        issued is None
        or issued > moment + SKEW_SECONDS
        or (not_before is not None and not_before > moment + SKEW_SECONDS)
    ):
        raise TokenInvalid("not_yet_valid")
    nonce = claims.get("nonce")
    if not isinstance(nonce, str) or not same_secret(token_hash(nonce), nonce_hash):
        raise TokenInvalid("nonce")
    if provider.kind == "entra" and claims.get("tid") != provider.tenant:
        raise TokenInvalid("tenant")
    if provider.kind == "google" and claims.get("hd") != provider.hosted_domain:
        raise TokenInvalid("hosted_domain")
    subject = claims.get("sub")
    if not isinstance(subject, str) or not subject or len(subject) > 200:
        raise TokenInvalid("subject")
    return claims


def subject_of(claims: dict[str, Any], kind: str) -> str:
    """The stable id an account is linked to. Entra: the object id within the tenant (``oid``), else ``sub``."""
    if kind == "entra" and isinstance(claims.get("oid"), str) and claims["oid"]:
        return f"oid:{claims['oid']}"
    return f"sub:{claims['sub']}"


def verified_email(claims: dict[str, Any], kind: str) -> str | None:
    """The email, only if the provider says it is verified: ``email_verified`` true, or for Entra the optional
    claim ``xms_edov`` (the email domain's owner is verified). Anything else gives None."""
    email = claims.get("email")
    if not isinstance(email, str):
        return None
    verified = claims.get("email_verified") in (True, "true") or (
        kind == "entra" and claims.get("xms_edov") in (True, "true", 1, "1")
    )
    return normalize_email(email) if verified else None


def claimed_email(claims: dict[str, Any]) -> str | None:
    email = claims.get("email")
    return normalize_email(email) if isinstance(email, str) else None
