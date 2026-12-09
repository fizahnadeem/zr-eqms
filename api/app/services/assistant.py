"""AI-4 assistant (phase 11): send a request to the worker over Postgres NOTIFY and wait for the answer.

Nothing is stored: NOTIFY payloads are not written to tables, and Postgres runs without statement logging
(deploy/vm/OPERATIONS.md). The worker records token counts only (llm_usage). See worker/worker/assistant.py for the
message format. The listening connection is opened per request as eqms_app and closed afterwards, so no pooled
connection is left listening.
"""

import asyncio
import json
import uuid
from typing import Any

import psycopg

from app.core.config import get_settings
from app.core.errors import ApiError
from app.schemas.assistant import AssistantReply

REQUEST_CHANNEL = "assistant_request"
TIMEOUT_SECONDS = 45.0
# Per person per hour (each call is a model call): generous for a working session, a brake on loops and scripts.
PER_HOUR = 30


def _libpq(url: str) -> str:
    return url.replace("postgresql+psycopg://", "postgresql://", 1)


async def _exchange(message: dict[str, Any]) -> dict[str, Any]:
    request_id = uuid.uuid4().hex
    url = _libpq(get_settings().database_url)
    try:
        async with (
            asyncio.timeout(TIMEOUT_SECONDS),
            await psycopg.AsyncConnection.connect(url, autocommit=True) as conn,
        ):
            await conn.execute(f'LISTEN "assistant_{request_id}"')
            await conn.execute("SELECT pg_notify(%s, %s)", (REQUEST_CHANNEL, json.dumps({"id": request_id, **message})))
            got: dict[int, str] = {}
            async for note in conn.notifies():
                part = json.loads(note.payload)
                got[int(part["i"])] = str(part["d"])
                if len(got) == int(part["n"]):
                    break
    except TimeoutError:
        raise ApiError(504, "assistant_timeout") from None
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
