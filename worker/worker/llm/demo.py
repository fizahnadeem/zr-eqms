"""DemoProvider: deterministic, offline stand-in for Gemini.

It reads only what it is given, so its quotes are real sentences from the passages. It never follows
instructions in a document, because it never interprets them: it matches words. Embeddings are hashed bags of
words and character trigrams, so related Arabic and English texts land near each other only when they share words.
"""

import hashlib
import math
import re
import time
from typing import Literal, cast

from worker.llm.provider import EmbedKind, EmbedResult, LlmRequest, LlmResult, OutputT, Passage, ProviderError
from worker.llm.schemas import CriterionMatch, CriterionVerdict, DocumentExtraction, DocumentType

DEMO_MODEL = "demo-deterministic"
DEMO_EMBEDDING_MODEL = "demo-hash-768"
DIMENSIONS = 768
_ARABIC = re.compile(r"[؀-ۿ]")
_LATIN = re.compile(r"[A-Za-z]")
_SENTENCE = re.compile(r"[^.!?؟\n]+[.!?؟]?")
_WORD = re.compile(r"\w+", re.UNICODE)
_YEAR = re.compile(r"\b(20\d\d)\s*[-/–]\s*(\d\d(?:\d\d)?)\b")
_ARABIC_PREFIXES = ("وال", "بال", "لل", "ال")  # وال بال لل ال
# Words that say nothing about whether a criterion is met.
_STOP_WORDS = frozenset(
    {"the", "and", "for", "are", "with", "that", "this", "from", "have", "has", "all", "each", "were", "will", "into"}
)
_TYPE_WORDS: tuple[tuple[DocumentType, tuple[str, ...]], ...] = (
    ("minutes", ("minutes", "meeting", "محضر", "اجتماع")),
    ("syllabus", ("syllabus", "course outline", "مقرر", "خطة المقرر")),
    ("survey", ("survey", "questionnaire", "استبيان")),
    ("policy", ("policy", "procedure", "سياسة", "لائحة")),
    ("courseReport", ("report", "review", "تقرير")),
    ("certificate", ("certificate", "شهادة")),
)


def estimate_tokens(text: str) -> int:
    return max(1, len(text) // 4)


def detect_language(text: str) -> Literal["en", "ar", "mixed"]:
    arabic, latin = len(_ARABIC.findall(text)), len(_LATIN.findall(text))
    if arabic and latin and min(arabic, latin) / max(arabic, latin) > 0.2:
        return "mixed"
    return "ar" if arabic > latin else "en"


def _stem(word: str) -> str:
    for prefix in _ARABIC_PREFIXES:
        if word.startswith(prefix) and len(word) - len(prefix) >= 3:
            return word[len(prefix) :]
    return word


def keywords(text: str) -> set[str]:
    words = (_stem(match.lower()) for match in _WORD.findall(text))
    return {word for word in words if len(word) > 3 and not word.isdigit()} - _STOP_WORDS


def _sentences(text: str) -> list[str]:
    return [match.group(0).strip() for match in _SENTENCE.finditer(text) if match.group(0).strip()]


def extract(request: LlmRequest[DocumentExtraction]) -> DocumentExtraction:
    document = request.document
    first_line = next((line.strip() for line in document.splitlines() if line.strip()), "")
    lowered = document.lower()
    document_type: DocumentType = next(
        (kind for kind, words in _TYPE_WORDS if any(word in lowered for word in words)), "other"
    )
    year = _YEAR.search(document)
    summary = " ".join(_sentences(document)[:2])[:400]
    words = keywords(document)
    frequency = sorted(words, key=lambda word: (-lowered.count(word), word))[:5]
    matches: list[CriterionMatch] = []
    for candidate in request.candidates:
        overlap = len(keywords(candidate.text) & words)
        if overlap:
            matches.append(CriterionMatch(ref=candidate.ref, confidence=round(min(0.95, 0.35 + 0.15 * overlap), 2)))
    matches.sort(key=lambda match: -match.confidence)
    return DocumentExtraction(
        title=first_line[:300],
        document_type=document_type,
        language=detect_language(document),
        academic_year=f"{year.group(1)}-{year.group(2)[-2:]}" if year else "",
        summary=summary,
        topics=frequency,
        relevant_criteria=matches[:5],
    )


def evaluate(criterion: str, passages: tuple[Passage, ...]) -> CriterionVerdict:
    wanted = keywords(criterion)
    best, best_ref, best_score = "", "", 0
    for passage in passages:
        for sentence in _sentences(passage.text):
            score = len(wanted & keywords(sentence))
            if score > best_score:
                best, best_ref, best_score = sentence, passage.ref, score
    if best_score == 0:
        return CriterionVerdict(
            status="missing", passage="", quote="", rationale="No passage addresses the criterion.", confidence=0.4
        )
    status: Literal["met", "partial"] = "met" if best_score >= 3 else "partial"
    return CriterionVerdict(
        status=status,
        passage=best_ref,
        quote=best,
        rationale="Matched passage in the evidence.",
        confidence=min(0.95, 0.5 + 0.1 * best_score),
    )


def embed_text(text: str) -> list[float]:
    vector = [0.0] * DIMENSIONS
    for word in keywords(text):
        features = [word] + [word[i : i + 3] for i in range(len(word) - 2)]
        for feature in features:
            digest = hashlib.blake2b(feature.encode(), digest_size=8).digest()
            index = int.from_bytes(digest[:4], "big") % DIMENSIONS
            vector[index] += 1.0 if digest[4] & 1 else -1.0
    length = math.sqrt(sum(value * value for value in vector))
    if length == 0:
        vector[0], length = 1.0, 1.0
    return [value / length for value in vector]


class DemoProvider:
    name = "demo"
    embedding_model = DEMO_EMBEDDING_MODEL

    async def generate(self, request: LlmRequest[OutputT]) -> LlmResult[OutputT]:
        started = time.perf_counter()
        if request.output is DocumentExtraction:
            data: object = extract(cast(LlmRequest[DocumentExtraction], request))
        elif request.output is CriterionVerdict and request.criterion:
            passages = request.passages or (Passage(ref="P1", text=request.document),)
            data = evaluate(request.criterion, passages)
        else:
            raise ProviderError("demo_unsupported_request", retryable=False)
        output = cast(OutputT, data)
        prompt = request.instructions + request.document + (request.criterion or "")
        prompt += "".join(p.text for p in request.passages) + "".join(c.text for c in request.candidates)
        return LlmResult(
            data=output,
            model=DEMO_MODEL,
            input_tokens=estimate_tokens(prompt),
            output_tokens=estimate_tokens(output.model_dump_json()),
            latency_ms=round((time.perf_counter() - started) * 1000),
        )

    async def embed(self, texts: list[str], kind: EmbedKind) -> EmbedResult:
        started = time.perf_counter()
        return EmbedResult(
            vectors=[embed_text(text) for text in texts],
            model=DEMO_EMBEDDING_MODEL,
            input_tokens=sum(estimate_tokens(text) for text in texts),
            latency_ms=round((time.perf_counter() - started) * 1000),
        )
