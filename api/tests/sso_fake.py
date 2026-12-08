"""An in-process OpenID Connect provider for the API tests (AUTH-3). It answers the API's outbound calls through
an injected httpx transport (app/core/outbound.py), so no network is used. It is deliberately strict where a real
provider is (PKCE, client secret, single-use codes) and lets a test forge every kind of bad ID token.

The stack check runs against Dex instead (deploy/test/sso), so the code is never only checked against itself."""

import base64
import hashlib
import json
import secrets
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
from cryptography.hazmat.primitives import hashes, hmac, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

ENTRA_TENANT = "11111111-2222-4333-8444-555555555555"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _uint(number: int) -> str:
    return b64url(number.to_bytes((number.bit_length() + 7) // 8, "big"))


@dataclass
class Pending:
    challenge: str
    nonce: str
    redirect_uri: str
    claims: dict[str, Any]
    used: bool = False


@dataclass
class FakeIdp:
    kind: str = "oidc"
    client_id: str = "eqms-test-client"
    client_secret: str = "fake-client-secret-value"
    clock: Callable[[], datetime] | None = None
    key: rsa.RSAPrivateKey = field(
        default_factory=lambda: rsa.generate_private_key(public_exponent=65537, key_size=2048)
    )
    kid: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    codes: dict[str, Pending] = field(default_factory=dict)
    jwks_fetches: int = 0
    token_requests: list[dict[str, str]] = field(default_factory=list)
    # Overrides for the discovery document (e.g. a different issuer, an endpoint on another host).
    discovery_overrides: dict[str, Any] = field(default_factory=dict)
    # Change the next ID token: a function from (header, claims) to (header, claims, signer name).
    forge: Callable[[dict[str, Any], dict[str, Any]], tuple[dict[str, Any], dict[str, Any], str]] | None = None

    @property
    def issuer(self) -> str:
        if self.kind == "entra":
            return f"https://login.microsoftonline.com/{ENTRA_TENANT}/v2.0"
        if self.kind == "google":
            return "https://accounts.google.com"
        return "https://idp.example.test"

    @property
    def endpoints(self) -> dict[str, str]:
        if self.kind == "entra":
            base = f"https://login.microsoftonline.com/{ENTRA_TENANT}"
            return {
                "authorization_endpoint": f"{base}/oauth2/v2.0/authorize",
                "token_endpoint": f"{base}/oauth2/v2.0/token",
                "jwks_uri": f"{base}/discovery/v2.0/keys",
            }
        if self.kind == "google":
            return {
                "authorization_endpoint": "https://accounts.google.com/o/oauth2/v2/auth",
                "token_endpoint": "https://oauth2.googleapis.com/token",
                "jwks_uri": "https://www.googleapis.com/oauth2/v3/certs",
            }
        return {
            "authorization_endpoint": "https://idp.example.test/auth",
            "token_endpoint": "https://idp.example.test/token",
            "jwks_uri": "https://idp.example.test/keys",
        }

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def now(self) -> float:
        return self.clock().timestamp() if self.clock else time.time()

    # --- What the browser would do at the provider ---

    def authorize(self, url: str, claims: dict[str, Any]) -> str:
        """Takes the API's redirect to the provider; returns the code the provider would send back."""
        query = {key: values[0] for key, values in parse_qs(urlsplit(url).query).items()}
        assert url.startswith(self.endpoints["authorization_endpoint"] + "?")
        assert query["response_type"] == "code" and query["client_id"] == self.client_id
        assert query["code_challenge_method"] == "S256" and "openid" in query["scope"].split()
        code = secrets.token_urlsafe(24)
        self.codes[code] = Pending(query["code_challenge"], query["nonce"], query["redirect_uri"], claims)
        return code

    def default_claims(self, email: str, subject: str, **extra: Any) -> dict[str, Any]:
        claims: dict[str, Any] = {"sub": subject, "email": email, "email_verified": True}
        if self.kind == "entra":
            claims = {
                "sub": f"pairwise-{subject}",
                "oid": subject,
                "tid": ENTRA_TENANT,
                "email": email,
                "xms_edov": True,
            }
        if self.kind == "google":
            claims["hd"] = email.rsplit("@", 1)[-1]
        claims.update(extra)
        return {key: value for key, value in claims.items() if value is not None}

    # --- Tokens ---

    def jwk(self) -> dict[str, str]:
        numbers = self.key.public_key().public_numbers()
        return {
            "kty": "RSA",
            "kid": self.kid,
            "use": "sig",
            "alg": "RS256",
            "n": _uint(numbers.n),
            "e": _uint(numbers.e),
        }

    def sign(self, header: dict[str, Any], claims: dict[str, Any], signer: str = "rs256") -> str:
        head = b64url(json.dumps(header).encode())
        body = b64url(json.dumps(claims).encode())
        data = f"{head}.{body}".encode()
        if signer == "none":
            return f"{head}.{body}."
        if signer == "hs256":
            # The classic confusion: HMAC keyed with the public key's PEM.
            pem = self.key.public_key().public_bytes(
                serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
            )
            mac = hmac.HMAC(pem, hashes.SHA256())
            mac.update(data)
            return f"{head}.{body}.{b64url(mac.finalize())}"
        key = self.key if signer == "rs256" else rsa.generate_private_key(public_exponent=65537, key_size=2048)
        return f"{head}.{body}.{b64url(key.sign(data, padding.PKCS1v15(), hashes.SHA256()))}"

    def id_token(self, pending: Pending) -> str:
        now = int(self.now())
        claims = {"iss": self.issuer, "aud": self.client_id, "iat": now, "exp": now + 600, "nonce": pending.nonce}
        claims.update(pending.claims)
        header = {"alg": "RS256", "kid": self.kid, "typ": "JWT"}
        signer = "rs256"
        if self.forge is not None:
            header, claims, signer = self.forge(header, claims)
            self.forge = None
        return self.sign(header, {key: value for key, value in claims.items() if value is not None}, signer)

    # --- The provider's endpoints, as the API calls them ---

    def handle(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == f"{self.issuer}/.well-known/openid-configuration":
            document = {
                "issuer": self.issuer,
                **self.endpoints,
                "response_types_supported": ["code"],
                "id_token_signing_alg_values_supported": ["RS256"],
                "code_challenge_methods_supported": ["S256"],
            }
            document.update(self.discovery_overrides)
            return httpx.Response(200, json=document)
        if url == self.endpoints["jwks_uri"]:
            self.jwks_fetches += 1
            return httpx.Response(200, json={"keys": [self.jwk()]})
        if url == self.endpoints["token_endpoint"] and request.method == "POST":
            form = {key: values[0] for key, values in parse_qs(request.content.decode()).items()}
            self.token_requests.append(form)
            pending = self.codes.get(form.get("code", ""))
            verifier = form.get("code_verifier", "")
            challenge = b64url(hashlib.sha256(verifier.encode()).digest())
            if (
                pending is None
                or pending.used
                or form.get("client_id") != self.client_id
                or form.get("client_secret") != self.client_secret
                or form.get("redirect_uri") != pending.redirect_uri
                or challenge != pending.challenge
            ):
                return httpx.Response(400, json={"error": "invalid_grant"})
            pending.used = True
            return httpx.Response(
                200, json={"access_token": "unused", "token_type": "Bearer", "id_token": self.id_token(pending)}
            )
        return httpx.Response(404, json={"error": "not_found"})
