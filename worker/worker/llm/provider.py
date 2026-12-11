"""The LLMProvider interface (architecture 2.5). Jobs depend on this, never on a vendor SDK."""

from dataclasses import dataclass
from typing import Generic, Literal, Protocol, TypeVar

from pydantic import BaseModel

Task = Literal["extract", "evaluate", "embed", "assist", "draft"]
EmbedKind = Literal["document", "query"]
OutputT = TypeVar("OutputT", bound=BaseModel)


@dataclass(frozen=True)
class Passage:
    """A piece of stored, identifier-free document text offered to the model as evidence. ref is what the model
    cites ("P1"); the job maps it back to the chunk."""

    ref: str
    text: str
    label: str = ""  # document code and page, e.g. "EV-004 p.2"


@dataclass(frozen=True)
class Candidate:
    """A criterion the extract step may say the document supports. ref is what the model returns ("C1")."""

    ref: str
    text: str


@dataclass(frozen=True)
class LlmRequest(Generic[OutputT]):
    task: Task
    # Our instructions. The document and passages are data: providers keep them apart from the instructions and
    # tell the model to ignore instructions inside them (rule 3.5).
    instructions: str
    output: type[OutputT]
    document: str = ""
    criterion: str | None = None
    # Phase 11 (AI-4): the signed-in person's question, kept apart from the untrusted passages.
    question: str | None = None
    passages: tuple[Passage, ...] = ()
    candidates: tuple[Candidate, ...] = ()
    max_output_tokens: int = 1024


@dataclass(frozen=True)
class LlmResult(Generic[OutputT]):
    data: OutputT
    model: str
    input_tokens: int
    output_tokens: int
    latency_ms: int


@dataclass(frozen=True)
class EmbedResult:
    vectors: list[list[float]]
    model: str
    input_tokens: int
    latency_ms: int


class ProviderError(Exception):
    """A failed model call. code is short and safe to store; it never contains prompt or document text."""

    def __init__(self, code: str, *, retryable: bool, input_tokens: int = 0, output_tokens: int = 0) -> None:
        super().__init__(code)
        self.code = code
        self.retryable = retryable
        # Tokens billed for a failed call (a truncated answer still costs), recorded in llm_usage.
        self.input_tokens = input_tokens
        self.output_tokens = output_tokens


class LlmProvider(Protocol):
    name: str
    # Model id stored next to each vector; vectors from different models are never compared.
    embedding_model: str

    async def generate(self, request: LlmRequest[OutputT]) -> LlmResult[OutputT]: ...

    async def embed(self, texts: list[str], kind: EmbedKind) -> EmbedResult: ...
