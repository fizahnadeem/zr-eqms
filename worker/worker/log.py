"""JSON logs. Job ids, kinds and outcomes only: never prompts, responses or document text (rule 3.2.4)."""

import asyncio
import json
import logging
from typing import Any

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
    """Drops tracebacks and exception text from every record (rule 3.2.4); the type name is kept as error_type."""

    def filter(self, record: logging.LogRecord) -> bool:
        if record.exc_info and record.exc_info[0] is not None and not hasattr(record, "error_type"):
            setattr(record, "error_type", record.exc_info[0].__name__)  # noqa: B010
        record.exc_info, record.exc_text, record.stack_info = None, None, None
        return True


def loop_exception_handler(_: asyncio.AbstractEventLoop, context: dict[str, Any]) -> None:
    """Replaces asyncio's default handler, whose message ("Task exception was never retrieved") includes the
    exception's repr, which can quote SQL values or document text. Only the type name is logged."""
    error = context.get("exception")
    logging.getLogger("eqms.worker.asyncio").error(
        "asyncio_error", extra={"error_type": type(error).__name__ if error else "none"}
    )


def configure_logging(level: str) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    handler.addFilter(NoTraceback())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level)
    # psycopg's pool logs connection strings at debug level; keep it quiet.
    logging.getLogger("psycopg").setLevel(logging.WARNING)
