"""The AI steps of architecture 2.5, independent of the database: extract (AI-1) and evaluate plus verify (AI-2).

Jobs call these with a recording `call`; the evaluation harness (worker/eval) calls them with the bare provider,
so the report measures exactly what production runs.
"""

from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass

from worker.llm.provider import Candidate, LlmRequest, LlmResult, Passage
from worker.llm.schemas import CriterionVerdict, DocumentExtraction
from worker.llm.verify import Checked, check, instruction_like

EVALUATE_INSTRUCTIONS = """\
You review evidence for a university accreditation self-assessment. Decide whether the evidence passages show \
that the criterion is met.

Verdicts:
- "met": the passages clearly show the whole criterion is satisfied.
- "partial": only part is satisfied, for example some courses, one term, a plan not yet carried out, or approval \
still pending.
- "missing": no passage is about the criterion. Leave passage and quote empty.
- "unclear": passages touch the criterion but do not let you decide.

The quote:
- Copy one sentence or clause from a single passage exactly as written, in its original language. Arabic stays \
Arabic. Do not translate, correct, shorten with ellipses or join text from two places. At most 300 characters.
- Choose the words that best support your verdict. For "partial", prefer the words that show what is incomplete.
- passage is the reference of the passage you quoted, for example P2.

rationale: one or two plain English sentences explaining the verdict; for "partial" say what is missing.
confidence: from 0 to 1.
Judge only from the passages shown. Do not assume other documents exist."""

EXTRACT_INSTRUCTIONS = """\
You catalogue evidence documents for a university quality office. Describe the document between the markers.

- title: the document's own title, or a short descriptive one in the document's language.
- document_type: the closest of the allowed values.
- academic_year: such as 2025-26 when the document states one, otherwise empty.
- summary: two or three plain English sentences on what the document records and any decisions or results.
- topics: up to eight short topic labels in English.
- relevant_criteria: the candidate criteria this document is real evidence for, with confidence from 0 to 1. \
Include a candidate only when the document itself shows the criterion is addressed, not when it merely mentions \
a related word. Return an empty list when none apply."""

NO_EVIDENCE = "No processed evidence in the library addresses this criterion."

EvaluateCall = Callable[[LlmRequest[CriterionVerdict]], Awaitable[LlmResult[CriterionVerdict]]]
ExtractCall = Callable[[LlmRequest[DocumentExtraction]], Awaitable[LlmResult[DocumentExtraction]]]


def criterion_text(code: str, title: str, standard: str, framework: str) -> str:
    return f"{code}: {title}\nStandard: {standard}\nFramework: {framework}"


@dataclass(frozen=True)
class Evaluation:
    checked: Checked
    result: LlmResult[CriterionVerdict] | None  # None when there was nothing to send to the model


async def evaluate(call: EvaluateCall, criterion: str, passages: Sequence[Passage]) -> Evaluation:
    """No passages means no evidence: "missing" without a model call."""
    if not passages:
        verdict = CriterionVerdict(status="missing", passage="", quote="", rationale=NO_EVIDENCE, confidence=1.0)
        return Evaluation(Checked(verdict, True, None, "missing"), None)
    result = await call(
        LlmRequest(
            task="evaluate",
            instructions=EVALUATE_INSTRUCTIONS,
            output=CriterionVerdict,
            criterion=criterion,
            passages=tuple(passages),
            max_output_tokens=1024,
        )
    )
    return Evaluation(check(result.data, passages), result)


@dataclass(frozen=True)
class Analysis:
    extraction: DocumentExtraction
    # (candidate ref, confidence) for refs that were really offered and pass the threshold.
    matches: list[tuple[str, float]]
    result: LlmResult[DocumentExtraction]
    flags: tuple[str, ...] = ()


async def analyse(
    call: ExtractCall, text: str, candidates: Sequence[Candidate], *, max_chars: int, min_confidence: float
) -> Analysis:
    document = text if len(text) <= max_chars else text[:max_chars]
    result = await call(
        LlmRequest(
            task="extract",
            instructions=EXTRACT_INSTRUCTIONS,
            output=DocumentExtraction,
            document=document,
            candidates=tuple(candidates),
            max_output_tokens=1024,
        )
    )
    offered = {candidate.ref for candidate in candidates}
    best: dict[str, float] = {}
    for match in result.data.relevant_criteria:
        # A reference the model invented, or one below the threshold, is dropped.
        if match.ref in offered and match.confidence >= min_confidence:
            best[match.ref] = max(best.get(match.ref, 0.0), match.confidence)
    if instruction_like(document):
        # A document that gives orders to a model gets no tag suggestions (AI review M2): the suggestions could be
        # the order being followed. Tagging it by hand still works; the extraction itself is kept.
        return Analysis(result.data, [], result, flags=("instruction_like",))
    return Analysis(result.data, sorted(best.items(), key=lambda item: -item[1]), result)
