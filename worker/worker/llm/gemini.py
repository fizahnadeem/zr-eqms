"""GeminiProvider: Gemini on Vertex AI through google-genai (architecture 2.5).

- Credentials: Application Default Credentials only (the VM's service account; a developer's own gcloud login
  locally). No API key and no key file (rule 3.2.3).
- Temperature 0 and a response schema; the answer is validated again with Pydantic.
- 429, 5xx, timeouts and network errors retry with backoff and jitter. A truncated answer (MAX_TOKENS) is retried
  once with twice the output budget. Tokens of every attempt are counted, failed ones included.
- Nothing from the prompt or the answer is logged or put in an error code.
"""

import asyncio
import math
import time
from functools import partial
from typing import Any, cast

import httpx2
from google import genai
from google.auth import exceptions as auth_errors
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import ValidationError

from worker.config import Settings
from worker.llm.demo import estimate_tokens
from worker.llm.gemini_schema import response_schema
from worker.llm.prompt import system_text, user_text
from worker.llm.provider import EmbedKind, EmbedResult, LlmRequest, LlmResult, OutputT, ProviderError
from worker.llm.retry import with_retries

MAX_OUTPUT_TOKENS = 8192
_BLOCKED = {"SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY"}
REQUIRED = ("gcp_project_id", "gcp_location", "vertex_model_extract", "vertex_model_evaluate", "vertex_model_embed")


def _normalise(vector: list[float]) -> list[float]:
    # Reduced-dimension embeddings are not unit length; cosine distance in pgvector does not need it, but the
    # stored vectors stay comparable across batches this way.
    length = math.sqrt(sum(value * value for value in vector)) or 1.0
    return [value / length for value in vector]


def _error(error: Exception) -> ProviderError:
    if isinstance(error, genai_errors.APIError):
        status = int(error.code or 0)
        return ProviderError(f"provider_{status or 'error'}", retryable=status == 429 or status >= 500)
    if isinstance(error, httpx2.TimeoutException | asyncio.TimeoutError):
        return ProviderError("provider_timeout", retryable=True)
    if isinstance(error, httpx2.HTTPError):
        return ProviderError("provider_network", retryable=True)
    if isinstance(error, auth_errors.GoogleAuthError):
        return ProviderError("provider_credentials", retryable=False)
    raise error


class GeminiProvider:
    name = "gemini"

    def __init__(self, settings: Settings, client: Any = None) -> None:
        missing = [name.upper() for name in REQUIRED if not getattr(settings, name)]
        if missing:
            raise ValueError(f"LLM_PROVIDER=gemini needs: {', '.join(missing)}")
        evaluate_model = str(settings.vertex_model_evaluate)
        # Phase 11 (AI-4): the assistant and drafting use the evaluation model; both need careful reading.
        self._models = {
            "extract": str(settings.vertex_model_extract),
            "evaluate": evaluate_model,
            "assist": evaluate_model,
            "draft": evaluate_model,
        }
        self.embedding_model = str(settings.vertex_model_embed)
        self._dimensions = settings.embedding_dimensions
        self._batch = settings.embed_batch_size
        self._attempts = settings.llm_max_retries
        self._thinking = settings.vertex_thinking_budget
        self._client = client or genai.Client(
            vertexai=True,
            project=settings.gcp_project_id,
            location=settings.gcp_location,
            http_options=types.HttpOptions(timeout=int(settings.llm_timeout_seconds * 1000)),
        )

    def _config(self, request: LlmRequest[OutputT], budget: int) -> types.GenerateContentConfig:
        return types.GenerateContentConfig(
            system_instruction=system_text(request),
            temperature=0,
            candidate_count=1,
            max_output_tokens=budget,
            response_mime_type="application/json",
            response_schema=response_schema(request.output),
            thinking_config=types.ThinkingConfig(thinking_budget=self._thinking)
            if self._thinking is not None
            else None,
        )

    async def _generate_once(self, model: str, request: LlmRequest[OutputT], budget: int) -> Any:
        try:
            return await self._client.aio.models.generate_content(
                model=model, contents=user_text(request), config=self._config(request, budget)
            )
        except Exception as error:
            raise _error(error) from None

    async def generate(self, request: LlmRequest[OutputT]) -> LlmResult[OutputT]:
        model = self._models.get(request.task)
        if model is None:
            raise ProviderError("unsupported_task", retryable=False)
        started = time.perf_counter()
        budget, input_tokens, output_tokens = request.max_output_tokens, 0, 0
        for attempt in (1, 2):
            try:
                response = await with_retries(
                    partial(self._generate_once, model, request, budget), attempts=self._attempts
                )
            except ProviderError as error:
                # The truncated first attempt was billed: keep its tokens on the error (AI review L3).
                error.input_tokens += input_tokens
                error.output_tokens += output_tokens
                raise
            usage = response.usage_metadata
            input_tokens += int(getattr(usage, "prompt_token_count", 0) or 0)
            output_tokens += int(getattr(usage, "candidates_token_count", 0) or 0)
            output_tokens += int(getattr(usage, "thoughts_token_count", 0) or 0)
            candidate = response.candidates[0] if response.candidates else None
            finish = getattr(getattr(candidate, "finish_reason", None), "name", None)
            if finish == "MAX_TOKENS" and attempt == 1 and budget < MAX_OUTPUT_TOKENS:
                budget = min(MAX_OUTPUT_TOKENS, budget * 2)
                continue
            if finish in _BLOCKED or candidate is None:
                raise ProviderError(
                    "model_blocked", retryable=False, input_tokens=input_tokens, output_tokens=output_tokens
                )
            try:
                data = request.output.model_validate_json(response.text or "")
            except ValidationError:
                code = "output_truncated" if finish == "MAX_TOKENS" else "invalid_output"
                raise ProviderError(
                    code, retryable=False, input_tokens=input_tokens, output_tokens=output_tokens
                ) from None
            return LlmResult(
                data=data,
                model=str(getattr(response, "model_version", None) or model),
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                latency_ms=round((time.perf_counter() - started) * 1000),
            )
        raise AssertionError("unreachable")

    async def _embed_once(self, batch: list[str], task: str) -> Any:
        try:
            return await self._client.aio.models.embed_content(
                model=self.embedding_model,
                contents=cast(Any, batch),
                config=types.EmbedContentConfig(task_type=task, output_dimensionality=self._dimensions),
            )
        except Exception as error:
            raise _error(error) from None

    async def embed(self, texts: list[str], kind: EmbedKind) -> EmbedResult:
        task = "RETRIEVAL_DOCUMENT" if kind == "document" else "RETRIEVAL_QUERY"
        started = time.perf_counter()
        vectors: list[list[float]] = []
        tokens = 0
        for start in range(0, len(texts), self._batch):
            batch = texts[start : start + self._batch]
            response = await with_retries(partial(self._embed_once, batch, task), attempts=self._attempts)
            embeddings = response.embeddings or []
            if len(embeddings) != len(batch):
                raise ProviderError("invalid_output", retryable=False)
            for text, embedding in zip(batch, embeddings, strict=True):
                values = list(embedding.values or [])
                if len(values) != self._dimensions:
                    raise ProviderError("embedding_dimensions", retryable=False)
                vectors.append(_normalise(values))
                stats = getattr(embedding, "statistics", None)
                tokens += int(getattr(stats, "token_count", 0) or 0) or estimate_tokens(text)
        return EmbedResult(
            vectors=vectors,
            model=self.embedding_model,
            input_tokens=tokens,
            latency_ms=round((time.perf_counter() - started) * 1000),
        )
