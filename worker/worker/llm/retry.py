"""Backoff with full jitter, for retryable provider errors (429, 5xx) and for re-queued jobs (architecture 2.5)."""

import asyncio
import random
from collections.abc import Awaitable, Callable
from typing import TypeVar

from worker.llm.provider import ProviderError

T = TypeVar("T")


def backoff_seconds(attempt: int, *, base: float = 1.0, cap: float = 60.0, rng: random.Random | None = None) -> float:
    """attempt starts at 1. Full jitter: a random wait up to an exponentially growing ceiling."""
    ceiling = min(cap, base * 2 ** (attempt - 1))
    return (rng or random).uniform(0, ceiling)


async def with_retries(call: Callable[[], Awaitable[T]], *, attempts: int = 3, base: float = 1.0) -> T:
    for attempt in range(1, attempts + 1):
        try:
            return await call()
        except ProviderError as error:
            if not error.retryable or attempt == attempts:
                raise
            await asyncio.sleep(backoff_seconds(attempt, base=base))
    raise AssertionError("unreachable")
