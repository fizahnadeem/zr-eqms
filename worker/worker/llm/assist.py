"""AI-4, phase 11: the assistant's answers and the drafting of self-study sections and course-report narratives.

Independent of the database, like pipeline.py: the assistant listener calls these with a recording `call`, and the
evaluation set calls them with the bare provider. Every citation is checked like a verdict quote (verify.py): it
must appear word for word in the passage it names, or in another offered passage. Unverified citations are dropped;
an answer left with none is withheld. Evidence codes in a draft must be ones offered; others become "[?]". Numbers in
a course-report narrative or a dashboard digest must all appear in the figures given, or the text is withheld.
Nothing here is stored, and nothing is approved or saved without a person.
"""

import re
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from typing import Literal

from worker.llm.provider import LlmRequest, LlmResult, Passage
from worker.llm.schemas import AssistantAnswer, Citation, DraftText
from worker.llm.verify import verify_quote

Locale = Literal["en", "ar"]
LANGUAGE = {"en": "English", "ar": "Arabic"}

ASK_INSTRUCTIONS = """\
You help a university quality office find things in its own evidence. Answer the question only from the passages \
shown, in {language}, in at most five sentences. If the passages do not answer it, return an empty answer and no \
citations. For every statement, cite the passage it comes from: copy a sentence or clause from that passage exactly \
as written, in its original language, at most 300 characters, and give the passage reference (for example P2). \
Never invent facts, names, numbers or documents."""

SELF_STUDY_INSTRUCTIONS = """\
You draft one section of a university's accreditation self-study, for a person to edit. Write in {language}, at \
most 250 words, describing how the passages show the criterion is addressed and what seems missing. After each \
claim, put the evidence code of its passage in brackets, for example (EV-004); the code is the first word of the \
passage label. Use only codes shown in the labels. Also return citations: an exact sentence or clause from each \
passage you relied on, with its reference (for example P2). Never invent evidence."""

REPORT_INSTRUCTIONS = """\
You turn the computed figures of a course into a short narrative for the course report, for a person to edit. \
Write in {language}, at most 200 words. Use only the numbers given, exactly as written; do not round, add or \
compute new numbers. Say which outcomes were attained and which were not. No citations are needed."""

DIGEST_INSTRUCTIONS = """\
You write a short weekly digest for a university quality office from the signals listed, for a person to read. \
Write in {language}, at most 120 words, most urgent first, and suggest what to look at first. Use only the numbers \
and record codes given, exactly as written; do not round, add or compute new numbers. No citations are needed."""

_CODE = re.compile(r"\bEV-\d{3,6}\b")
_NUMBER = re.compile(r"\d+(?:[.,]\d+)?")


@dataclass(frozen=True)
class Source:
    ref: str
    label: str  # "EV-004 p.2"
    quote: str

    @property
    def code(self) -> str:
        return self.label.split(" ", 1)[0]


@dataclass(frozen=True)
class Outcome:
    status: Literal["answered", "drafted", "no_evidence", "unsupported", "rejected"]
    text: str = ""
    sources: tuple[Source, ...] = ()
    dropped: int = 0  # citations or codes that failed the check
    model: str = "none"
    tokens: tuple[int, int] = (0, 0)
    notes: tuple[str, ...] = field(default_factory=tuple)


def verified_sources(citations: Sequence[Citation], passages: Sequence[Passage]) -> tuple[list[Source], int]:
    """Citations whose quote is word for word in the named passage, or else in another offered one."""
    kept: list[Source] = []
    dropped = 0
    for citation in citations:
        named = [p for p in passages if p.ref == citation.passage]
        others = [p for p in passages if p.ref != citation.passage]
        source = next((p for p in named + others if verify_quote(citation.quote, p.text)), None)
        if source is None:
            dropped += 1
        elif all(s.quote != citation.quote.strip() for s in kept):
            kept.append(Source(source.ref, source.label, citation.quote.strip()))
    return kept, dropped


async def answer(
    call: Callable[[LlmRequest[AssistantAnswer]], Awaitable[LlmResult[AssistantAnswer]]],
    question: str,
    passages: Sequence[Passage],
    locale: Locale,
) -> Outcome:
    if not passages:
        return Outcome("no_evidence")
    request = LlmRequest(
        task="assist",
        instructions=ASK_INSTRUCTIONS.format(language=LANGUAGE[locale]),
        output=AssistantAnswer,
        question=question,
        passages=tuple(passages),
        max_output_tokens=1024,
    )
    result = await call(request)
    tokens = (result.input_tokens, result.output_tokens)
    sources, dropped = verified_sources(result.data.citations, passages)
    if not result.data.answer.strip():
        return Outcome("no_evidence", model=result.model, tokens=tokens)
    if not sources:
        return Outcome("unsupported", dropped=dropped, model=result.model, tokens=tokens)
    return Outcome("answered", result.data.answer.strip(), tuple(sources), dropped, result.model, tokens)


async def draft_self_study(
    call: Callable[[LlmRequest[DraftText]], Awaitable[LlmResult[DraftText]]],
    criterion: str,
    passages: Sequence[Passage],
    locale: Locale,
) -> Outcome:
    if not passages:
        return Outcome("no_evidence")
    request = LlmRequest(
        task="draft",
        instructions=SELF_STUDY_INSTRUCTIONS.format(language=LANGUAGE[locale]),
        output=DraftText,
        criterion=criterion,
        passages=tuple(passages),
        max_output_tokens=2048,
    )
    result = await call(request)
    tokens = (result.input_tokens, result.output_tokens)
    sources, dropped = verified_sources(result.data.citations, passages)
    offered = {p.label.split(" ", 1)[0] for p in passages}
    unknown = [code for code in _CODE.findall(result.data.text) if code not in offered]
    text = _CODE.sub(lambda m: m.group(0) if m.group(0) in offered else "[?]", result.data.text).strip()
    if not text:
        return Outcome("no_evidence", model=result.model, tokens=tokens)
    return Outcome("drafted", text, tuple(sources), dropped + len(unknown), result.model, tokens)


async def draft_course_report(
    call: Callable[[LlmRequest[DraftText]], Awaitable[LlmResult[DraftText]]],
    facts: str,
    locale: Locale,
) -> Outcome:
    return await _figures_only(call, REPORT_INSTRUCTIONS, facts, locale)


async def draft_digest(
    call: Callable[[LlmRequest[DraftText]], Awaitable[LlmResult[DraftText]]],
    facts: str,
    locale: Locale,
) -> Outcome:
    """The dashboard digest: the same number check as a course narrative, over the dashboard's signals."""
    return await _figures_only(call, DIGEST_INSTRUCTIONS, facts, locale)


async def _figures_only(
    call: Callable[[LlmRequest[DraftText]], Awaitable[LlmResult[DraftText]]],
    instructions: str,
    facts: str,
    locale: Locale,
) -> Outcome:
    request = LlmRequest(
        task="draft",
        instructions=instructions.format(language=LANGUAGE[locale]),
        output=DraftText,
        document=facts,
        max_output_tokens=1024,
    )
    result = await call(request)
    tokens = (result.input_tokens, result.output_tokens)
    given = set(_NUMBER.findall(facts))
    invented = [n for n in _NUMBER.findall(result.data.text) if n not in given]
    if invented:
        return Outcome("rejected", dropped=len(invented), model=result.model, tokens=tokens)
    return Outcome("drafted", result.data.text.strip(), (), 0, result.model, tokens)
