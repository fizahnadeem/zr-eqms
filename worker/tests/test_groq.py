"""GroqProvider (owner decision 2026-12-12) against a fake Groq: strict JSON schema, key rotation on 429, retries,
truncation, fitting long answers to the schema, embeddings from the offline embedder, and the settings defaults."""

import json
from typing import Any

import pytest

from worker.config import Settings
from worker.llm import groq
from worker.llm.factory import build_provider
from worker.llm.groq import GroqProvider, fit, json_schema
from worker.llm.provider import LlmRequest, Passage, ProviderError
from worker.llm.schemas import AssistantAnswer, CriterionVerdict, DocumentExtraction

KEYS = "key-one,key-two"


def settings(**values: Any) -> Settings:
    return Settings(database_url="postgresql://unused", llm_provider="groq", groq_api_key=KEYS, **values)


VERDICT = {"status": "met", "passage": "P1", "quote": "The committee met.", "rationale": "Minutes.", "confidence": 0.9}


def answer(content: Any, finish: str = "stop", tokens: tuple[int, int] = (100, 20)) -> dict[str, Any]:
    return {
        "model": "openai/gpt-oss-120b",
        "choices": [{"finish_reason": finish, "message": {"content": json.dumps(content)}}],
        "usage": {"prompt_tokens": tokens[0], "completion_tokens": tokens[1]},
    }


class FakeGroq:
    def __init__(self, replies: list[tuple[int, Any, dict[str, str]]]) -> None:
        self.replies = replies
        self.calls: list[tuple[str, dict[str, Any]]] = []

    def __call__(self, url: str, key: str, body: bytes, timeout: float) -> tuple[int, Any, dict[str, str]]:
        assert url == groq.BASE_URL
        self.calls.append((key, json.loads(body)))
        return self.replies.pop(0)


def request() -> LlmRequest[CriterionVerdict]:
    return LlmRequest(
        task="evaluate",
        instructions="Judge the criterion.",
        output=CriterionVerdict,
        criterion="Committees meet.",
        passages=(Passage("P1", "The committee met."),),
    )


def test_schema_is_strict_and_inlined() -> None:
    schema = json_schema(DocumentExtraction)
    assert schema["additionalProperties"] is False
    assert schema["required"] == list(schema["properties"])
    item = schema["properties"]["relevant_criteria"]["items"]
    assert item["additionalProperties"] is False and "$ref" not in json.dumps(schema)
    assert "maxLength" not in json.dumps(schema)


def test_fit_trims_to_the_schema_limits() -> None:
    long = {"answer": "x" * 5000, "citations": [{"passage": "P1", "quote": "q" * 900}] * 9}
    fitted = fit(long, AssistantAnswer)
    parsed = AssistantAnswer.model_validate(fitted)
    assert len(parsed.answer) == 2000 and len(parsed.citations) == 6 and len(parsed.citations[0].quote) == 400
    assert fit({**VERDICT, "confidence": 1.7}, CriterionVerdict)["confidence"] == 1


async def test_request_body_settings_and_tokens() -> None:
    fake = FakeGroq([(200, answer(VERDICT), {})])
    provider = GroqProvider(settings(), post=fake)
    result = await provider.generate(request())
    key, body = fake.calls[0]
    assert key == "key-one" and body["model"] == "openai/gpt-oss-120b" and body["temperature"] == 0
    assert body["reasoning_effort"] == "low" and body["response_format"]["json_schema"]["strict"] is True
    assert body["messages"][0]["role"] == "system" and "Committees meet." in body["messages"][1]["content"]
    assert (result.data.status, result.input_tokens, result.output_tokens) == ("met", 100, 20)


async def test_a_rate_limited_key_rests_and_the_next_key_answers() -> None:
    fake = FakeGroq(
        [(429, {"error": {"code": "rate_limit_exceeded"}}, {"retry-after": "30"}), (200, answer(VERDICT), {})]
    )
    provider = GroqProvider(settings(), post=fake)
    await provider.generate(request())
    assert [key for key, _ in fake.calls] == ["key-one", "key-two"]


async def test_groq_durations_are_read() -> None:
    assert groq._retry_after({"x-ratelimit-reset-tokens": "2m59.5s"}) == pytest.approx(179.5)
    assert groq._retry_after({"retry-after": "7"}) == 7
    assert groq._retry_after({"x-ratelimit-reset-requests": "250ms"}) == pytest.approx(0.25)


async def test_truncated_answers_retry_once_and_count_every_token() -> None:
    fake = FakeGroq([(200, answer({"status": "me"}, finish="length"), {}), (200, answer(VERDICT), {})])
    result = await GroqProvider(settings(), post=fake).generate(request())
    assert fake.calls[1][1]["max_completion_tokens"] == 2 * fake.calls[0][1]["max_completion_tokens"]
    assert (result.input_tokens, result.output_tokens) == (200, 40)


async def test_bad_keys_fail_at_once_and_server_errors_retry(monkeypatch: pytest.MonkeyPatch) -> None:
    async def no_sleep(_: float) -> None:
        return None

    monkeypatch.setattr(groq.asyncio, "sleep", no_sleep)
    with pytest.raises(ProviderError) as refused:
        await GroqProvider(settings(), post=FakeGroq([(401, {}, {})])).generate(request())
    assert refused.value.code == "provider_credentials" and not refused.value.retryable
    flaky = FakeGroq([(503, {}, {}), (200, answer(VERDICT), {})])
    assert (await GroqProvider(settings(), post=flaky).generate(request())).data.status == "met"
    with pytest.raises(ProviderError) as invalid:
        await GroqProvider(settings(), post=FakeGroq([(200, answer("not an object"), {})])).generate(request())
    assert invalid.value.code == "invalid_output" and invalid.value.input_tokens == 100


async def test_embeddings_come_from_the_offline_embedder() -> None:
    provider = GroqProvider(settings(), post=FakeGroq([]))
    result = await provider.embed(["Committee minutes", "Committee minutes"], "document")
    assert result.model == "demo-hash-768" and len(result.vectors[0]) == 768
    assert result.vectors[0] == result.vectors[1]


def test_settings_defaults_need_only_the_key() -> None:
    configured = settings()
    assert configured.extract_max_chars == 12000  # within the free tier's tokens a minute
    assert settings(extract_max_chars=20000).extract_max_chars == 20000
    assert build_provider(configured).name == "groq"
    with pytest.raises(ValueError, match="GROQ_API_KEY"):
        GroqProvider(Settings(database_url="postgresql://unused", llm_provider="groq"))


# AI review 2026-12, L1-L3.
@pytest.fixture
def no_sleep(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    slept: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        slept.append(seconds)

    monkeypatch.setattr(groq.asyncio, "sleep", fake_sleep)
    return slept


async def test_endless_429s_with_no_wait_give_up_after_a_capped_number_of_tries(no_sleep: list[float]) -> None:
    """L1: Groq answering 429 with "retry-after: 0" used to loop without end; now a key rests at least
    MIN_REST_SECONDS and the call gives up as retryable after MAX_RATE_LIMITED 429s."""
    fake = FakeGroq([(429, {}, {"retry-after": "0"})] * 50)
    provider = GroqProvider(settings(), post=fake)
    with pytest.raises(ProviderError) as limited:
        await provider.generate(request())
    assert (limited.value.code, limited.value.retryable) == ("provider_429", True)
    assert len(fake.calls) == groq.MAX_RATE_LIMITED
    keys = provider._keys
    assert all(until - groq.time.monotonic() > 0.5 for until in keys._rest_until)  # rested, not hammered


def test_a_200_that_is_not_json_does_not_crash_the_post(monkeypatch: pytest.MonkeyPatch) -> None:
    """L2: a proxy or captive portal answering 200 with HTML raised a bare ValueError out of _post."""

    class Response:
        status = 200

        def __init__(self) -> None:
            self.headers: dict[str, str] = {}

        def read(self) -> bytes:
            return b"<html>gateway</html>"

        def __enter__(self) -> "Response":
            return self

        def __exit__(self, *args: object) -> None:
            return None

    monkeypatch.setattr(groq.urllib.request, "urlopen", lambda *args, **kwargs: Response())
    status, payload, _ = groq._post(groq.BASE_URL, "key", b"{}", 5)
    assert (status, payload) == (200, None)


async def test_a_non_json_200_is_retried_then_fails_as_invalid_output(no_sleep: list[float]) -> None:
    fake = FakeGroq([(200, None, {})] * 2 + [(200, answer(VERDICT), {})])
    assert (await GroqProvider(settings(), post=fake).generate(request())).data.status == "met"
    fake = FakeGroq([(200, None, {})] * 10)
    with pytest.raises(ProviderError) as invalid:
        await GroqProvider(settings(), post=fake).generate(request())
    assert (invalid.value.code, invalid.value.retryable) == ("invalid_output", True)


async def test_a_failed_second_attempt_keeps_the_first_attempts_tokens(no_sleep: list[float]) -> None:
    """L3: the truncated first answer is billed; an error on the retry must still carry its tokens."""
    fake = FakeGroq([(200, answer({"status": "me"}, finish="length"), {}), (401, {}, {})])
    with pytest.raises(ProviderError) as refused:
        await GroqProvider(settings(), post=fake).generate(request())
    assert refused.value.code == "provider_credentials"
    assert (refused.value.input_tokens, refused.value.output_tokens) == (100, 20)
