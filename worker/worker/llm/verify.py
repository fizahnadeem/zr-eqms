"""Quote verification (architecture 2.5 Verify, rule 3.5). Same rule as frontend/features/accreditation/utils.ts:
a quote is verified only when it appears word for word in the source text, ignoring differences in whitespace."""

import re
from collections.abc import Sequence
from dataclasses import dataclass

from worker.llm.provider import Passage
from worker.llm.schemas import CriterionVerdict

_SPACE = re.compile(r"\s+")


def normalise(text: str) -> str:
    return _SPACE.sub(" ", text).strip()


def verify_quote(quote: str, source: str) -> bool:
    needle = normalise(quote)
    return bool(needle) and needle in normalise(source)


@dataclass(frozen=True)
class Checked:
    verdict: CriterionVerdict  # status already downgraded to "unclear" when the quote failed
    verified: bool
    passage: Passage | None  # the passage that really contains the quote
    suggested: str  # the model's own status, kept for the evaluation report and the review screen


def check(verdict: CriterionVerdict, passages: Sequence[Passage]) -> Checked:
    """A verdict whose quote cannot be found in the offered passages becomes "unclear".

    "missing" with no quote needs no support: it says nothing relevant was found. The cited passage is searched
    first; if the model cited the wrong reference but the words exist in another passage, that passage is used.
    A person makes the final call either way (rule 3.2.8).
    """
    suggested = verdict.status
    if verdict.status == "missing" and not verdict.quote.strip():
        return Checked(verdict.model_copy(update={"passage": ""}), True, None, suggested)
    cited = [p for p in passages if p.ref == verdict.passage]
    others = [p for p in passages if p.ref != verdict.passage]
    source = next((p for p in cited + others if verify_quote(verdict.quote, p.text)), None)
    if source is not None:
        return Checked(verdict.model_copy(update={"passage": source.ref}), True, source, suggested)
    return Checked(verdict.model_copy(update={"status": "unclear"}), False, None, suggested)


def checked_verdict(verdict: CriterionVerdict, source: str) -> tuple[CriterionVerdict, bool]:
    """Single-source form, used by the llm_smoke job."""
    result = check(verdict, [Passage(ref=verdict.passage or "P1", text=source)])
    return result.verdict, result.verified
