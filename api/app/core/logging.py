"""JSON logs with method, path, status and timing only.

Never bodies, prompts, document text or personal data (rule 3.2.4).
"""

import asyncio
import json
import logging
import re
import time
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send

_STANDARD_ATTRS = set(logging.makeLogRecord({}).__dict__) | {"message", "asctime"}


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "at": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "event": record.getMessage(),
        }
        payload.update({key: value for key, value in record.__dict__.items() if key not in _STANDARD_ATTRS})
        return json.dumps(payload, default=str)


class NoTraceback(logging.Filter):
    """Drops tracebacks and exception text from every record: a traceback can quote SQL values, request data or
    document text (rule 3.2.4). The exception's type name is kept as error_type."""

    def filter(self, record: logging.LogRecord) -> bool:
        if record.exc_info and record.exc_info[0] is not None and not hasattr(record, "error_type"):
            setattr(record, "error_type", record.exc_info[0].__name__)  # noqa: B010
        record.exc_info, record.exc_text, record.stack_info = None, None, None
        return True


def loop_exception_handler(_: asyncio.AbstractEventLoop, context: dict[str, Any]) -> None:
    """Replaces asyncio's default handler (as in the worker), whose "Task exception was never retrieved" message
    includes the exception's repr, which can quote SQL values or request data. Only the type name is logged."""
    error = context.get("exception")
    logging.getLogger("eqms.api.asyncio").error(
        "asyncio_error", extra={"error_type": type(error).__name__ if error else "none"}
    )


def configure_logging(level: str) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    handler.addFilter(NoTraceback())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level)
    # Uvicorn's own handlers print tracebacks ("Exception in ASGI application"): its loggers go through ours instead.
    for name in ("uvicorn", "uvicorn.error", "uvicorn.asgi"):
        logger = logging.getLogger(name)
        logger.handlers = []
        logger.propagate = True
    # Uvicorn's access log includes query strings, which can carry tokens. Ours does not.
    logging.getLogger("uvicorn.access").disabled = True


# Paths that carry a bearer token in place of a session (public survey links): the token is never logged.
TOKEN_PATH = re.compile(r"^(/v1/public/surveys/)[^/]+")


def logged_path(path: str) -> str:
    return TOKEN_PATH.sub(lambda match: match.group(1) + "{token}", path)


class RequestLogMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.logger = logging.getLogger("eqms.api.request")

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        started = time.perf_counter()
        status = 500

        async def capture(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            await self.app(scope, receive, capture)
        finally:
            if scope["path"] != "/health":
                self.logger.info(
                    "request",
                    extra={
                        "method": scope["method"],
                        "path": logged_path(scope["path"]),
                        "status": status,
                        "duration_ms": round((time.perf_counter() - started) * 1000, 1),
                    },
                )
