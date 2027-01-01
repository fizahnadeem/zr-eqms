"""GroqProvider: open models on Groq's OpenAI-compatible API (owner decision 2026-12-12, alongside Gemini).

- Keys: GROQ_API_KEY, one key or several separated by commas. Keys take turns; a key Groq answers 429 for rests for
  the time Groq gives (retry-after), and the call moves to the next key. Calls at once are capped at
  GROQ_CONCURRENCY (default: the number of keys), as the free tier allows 8,000 tokens a minute per key.
- Temperature 0 and a strict JSON schema; the answer is fitted to the schema's length limits and validated again with
  Pydantic. A truncated answer is retried once with twice the output budget. Tokens of every attempt are counted.
- Embeddings: Groq offers none, so vectors come from the built-in offline embedder (demo-hash-768), stored under its
  own model name; switching to Gemini later re-embeds through the usual model check.
- Standard library HTTP only (no new dependency). Nothing from the prompt, the answer or the key is logged or put in
  an error code.
"""

import asyncio
import json
import time
import urllib.error
import urllib.request
from functools import partial
from typing import Any

from pydantic import BaseModel, ValidationError

from worker.config import Settings
from worker.llm import demo
from worker.llm.prompt import system_text, user_text
from worker.llm.provider import EmbedKind, EmbedResult, LlmRequest, LlmResult, OutputT, ProviderError

BASE_URL = "https://api.groq.com/openai/v1/chat/completions"
MAX_OUTPUT_TOKENS = 8192
MAX_WAIT_SECONDS = 90.0  # longest rest for a rate-limited key before the call gives up as retryable
MIN_REST_SECONDS = 1.0  # a 429 with "retry-after: 0" still rests the key (AI review L1)
MAX_RATE_LIMITED = 8  # 429s one call may meet before it gives up as retryable (L1)
USER_AGENT = "eqms-worker"


def json_schema(model: type[BaseModel]) -> dict[str, Any]:
    """Pydantic schema to the strict JSON Schema subset: refs inlined, every property required, no extra properties,
    no length or range keywords (strict mode refuses some; fit() and Pydantic enforce them instead)."""
    root = model.model_json_schema()
    defs = root.get("$defs", {})

    def convert(node: dict[str, Any]) -> dict[str, Any]:
        while "$ref" in node:
            node = defs[node["$ref"].rsplit("/", 1)[-1]]
        if "allOf" in node and len(node["allOf"]) == 1:
            return convert(node["allOf"][0])
        if "anyOf" in node:
            return {"anyOf": [convert(option) for option in node["anyOf"]]}
        out: dict[str, Any] = {}
        if "description" in node:
            out["description"] = node["description"]
        if "enum" in node:
            out["enum"] = node["enum"]
        if "const" in node:
            out["enum"] = [node["const"]]
        kind = node.get("type")
        if kind is not None:
            out["type"] = kind
        if kind == "object":
            properties = node.get("properties", {})
            out["properties"] = {name: convert(value) for name, value in properties.items()}
            out["required"] = list(properties)
            out["additionalProperties"] = False
        elif kind == "array":
            out["items"] = convert(node["items"])
        return out

    return convert(root)


def fit(value: Any, model: type[BaseModel]) -> Any:
    """Trims strings and lists to the schema's maxLength and maxItems and keeps numbers within their bounds, so a
    model that runs a little long still gives a valid answer instead of a failed job."""
    root = model.model_json_schema()
    defs = root.get("$defs", {})

    def walk(data: Any, node: dict[str, Any]) -> Any:
        while "$ref" in node:
            node = defs[node["$ref"].rsplit("/", 1)[-1]]
        if "anyOf" in node:
            options = [o for o in node["anyOf"] if o.get("type") != "null"]
            return walk(data, options[0]) if data is not None and len(options) == 1 else data
        if isinstance(data, str) and isinstance(node.get("maxLength"), int):
            return data[: node["maxLength"]]
        if isinstance(data, list) and node.get("type") == "array":
            items = [walk(item, node.get("items", {})) for item in data]
            return items[: node["maxItems"]] if isinstance(node.get("maxItems"), int) else items
        if isinstance(data, int | float) and not isinstance(data, bool):
            low = node.get("minimum", node.get("exclusiveMinimum"))
            high = node.get("maximum", node.get("exclusiveMaximum"))
            if isinstance(low, int | float):
                data = max(data, low)
            if isinstance(high, int | float):
                data = min(data, high)
            return data
        if isinstance(data, dict) and node.get("type") == "object":
            properties = node.get("properties", {})
            return {key: walk(item, properties.get(key, {})) for key, item in data.items()}
        return data

    return walk(value, root)


class _Keys:
    """Round-robin over the keys, skipping those resting after a 429."""

    def __init__(self, keys: list[str]) -> None:
        self._keys = keys
        self._rest_until = [0.0] * len(keys)
        self._next = 0

    def __len__(self) -> int:
        return len(self._keys)

    def pick(self) -> tuple[int, float]:
        """(index, seconds to wait first): the next key that is not resting, or the one that rests least."""
        now = time.monotonic()
        for offset in range(len(self._keys)):
            index = (self._next + offset) % len(self._keys)
            if self._rest_until[index] <= now:
                self._next = (index + 1) % len(self._keys)
                return index, 0.0
        index = min(range(len(self._keys)), key=lambda i: self._rest_until[i])
        return index, self._rest_until[index] - now

    def key(self, index: int) -> str:
        return self._keys[index]

    def rest(self, index: int, seconds: float) -> None:
        self._rest_until[index] = max(self._rest_until[index], time.monotonic() + seconds)


def _retry_after(headers: Any) -> float:
    for name in ("retry-after", "x-ratelimit-reset-tokens", "x-ratelimit-reset-requests"):
        raw = str(headers.get(name, "") or "").strip()
        if not raw:
            continue
        try:
            return float(raw.rstrip("s")) if not raw.endswith("ms") else float(raw[:-2]) / 1000
        except ValueError:
            # Groq writes durations such as "7.66s" or "2m59.56s".
            minutes, _, seconds = raw.partition("m")
            try:
                return float(minutes) * 60 + float(seconds.rstrip("s") or 0)
            except ValueError:
                continue
    return 10.0


def _post(url: str, key: str, body: bytes, timeout: float) -> tuple[int, dict[str, Any] | None, Any]:
    request = urllib.request.Request(  # noqa: S310 (fixed https URL)
        url,
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310 (fixed https URL)
            raw = response.read()
            try:
                return response.status, json.loads(raw), response.headers
            except ValueError:
                # A proxy or portal answering 200 with HTML (AI review L2): the caller reports invalid_output.
                return response.status, None, response.headers
    except urllib.error.HTTPError as error:
        try:
            payload = json.loads(error.read() or b"{}")
        except ValueError:
            payload = {}
        return error.code, payload, error.headers


class GroqProvider:
    name = "groq"
    embedding_model = demo.DEMO_EMBEDDING_MODEL

    def __init__(self, settings: Settings, post: Any = None) -> None:
        raw = settings.groq_api_key.get_secret_value() if settings.groq_api_key else ""
        keys = [key.strip() for key in raw.split(",") if key.strip()]
        if not keys:
            raise ValueError("LLM_PROVIDER=groq needs: GROQ_API_KEY")
        self._keys = _Keys(keys)
        evaluate_model = settings.groq_model_evaluate
        self._models = {
            "extract": settings.groq_model_extract,
            "evaluate": evaluate_model,
            "assist": evaluate_model,
            "draft": evaluate_model,
        }
        self._effort = settings.groq_reasoning_effort
        self._timeout = settings.llm_timeout_seconds
        self._attempts = settings.llm_max_retries
        self._limit = asyncio.Semaphore(settings.groq_concurrency or len(keys))
        self._post = post or _post

    def _body(self, model: str, request: LlmRequest[OutputT], budget: int) -> bytes:
        body: dict[str, Any] = {
            "model": model,
            "temperature": 0,
            "max_completion_tokens": budget,
            "messages": [
                {"role": "system", "content": system_text(request)},
                {"role": "user", "content": user_text(request)},
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": request.output.__name__, "strict": True, "schema": json_schema(request.output)},
            },
        }
        if self._effort and model.startswith("openai/gpt-oss"):
            body["reasoning_effort"] = self._effort
        return json.dumps(body).encode("utf-8")

    async def _call(self, body: bytes) -> dict[str, Any]:
        """One completion, across keys and rate limits. Raises ProviderError with a short code."""
        errors = 0
        rate_limited = 0
        waited = 0.0
        while True:
            code = ""
            index, wait = self._keys.pick()
            if wait > 0:
                if waited + wait > MAX_WAIT_SECONDS:
                    raise ProviderError("provider_429", retryable=True)
                await asyncio.sleep(wait)
                waited += wait
            async with self._limit:
                try:
                    status, payload, headers = await asyncio.to_thread(
                        partial(self._post, BASE_URL, self._keys.key(index), body, self._timeout)
                    )
                except TimeoutError:
                    status, payload, headers = 0, {}, {}
                    code = "provider_timeout"
                except OSError:
                    status, payload, headers = 0, {}, {}
                    code = "provider_network"
            if status == 200 and isinstance(payload, dict):
                return payload
            if status == 429:
                rate_limited += 1
                if rate_limited >= MAX_RATE_LIMITED:
                    raise ProviderError("provider_429", retryable=True)
                self._keys.rest(index, min(max(_retry_after(headers), MIN_REST_SECONDS), MAX_WAIT_SECONDS))
                continue
            if status in (401, 403):
                raise ProviderError("provider_credentials", retryable=False)
            error_code = str((payload.get("error") or {}).get("code") or "") if isinstance(payload, dict) else ""
            if status == 200 or (status == 400 and error_code == "json_validate_failed"):
                code = "invalid_output"
            elif status == 413:
                raise ProviderError("provider_413", retryable=False)
            elif status:
                code = f"provider_{status}"
            errors += 1
            retryable = status == 0 or status >= 500 or code == "invalid_output"
            if not retryable or errors >= self._attempts:
                raise ProviderError(code, retryable=retryable)
            await asyncio.sleep(min(2.0**errors, 20.0))

    async def generate(self, request: LlmRequest[OutputT]) -> LlmResult[OutputT]:
        model = self._models.get(request.task)
        if model is None:
            raise ProviderError("unsupported_task", retryable=False)
        started = time.perf_counter()
        budget, input_tokens, output_tokens = max(request.max_output_tokens, 1024), 0, 0
        for attempt in (1, 2):
            try:
                payload = await self._call(self._body(model, request, budget))
            except ProviderError as error:
                # The truncated first attempt was billed: keep its tokens on the error (AI review L3).
                error.input_tokens += input_tokens
                error.output_tokens += output_tokens
                raise
            usage = payload.get("usage") or {}
            input_tokens += int(usage.get("prompt_tokens") or 0)
            output_tokens += int(usage.get("completion_tokens") or 0)
            choice = (payload.get("choices") or [{}])[0]
            finish = choice.get("finish_reason")
            content = (choice.get("message") or {}).get("content") or ""
            if finish == "length" and attempt == 1 and budget < MAX_OUTPUT_TOKENS:
                budget = min(MAX_OUTPUT_TOKENS, budget * 2)
                continue
            if finish == "content_filter":
                raise ProviderError(
                    "model_blocked", retryable=False, input_tokens=input_tokens, output_tokens=output_tokens
                )
            try:
                data = request.output.model_validate(fit(json.loads(content), request.output))
            except (ValueError, ValidationError):
                code = "output_truncated" if finish == "length" else "invalid_output"
                raise ProviderError(
                    code, retryable=False, input_tokens=input_tokens, output_tokens=output_tokens
                ) from None
            return LlmResult(
                data=data,
                model=str(payload.get("model") or model),
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                latency_ms=round((time.perf_counter() - started) * 1000),
            )
        raise AssertionError("unreachable")

    async def embed(self, texts: list[str], kind: EmbedKind) -> EmbedResult:
        started = time.perf_counter()
        return EmbedResult(
            vectors=[demo.embed_text(text) for text in texts],
            model=self.embedding_model,
            input_tokens=sum(demo.estimate_tokens(text) for text in texts),
            latency_ms=round((time.perf_counter() - started) * 1000),
        )
