"""One error shape for every response: {"error": "<code>"} plus "fields" for validation errors.

Matches the existing web route (docs/API_CONTRACT.md). Internal details never reach the client.
"""

import logging
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("eqms.api")


class ApiError(Exception):
    """Raise from routers and services for an expected failure with a stable error code."""

    def __init__(self, status_code: int, code: str, fields: list[str] | None = None) -> None:
        super().__init__(code)
        self.status_code = status_code
        self.code = code
        self.fields = fields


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
        return JSONResponse(error_body(exc.code, exc.fields), status_code=exc.status_code)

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
