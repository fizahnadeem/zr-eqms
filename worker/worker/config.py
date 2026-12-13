"""Worker settings from the environment. Model names are configuration, never code (rule 3.3)."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Empty variables (VERTEX_THINKING_BUDGET= in .env) mean "not set", not an empty value.
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", env_ignore_empty=True)

    # libpq URL for the eqms_worker role: postgresql://eqms_worker:...@db/eqms
    database_url: str
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    # How many jobs run at once. Demo acceptance needs 10 parallel AI requests (4-phases.md).
    concurrency: int = Field(default=10, ge=1, le=32)
    poll_interval_seconds: float = Field(default=2.0, gt=0)
    # A job left "running" longer than this is assumed abandoned by a crashed worker and queued again.
    stale_after_seconds: int = Field(default=900, ge=60)

    # Uploaded files, mounted read-only (architecture 2.7: on the VM disk, outside the web root).
    files_root: Path = Path("/data/files")
    # Tesseract processes at once across all jobs. Each uses one core and up to ~200 MB on a dense page.
    ocr_concurrency: int = Field(default=2, ge=1, le=8)

    # Architecture 2.5. "demo" needs no cloud access. "gemini" is Vertex AI, reached with the VM's service account
    # (Application Default Credentials): no API key, no key file (rule 3.2.3).
    llm_provider: Literal["demo", "gemini", "groq"] = "demo"
    gcp_project_id: str | None = None
    gcp_location: str | None = None
    vertex_model_extract: str | None = None
    vertex_model_evaluate: str | None = None
    vertex_model_embed: str | None = None
    # Must match the chunks.embedding column (migration 0004).
    embedding_dimensions: Literal[768] = 768
    # Inputs per embedding request. Some embedding models accept only one text per request.
    embed_batch_size: int = Field(default=16, ge=1, le=250)
    # Unset leaves the model's default; 0 turns thinking off on models that allow it.
    vertex_thinking_budget: int | None = Field(default=None, ge=0, le=24576)
    # Groq (owner decision 2026-12-12): one key or several, comma-separated, kept in the git-ignored .env only.
    # Defaults are models the free tier offers with strict JSON output; change them here without code changes.
    groq_api_key: SecretStr | None = None
    groq_model_extract: str = "openai/gpt-oss-20b"
    groq_model_evaluate: str = "openai/gpt-oss-120b"
    # gpt-oss models think before answering; "low" keeps that within the free tier's 8,000 tokens a minute.
    groq_reasoning_effort: Literal["low", "medium", "high"] | None = "low"
    # Calls at once; unset means one per key.
    groq_concurrency: int | None = Field(default=None, ge=1, le=16)
    llm_timeout_seconds: float = Field(default=60.0, gt=0, le=600)
    llm_max_retries: int = Field(default=3, ge=1, le=6)

    # Evaluation inputs (architecture 2.5 Retrieve, Evaluate).
    extract_max_chars: int = Field(default=24000, ge=2000, le=200000)
    retrieve_top_k: int = Field(default=8, ge=1, le=30)
    retrieve_per_linked_document: int = Field(default=2, ge=0, le=10)
    retrieve_max_passages: int = Field(default=12, ge=1, le=40)
    suggest_candidates: int = Field(default=12, ge=1, le=40)
    suggest_min_confidence: float = Field(default=0.5, ge=0, le=1)

    @model_validator(mode="after")
    def _groq_input_size(self) -> "Settings":
        # Groq's free tier allows 8,000 tokens a minute per key: a 24,000-character document alone is about 6,000.
        # Unless EXTRACT_MAX_CHARS is set, Groq reads the first 12,000 characters, so no setting needs changing.
        if self.llm_provider == "groq" and "extract_max_chars" not in self.model_fields_set:
            self.extract_max_chars = 12000
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
