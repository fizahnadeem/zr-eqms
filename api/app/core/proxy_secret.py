"""Rejects any request that did not come through the web container (architecture 2.4 step 2, rule 3.4)."""

import hmac

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.errors import error_body

PROXY_SECRET_HEADER = "x-proxy-secret"  # noqa: S105  (a header name, not a secret)
# Liveness probe for Docker. Reveals nothing and is never routed publicly.
EXEMPT_PATHS = frozenset({"/health"})


class ProxySecretMiddleware:
    def __init__(self, app: ASGIApp, secret: str) -> None:
        self.app = app
        self.secret = secret.encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] in EXEMPT_PATHS:
            await self.app(scope, receive, send)
            return

        supplied = dict(scope["headers"]).get(PROXY_SECRET_HEADER.encode(), b"")
        if hmac.compare_digest(supplied, self.secret):
            await self.app(scope, receive, send)
            return

        response = JSONResponse(error_body("proxy_secret_invalid"), status_code=401)
        await response(scope, receive, send)
