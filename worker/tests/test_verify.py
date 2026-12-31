"""Rule 3.6 required test: quote verification. Mirrors frontend/tests/unit/accreditation.spec.ts."""

import pytest

from worker.llm.schemas import CriterionVerdict
from worker.llm.verify import checked_verdict, verify_quote

SOURCE = "Section 1. The Board approved the plan\non 18 September 2025.  It was published in October."


def test_exact_quote_verifies_across_line_breaks_and_spacing() -> None:
    assert verify_quote("The Board approved the plan on 18 September 2025.", SOURCE)


def test_paraphrase_does_not_verify() -> None:
    assert not verify_quote("The Board formally approved the plan in September 2025.", SOURCE)


def test_empty_quote_never_verifies() -> None:
    assert not verify_quote("   ", SOURCE)


def test_unverified_verdict_becomes_unclear() -> None:
    verdict = CriterionVerdict(status="met", quote="Approved by everyone.", rationale="r", confidence=0.9)
    checked, verified = checked_verdict(verdict, SOURCE)
    assert (checked.status, verified) == ("unclear", False)


def test_missing_without_a_quote_needs_no_verification() -> None:
    verdict = CriterionVerdict(status="missing", quote="", rationale="r", confidence=0.6)
    checked, verified = checked_verdict(verdict, SOURCE)
    assert (checked.status, verified) == ("missing", True)


def test_verified_verdict_keeps_its_status() -> None:
    verdict = CriterionVerdict(status="partial", quote="It was published in October.", rationale="r", confidence=0.7)
    checked, verified = checked_verdict(verdict, SOURCE)
    assert (checked.status, verified) == ("partial", True)


# --- QA pass (phase 11): known bugs, each shown by a strict xfail until the product is fixed ---


@pytest.mark.xfail(
    strict=True,
    reason="QA bug: verify_quote is a raw substring test (worker/worker/llm/verify.py), so a one-letter quote or a "
    "fragment cut mid-word counts as a word-for-word quote and a 'met' verdict keeps its status",
)
def test_fragments_and_single_letters_are_not_word_for_word_quotes() -> None:
    assert not verify_quote("e", SOURCE)
    assert not verify_quote("oard approved the pl", SOURCE)
    verdict = CriterionVerdict(status="met", quote="a", rationale="r", confidence=0.9)
    checked, verified = checked_verdict(verdict, SOURCE)
    assert (checked.status, verified) == ("unclear", False)
