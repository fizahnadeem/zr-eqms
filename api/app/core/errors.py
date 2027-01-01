"""One error shape for every response: {"error": "<code>"} plus "fields" for validation errors.

Matches the existing web route (docs/API_CONTRACT.md). Internal details never reach the client.
"""

import logging
import math
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("eqms.api")


class ApiError(Exception):
    """Raise from routers and services for an expected failure with a stable error code."""

    def __init__(
        self, status_code: int, code: str, fields: list[str] | None = None, retry_after: int | None = None
    ) -> None:
        super().__init__(code)
        self.status_code = status_code
        self.code = code
        self.fields = fields
        self.retry_after = retry_after  # seconds, sent as Retry-After (429)


def rate_limited(window_seconds: float) -> ApiError:
    """429 rate_limited with Retry-After: the limiter's window, the longest a caller may have to wait."""
    return ApiError(429, "rate_limited", retry_after=max(1, math.ceil(window_seconds)))


def error_body(code: str, fields: list[str] | None = None) -> dict[str, object]:
    body: dict[str, object] = {"error": code}
    if fields is not None:
        body["fields"] = fields
    return body


def _code_for_status(status_code: int) -> str:
    try:
        return HTTPStatus(status_code).phrase.lower().replace(" ", "_").replace("-", "_")
    except ValueError:
        return "error"


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def handle_api_error(_: Request, exc: ApiError) -> JSONResponse:
        headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after is not None else None
        return JSONResponse(error_body(exc.code, exc.fields), status_code=exc.status_code, headers=headers)

    @app.exception_handler(RequestValidationError)
    async def handle_validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Field paths only: input values are never echoed back or logged.
        fields = sorted({".".join(str(part) for part in error["loc"] if part != "body") for error in exc.errors()})
        return JSONResponse(error_body("invalid_request", fields), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def handle_http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse(error_body(_code_for_status(exc.status_code)), status_code=exc.status_code)

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception) -> JSONResponse:
        logger.error("unhandled_error", extra={"path": request.url.path, "error_type": type(exc).__name__})
        return JSONResponse(error_body("internal_error"), status_code=500)
