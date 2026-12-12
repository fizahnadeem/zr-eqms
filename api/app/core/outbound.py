"""Outbound HTTPS from the API to identity providers (AUTH-3) and a university's Moodle site, and nothing else.

Architecture 2.8: the API reaches out only for SMTP and, since single sign-on, for HTTPS to the identity provider
configured for a university (discovery, token and keys endpoints). Every call here:

* goes only to ``https`` URLs on hosts the caller allows (the issuer's host and the endpoint hosts frozen when the
  Super Admin saved the set-up), on port 443;
* resolves the host once, refuses any address that is not globally routable (private, loopback, link-local such
  as 169.254.169.254, CGNAT, multicast, reserved), and connects to the address it checked, so a DNS answer cannot
  change between the check and the connection; TLS still verifies the certificate for the host name;
* follows no redirects, reads at most MAX_BYTES and gives up after TIME_LIMIT seconds in total.

The only exception is the local Dex test stack (deploy/test/sso): SSO_TEST_HOSTS names hosts that may resolve to
private addresses, with SSO_TEST_CA_FILE as their CA, and Settings ignores both unless the site is *.localhost with
the email outbox (never a real site). Nothing here logs a URL's query, a body or a token.

Moodle (phase 11, slice 10): the only host allowed is the one the University Admin saved; calls are POSTs to its web
service endpoint with the token in the form body (never the URL), and may read up to MOODLE_MAX_BYTES, as a course's
grade items for every student run larger than an identity provider's answers.
"""

import asyncio
import ipaddress
import json
import socket
import ssl
from collections.abc import Iterable
from typing import Any
from urllib.parse import urlsplit

import httpcore
import httpx

from app.core.config import Settings

TIME_LIMIT = 10.0
MAX_BYTES = 1_000_000
MOODLE_MAX_BYTES = 8_000_000
HTTPS_PORT = 443


class OutboundRefused(Exception):
    """A call refused or failed. ``code`` is a short name safe to log; there is never a URL or a body in it."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class BlockedAddress(httpcore.ConnectError):
    pass


def address_allowed(raw: str) -> bool:
    """Only globally routable unicast addresses. IPv4 inside IPv6 (::ffff:10.0.0.1) is judged as IPv4."""
    try:
        address = ipaddress.ip_address(raw.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    return address.is_global and not address.is_multicast


class GuardedBackend(httpcore.AsyncNetworkBackend):
    """Resolves, checks every address, then connects to the checked one."""

    def __init__(self, private_hosts: frozenset[str] = frozenset()) -> None:
        self._inner = httpcore.AnyIOBackend()
        self._private_hosts = private_hosts

    async def connect_tcp(
        self,
        host: str,
        port: int,
        timeout: float | None = None,  # noqa: ASYNC109 - httpcore's interface
        local_address: str | None = None,
        socket_options: Iterable[Any] | None = None,
    ) -> httpcore.AsyncNetworkStream:
        loop = asyncio.get_running_loop()
        try:
            infos = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except OSError:
            raise httpcore.ConnectError("name_not_resolved") from None
        addresses = [str(info[4][0]) for info in infos]
        if not addresses:
            raise httpcore.ConnectError("name_not_resolved")
        if host.lower() not in self._private_hosts and not all(address_allowed(a) for a in addresses):
            raise BlockedAddress("address_not_allowed")
        return await self._inner.connect_tcp(addresses[0], port, timeout, local_address, socket_options)

    async def connect_unix_socket(
        self,
        path: str,
        timeout: float | None = None,  # noqa: ASYNC109 - httpcore's interface
        socket_options: Iterable[Any] | None = None,
    ) -> httpcore.AsyncNetworkStream:
        raise BlockedAddress("address_not_allowed")

    async def sleep(self, seconds: float) -> None:
        await self._inner.sleep(seconds)


def guarded_transport(settings: Settings) -> httpx.AsyncBaseTransport:
    context = ssl.create_default_context()
    test_hosts = settings.sso_test_hosts_enabled
    if test_hosts and settings.sso_test_ca_file is not None:
        context.load_verify_locations(cafile=str(settings.sso_test_ca_file))
    transport = httpx.AsyncHTTPTransport(verify=context, retries=0)
    # httpx builds its pool without a way to pass a network backend; httpcore is pinned with it (pyproject.toml).
    transport._pool = httpcore.AsyncConnectionPool(
        ssl_context=context, network_backend=GuardedBackend(test_hosts), retries=0
    )
    return transport


# Tests replace the transport with an in-process identity provider (tests/test_sso.py); never set in the app.
_transport_override: httpx.AsyncBaseTransport | None = None


def set_transport_for_tests(transport: httpx.AsyncBaseTransport | None) -> None:
    global _transport_override
    _transport_override = transport


def check_url(url: str, allowed_hosts: frozenset[str], settings: Settings) -> str:
    """The URL's host if it may be called: https, an allowed host, port 443 (or a Dex test host), no user info."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        raise OutboundRefused("url_invalid") from None
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or not host or parts.username or parts.password:
        raise OutboundRefused("url_not_https")
    if host not in allowed_hosts:
        raise OutboundRefused("host_not_allowed")
    if port not in (None, HTTPS_PORT) and host not in settings.sso_test_hosts_enabled:
        raise OutboundRefused("port_not_allowed")
    return host


async def fetch_json(
    method: str,
    url: str,
    allowed_hosts: frozenset[str],
    settings: Settings,
    *,
    form: dict[str, str] | None = None,
    time_limit: float = TIME_LIMIT,
) -> tuple[int, dict[str, Any]]:
    """One JSON request under every rule above. Returns the status and the JSON object."""
    status, parsed = await fetch_any_json(method, url, allowed_hosts, settings, form=form, time_limit=time_limit)
    if not isinstance(parsed, dict):
        raise OutboundRefused("not_json")
    return status, parsed


async def fetch_any_json(
    method: str,
    url: str,
    allowed_hosts: frozenset[str],
    settings: Settings,
    *,
    form: dict[str, str] | None = None,
    time_limit: float = TIME_LIMIT,
    max_bytes: int = MAX_BYTES,
) -> tuple[int, Any]:
    """As fetch_json, but the JSON may be any value (Moodle answers some calls with a list)."""
    check_url(url, allowed_hosts, settings)
    transport = _transport_override or guarded_transport(settings)
    try:
        async with (
            asyncio.timeout(time_limit),
            httpx.AsyncClient(transport=transport, timeout=httpx.Timeout(time_limit), follow_redirects=False) as client,
            client.stream(method, url, data=form, headers={"accept": "application/json"}) as response,
        ):
            if 300 <= response.status_code < 400:
                raise OutboundRefused("redirect_refused")
            declared = response.headers.get("content-length")
            if declared and declared.isdigit() and int(declared) > max_bytes:
                raise OutboundRefused("response_too_large")
            body = bytearray()
            async for chunk in response.aiter_bytes():
                body.extend(chunk)
                if len(body) > max_bytes:
                    raise OutboundRefused("response_too_large")
            status = response.status_code
    except (TimeoutError, httpx.TimeoutException):
        raise OutboundRefused("timeout") from None
    except BlockedAddress:
        raise OutboundRefused("address_not_allowed") from None
    except httpx.HTTPError as error:
        # httpx re-raises the backend's BlockedAddress as its own ConnectError, keeping the message.
        raise OutboundRefused("address_not_allowed" if "address_not_allowed" in str(error) else "unreachable") from None
    try:
        parsed = json.loads(body)
    except ValueError:
        raise OutboundRefused("not_json") from None
    return status, parsed
