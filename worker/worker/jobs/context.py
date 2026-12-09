import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from psycopg import AsyncConnection

from worker.llm.provider import LlmProvider


class JobError(Exception):
    """An expected job failure. code is stored on the job; it must never contain document text."""

    def __init__(self, code: str, *, retryable: bool = False) -> None:
        super().__init__(code)
        self.code = code
        self.retryable = retryable


@dataclass(frozen=True)
class AiLimits:
    """How much text the AI steps send (architecture 2.5). Defaults match worker/config.py."""

    extract_max_chars: int = 24000
    retrieve_top_k: int = 8
    retrieve_per_linked_document: int = 2
    retrieve_max_passages: int = 12
    suggest_candidates: int = 12
    suggest_min_confidence: float = 0.5


@dataclass(frozen=True)
class JobContext:
    """What a handler gets: a connection already scoped to the job's university, and the model provider."""

    conn: AsyncConnection[Any]
    provider: LlmProvider
    job_id: uuid.UUID | None  # None for the assistant (phase 11), which runs outside the job queue
    university_id: uuid.UUID
    files_root: Path = Path("/data/files")
    # True when a retryable failure will not be retried, so the handler can record a final state.
    final_attempt: bool = True
    ai: AiLimits = field(default_factory=AiLimits)
