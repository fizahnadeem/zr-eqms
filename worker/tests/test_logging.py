"""Security review M3 (rule 3.2.4): worker logs never carry tracebacks or exception text, which can quote SQL values
or document text, including asyncio's "Task exception was never retrieved"."""

import asyncio
import io
import json
import logging

from worker.log import configure_logging, loop_exception_handler

SECRET = "Key (email)=(secret.person@example.test) already exists"


def _capture() -> io.StringIO:
    configure_logging("INFO")
    stream = io.StringIO()
    logging.getLogger().handlers[0].setStream(stream)  # type: ignore[attr-defined]
    return stream


def test_exceptions_are_logged_by_type_only() -> None:
    stream = _capture()
    try:
        raise RuntimeError(SECRET)
    except RuntimeError:
        logging.getLogger("eqms.worker").exception("job_failed")
    out = stream.getvalue()
    assert "secret.person" not in out and "Traceback" not in out
    assert json.loads(out.strip().splitlines()[-1])["error_type"] == "RuntimeError"


async def test_unretrieved_task_exceptions_name_the_type_only() -> None:
    stream = _capture()
    loop = asyncio.get_running_loop()
    loop.set_exception_handler(loop_exception_handler)
    try:
        error = RuntimeError(SECRET)
        loop.call_exception_handler({"message": f"Task exception was never retrieved {error!r}", "exception": error})
    finally:
        loop.set_exception_handler(None)
    out = stream.getvalue()
    assert "secret.person" not in out
    assert json.loads(out.strip().splitlines()[-1]) | {"at": ""} == {
        "at": "",
        "level": "ERROR",
        "logger": "eqms.worker.asyncio",
        "event": "asyncio_error",
        "error_type": "RuntimeError",
    }
