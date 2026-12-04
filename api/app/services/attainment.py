"""Outcome attainment (OBE-2). Pure functions, exact arithmetic: the source of truth for every attainment number.

The method, step by step (docs/features/outcomes.md, "How attainment is calculated"; the worked example in
docs/evaluation/attainment-worked-example.md is checked against these functions in tests):

1. Student CLO score: the mean of a student's marks (percent) on the assessments mapped to that CLO.
   A student with three quiz marks on CLO1 counts once, with their average.
2. CLO attainment: the share of students whose CLO score is at or above the programme's pass threshold
   (default 50%). The CLO is "attained" when that share reaches the CLO's target (default 70%).
3. Course PLO attainment: the mean of the course's CLO attainments for the CLOs mapped to that PLO, weighted
   by the mapping level (low 1, medium 2, high 3). CLOs without marks are left out, not counted as zero.
4. Programme PLO attainment: the same weighted mean over every mapped CLO with marks in every course of the
   programme (pooled by CLO, not an average of course averages). The PLO is attained when it reaches its target.
5. Trend: step 4 for the courses of one term at a time.

Everything is computed with fractions; rounding (half up, one decimal) happens only in `rounded()`, for display.
"""

from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from fractions import Fraction

DEFAULT_PASS_THRESHOLD = 50
DEFAULT_TARGET = 70


@dataclass(frozen=True)
class Mark:
    clo: str  # any stable CLO key (its id in the service, its code in tests)
    student: str
    percent: Fraction


@dataclass(frozen=True)
class CloResult:
    students: int
    attained: int
    percent: Fraction  # attained / students * 100


@dataclass(frozen=True)
class WeightedClo:
    """One CLO's contribution to a PLO: its attainment and its mapping level (1-3)."""

    clo: str
    level: int


def student_scores(marks: Iterable[Mark]) -> dict[str, dict[str, Fraction]]:
    """Step 1. {clo: {student: mean percent}}."""
    collected: dict[str, dict[str, list[Fraction]]] = defaultdict(lambda: defaultdict(list))
    for mark in marks:
        collected[mark.clo][mark.student].append(mark.percent)
    return {
        clo: {student: sum(values, Fraction(0)) / len(values) for student, values in students.items()}
        for clo, students in collected.items()
    }


def clo_attainment(marks: Iterable[Mark], threshold: int = DEFAULT_PASS_THRESHOLD) -> dict[str, CloResult]:
    """Step 2. CLOs with no marks are absent from the result."""
    return clo_attainment_from_scores(student_scores(marks), threshold)


def clo_attainment_from_scores(
    scores_by_clo: Mapping[str, Mapping[str, Fraction]], threshold: int = DEFAULT_PASS_THRESHOLD
) -> dict[str, CloResult]:
    """Step 2 from step 1's output (the service computes step 1 in SQL as exact sums and counts)."""
    results: dict[str, CloResult] = {}
    for clo, scores in scores_by_clo.items():
        if not scores:
            continue
        attained = sum(1 for score in scores.values() if score >= threshold)
        results[clo] = CloResult(len(scores), attained, Fraction(attained * 100, len(scores)))
    return results


def weighted_plo(results: Mapping[str, CloResult], links: Iterable[WeightedClo]) -> Fraction | None:
    """Steps 3 and 4. None when no mapped CLO has marks yet (shown as "no data", never as 0%)."""
    total = Fraction(0)
    weight = 0
    for link in links:
        result = results.get(link.clo)
        if result is None or link.level <= 0:
            continue
        total += result.percent * link.level
        weight += link.level
    return total / weight if weight else None


def mean(values: Iterable[Fraction]) -> Fraction | None:
    """Trend: the plain mean of the PLO figures that have data."""
    collected = list(values)
    return sum(collected, Fraction(0)) / len(collected) if collected else None


def rounded(value: Fraction | None, places: int = 1) -> float | None:
    """Half up, for display only: 62.25 -> 62.3, 62.24 -> 62.2."""
    if value is None:
        return None
    exact = Decimal(value.numerator) / Decimal(value.denominator)
    return float(exact.quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP))
