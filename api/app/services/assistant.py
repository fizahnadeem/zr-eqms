"""AI-4 assistant (phase 11): send a request to the worker over Postgres NOTIFY and wait for the answer.

Nothing is stored: NOTIFY payloads are not written to tables, and Postgres runs without statement logging
(deploy/vm/OPERATIONS.md). The worker records token counts only (llm_usage). See worker/worker/assistant.py for the
message format. The listening connection is opened per request as eqms_app and closed afterwards, so no pooled
connection is left listening.
"""

import asyncio
import json
import logging
import uuid
from typing import Any

import psycopg

from app.core.config import get_settings
from app.core.errors import ApiError
from app.schemas.assistant import AssistantReply

logger = logging.getLogger("eqms.api.assistant")

REQUEST_CHANNEL = "assistant_request"
TIMEOUT_SECONDS = 45.0
# Per person per hour (each call is a model call): generous for a working session, a brake on loops and scripts.
PER_HOUR = 30
# The worker's limits (worker/worker/assistant.py MAX_TEXT) and Postgres's: a NOTIFY payload must be under 8000 bytes.
MAX_TEXT = 4000
PAYLOAD_LIMIT = 8000


def _libpq(url: str) -> str:
    return url.replace("postgresql+psycopg://", "postgresql://", 1)


def request_payload(request_id: str, message: dict[str, Any]) -> str:
    """The NOTIFY payload, checked before it is sent: the worker refuses text over MAX_TEXT characters (and would
    never answer), and Postgres refuses a payload of PAYLOAD_LIMIT bytes or more. Either is 422 request_too_large.
    UTF-8 as is (ensure_ascii=False): Arabic escaped as \\uXXXX would take three times the room."""
    if len(str(message.get("text", "")).strip()) > MAX_TEXT:
        raise ApiError(422, "request_too_large", ["text"])
    payload = json.dumps({"id": request_id, **message}, ensure_ascii=False)
    if len(payload.encode()) >= PAYLOAD_LIMIT:
        raise ApiError(422, "request_too_large", ["text"])
    return payload


async def _exchange(message: dict[str, Any]) -> dict[str, Any]:
    request_id = uuid.uuid4().hex
    payload = request_payload(request_id, message)
    url = _libpq(get_settings().database_url)
    try:
        async with (
            asyncio.timeout(TIMEOUT_SECONDS),
            await psycopg.AsyncConnection.connect(url, autocommit=True) as conn,
        ):
            await conn.execute(f'LISTEN "assistant_{request_id}"')
            await conn.execute("SELECT pg_notify(%s, %s)", (REQUEST_CHANNEL, payload))
            got: dict[int, str] = {}
            async for note in conn.notifies():
                part = json.loads(note.payload)
                got[int(part["i"])] = str(part["d"])
                if len(got) == int(part["n"]):
                    break
    except TimeoutError:
        raise ApiError(504, "assistant_timeout") from None
    except psycopg.Error as error:
        # The database refused the connection or the NOTIFY: nothing reached the worker. The type only is logged.
        logger.warning("assistant_database_error", extra={"error_type": type(error).__name__})
        raise ApiError(502, "assistant_failed") from None
    return dict(json.loads("".join(got[i] for i in sorted(got))))


async def ask(
    university_id: uuid.UUID,
    kind: str,
    locale: str,
    text: str,
    *,
    programs: frozenset[uuid.UUID] | None,
    target: uuid.UUID | None = None,
) -> AssistantReply:
    """programs: None for the whole university, else only evidence that is university-wide or under these."""
    reply = await _exchange(
        {
            "university": str(university_id),
            "kind": kind,
            "locale": locale,
            "text": text,
            "target": str(target) if target else None,
            "programs": sorted(str(p) for p in programs) if programs is not None else None,
        },
    )
    status = reply.get("status")
    if status == "not_found":
        raise ApiError(404, "not_found")
    if status == "failed":
        raise ApiError(502, "assistant_failed")
    return AssistantReply.model_validate(reply)
