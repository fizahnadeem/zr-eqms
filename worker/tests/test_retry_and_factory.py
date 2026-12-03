import random

import pytest

from worker.config import Settings
from worker.llm.demo import DemoProvider
from worker.llm.factory import build_provider
from worker.llm.provider import ProviderError
from worker.llm.retry import backoff_seconds, with_retries


def test_backoff_grows_and_is_capped() -> None:
    rng = random.Random(1)
    for attempt in range(1, 12):
        delay = backoff_seconds(attempt, base=1.0, cap=60.0, rng=rng)
        assert 0 <= delay <= min(60.0, 2 ** (attempt - 1))


async def test_retryable_errors_are_retried_then_succeed() -> None:
    calls = 0

    async def flaky() -> str:
        nonlocal calls
        calls += 1
        if calls < 3:
            raise ProviderError("rate_limited", retryable=True)
        return "ok"

    assert await with_retries(flaky, attempts=3, base=0.001) == "ok"
    assert calls == 3


async def test_permanent_errors_are_not_retried() -> None:
    calls = 0

    async def broken() -> str:
        nonlocal calls
        calls += 1
        raise ProviderError("invalid_request", retryable=False)

    with pytest.raises(ProviderError):
        await with_retries(broken, attempts=3, base=0.001)
    assert calls == 1


def test_demo_is_the_default_provider() -> None:
    assert isinstance(build_provider(Settings(database_url="postgresql://x")), DemoProvider)


def test_gemini_without_configuration_fails_at_start_up() -> None:
    with pytest.raises(ValueError, match="GCP_PROJECT_ID"):
        build_provider(Settings(database_url="postgresql://x", llm_provider="gemini"))
