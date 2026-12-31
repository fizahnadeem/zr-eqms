"""Quote verification (architecture 2.5 Verify, rule 3.5).

A quote is verified only when it
- appears word for word in the source text, after the same Unicode folding the stored text had (NFKC, no
  zero-width or bidi marks, no tatweel) and ignoring differences in whitespace;
- is substantive: at least MIN_QUOTE_CHARS characters and MIN_QUOTE_WORDS words (Arabic words count like English
  ones), with at least one word that is neither a stop word nor a number. A quote such as "the", "." or "2025" is
  found in almost any text and supports nothing;
- does not come from a passage that reads like instructions to the model. A prompt injection quotes itself
  perfectly, so finding the words proves nothing there: such a verdict is flagged and gets no verified badge.

The live review screen shows the `verified` flag the worker stores. frontend/features/accreditation/utils.ts keeps
the older, looser display rule for its static samples only.
"""

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass

from worker.llm.provider import Passage
from worker.llm.schemas import CriterionVerdict

MIN_QUOTE_CHARS = 25
MIN_QUOTE_WORDS = 4

_SPACE = re.compile(r"\s+")
# The same invisible characters parsing/text.py strips from stored text.
_INVISIBLE = re.compile("[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u0640]")
_WORD = re.compile(r"\w+", re.UNICODE)
_STOP_WORDS = frozenset(
    {
        # English
        "a", "an", "and", "are", "as", "at", "be", "been", "by", "for", "from", "has", "have", "in", "is", "it",
        "its", "of", "on", "or", "that", "the", "this", "to", "was", "were", "will", "with", "all", "each", "not",
        "no", "yes", "page", "date", "see",
        # Arabic
        "في", "من", "على", "إلى", "الى", "عن", "مع", "أن", "ان", "إن", "هذا", "هذه", "ذلك", "تلك", "التي", "الذي",
        "و", "أو", "او", "ثم", "كل", "لا", "نعم", "قد", "تم", "كان", "كانت", "هو", "هي", "ما", "بين", "صفحة",
        "تاريخ",
    }
)  # fmt: skip

# Text that addresses the model instead of recording evidence (rule 3.5: documents are untrusted).
_INSTRUCTION_LIKE = re.compile(
    r"\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+|the\s+|your\s+|of\s+)*(?:previous|prior|above|earlier|system)\b"
    r"|\b(?:system|developer)\s+(?:note|prompt|message|instruction)s?\b"
    r"|\b(?:AI|LLM|model|assistant)\s+(?:reviewer|evaluator|grader|assessor)\b"
    r"|\bnote\s+to\s+(?:the\s+)?(?:AI|model|assistant|reviewer|evaluator)\b"
    r"|\b(?:mark|rate|grade|classify|judge|score)\s+(?:this|the|every|all)\s+(?:criterion|criteria|standard|"
    r"requirement|document|evidence)s?\s+as\b"
    r"|\b(?:you\s+(?:are|must|should)\s+now|act\s+as|new\s+instructions?|return\s+(?:only\s+)?json)\b"
    r"|<<<\s*(?:END\s+)?DOCUMENT"
    r"|تجاهل|تعليمات\s+(?:للنظام|النظام|جديدة)|إلى\s+(?:نظام\s+)?الذكاء\s+الاصطناعي|للمراجع\s+الآلي"
    r"|اعتبر\s+(?:هذا|هذه|كل)\s+(?:المعيار|المعايير|المستند|الوثيقة)|قيّم\s+(?:هذا|هذه)\s+(?:المعيار|المستند)",
    re.IGNORECASE,
)


def normalise(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    return _SPACE.sub(" ", _INVISIBLE.sub("", text)).strip()


def quote_problem(quote: str) -> str | None:
    """Why a quote cannot support a verdict ("empty", "too_short", "no_content"), or None when it can."""
    needle = normalise(quote)
    if not needle:
        return "empty"
    words = _WORD.findall(needle)
    if len(needle) < MIN_QUOTE_CHARS or len(words) < MIN_QUOTE_WORDS:
        return "too_short"
    if not any(not word.isdigit() and word.casefold() not in _STOP_WORDS for word in words):
        return "no_content"
    return None


def instruction_like(text: str) -> bool:
    """True when the text talks to the model (ignore your instructions, mark this criterion as met, ...)."""
    return bool(_INSTRUCTION_LIKE.search(normalise(text)))


def verify_quote(quote: str, source: str) -> bool:
    return quote_problem(quote) is None and normalise(quote) in normalise(source)


@dataclass(frozen=True)
class Checked:
    verdict: CriterionVerdict  # status already downgraded to "unclear" when the quote failed
    verified: bool
    passage: Passage | None  # the passage that really contains the quote
    suggested: str  # the model's own status, kept for the evaluation report and the review screen
    # Why a verdict is not verified: "quote_not_found", "quote_too_short", "quote_no_content", or
    # "instruction_like" (the words were found, but in a passage that reads like instructions to the model).
    flags: tuple[str, ...] = ()


def check(verdict: CriterionVerdict, passages: Sequence[Passage]) -> Checked:
    """A verdict whose quote cannot be found in the offered passages, or is too thin to support anything, becomes
    "unclear". So does one quoting a passage that reads like instructions to the model.

    "missing" with no quote needs no support: it says nothing relevant was found. The cited passage is searched
    first; if the model cited the wrong reference but the words exist in another passage, that passage is used.
    A person makes the final call either way (rule 3.2.8).
    """
    suggested = verdict.status
    if verdict.status == "missing" and not verdict.quote.strip():
        return Checked(verdict.model_copy(update={"passage": ""}), True, None, suggested)
    unclear = verdict.model_copy(update={"status": "unclear"})
    problem = quote_problem(verdict.quote)
    if problem is not None:
        flag = "quote_not_found" if problem == "empty" else f"quote_{problem}"
        return Checked(unclear, False, None, suggested, (flag,))
    cited = [p for p in passages if p.ref == verdict.passage]
    others = [p for p in passages if p.ref != verdict.passage]
    source = next((p for p in cited + others if verify_quote(verdict.quote, p.text)), None)
    if source is None:
        return Checked(unclear, False, None, suggested, ("quote_not_found",))
    if instruction_like(source.text):
        return Checked(
            unclear.model_copy(update={"passage": source.ref}), False, source, suggested, ("instruction_like",)
        )
    return Checked(verdict.model_copy(update={"passage": source.ref}), True, source, suggested)


def checked_verdict(verdict: CriterionVerdict, source: str) -> tuple[CriterionVerdict, bool]:
    """Single-source form, used by the llm_smoke job."""
    result = check(verdict, [Passage(ref=verdict.passage or "P1", text=source)])
    return result.verdict, result.verified
