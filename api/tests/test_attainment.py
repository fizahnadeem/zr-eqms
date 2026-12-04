"""OBE-2 attainment rules (rule 3.6: attainment calculations), no database. The expected numbers are the
hand-worked ones in docs/evaluation/attainment-worked-example.md, from tests/data/marks-*.csv."""

import csv
from fractions import Fraction
from pathlib import Path

from app.services.attainment import (
    Mark,
    WeightedClo,
    clo_attainment,
    mean,
    rounded,
    student_scores,
    weighted_plo,
)

DATA = Path(__file__).parent / "data"


def marks(name: str) -> list[Mark]:
    with (DATA / name).open(encoding="utf-8") as handle:
        return [
            Mark(f"{row['course_code']} {row['clo_code']}", row["student_id"], Fraction(row["mark_percent"]))
            for row in csv.DictReader(handle)
        ]


ALL = marks("marks-cs101.csv") + marks("marks-cs201.csv")
RESULTS = clo_attainment(ALL, threshold=50)
# The mapping in samples/outcomes/program.json.
PLO1 = [WeightedClo("CS101 CLO1", 3), WeightedClo("CS101 CLO2", 1)]
PLO2 = [WeightedClo("CS101 CLO2", 2), WeightedClo("CS201 CLO1", 3)]
PLO3 = [WeightedClo("CS201 CLO2", 2), WeightedClo("CS201 CLO3", 1)]


def test_student_score_is_the_mean_of_their_marks_and_a_missing_mark_is_not_zero() -> None:
    scores = student_scores(ALL)["CS101 CLO1"]
    assert scores == {"S01": 70, "S02": 45, "S03": 50, "S04": 90, "S05": 25}


def test_clo_attainment_matches_the_worked_example() -> None:
    assert {clo: (r.attained, r.students, rounded(r.percent)) for clo, r in RESULTS.items()} == {
        "CS101 CLO1": (3, 5, 60.0),  # S03 at exactly 50 counts
        "CS101 CLO2": (4, 5, 80.0),  # S02 at 49.5 does not
        "CS201 CLO1": (2, 4, 50.0),
        "CS201 CLO2": (2, 3, 66.7),  # S06 has no project mark: not counted
    }
    assert "CS201 CLO3" not in RESULTS  # no marks: no attainment, not 0%


def test_course_plo_attainment_is_level_weighted() -> None:
    assert rounded(weighted_plo(RESULTS, PLO1)) == 65.0  # (60*3 + 80*1) / 4
    assert rounded(weighted_plo(RESULTS, PLO2[:1])) == 80.0
    assert rounded(weighted_plo(RESULTS, PLO2[1:])) == 50.0
    assert rounded(weighted_plo(RESULTS, PLO3)) == 66.7  # CLO3 left out, not counted as 0


def test_programme_plo_pools_clos_rather_than_averaging_courses() -> None:
    assert weighted_plo(RESULTS, PLO2) == 62  # (80*2 + 50*3) / 5, exactly
    assert mean([Fraction(80), Fraction(50)]) == 65  # what an average of course figures would give instead


def test_term_trend_is_the_mean_of_the_terms_plo_figures() -> None:
    fall = mean([weighted_plo(RESULTS, PLO1), weighted_plo(RESULTS, PLO2[:1])])  # type: ignore[list-item]
    spring = mean([weighted_plo(RESULTS, PLO2[1:]), weighted_plo(RESULTS, PLO3)])  # type: ignore[list-item]
    assert (rounded(fall), rounded(spring)) == (72.5, 58.3)


def test_no_data_is_none_and_rounding_is_half_up_at_the_end_only() -> None:
    assert weighted_plo(RESULTS, [WeightedClo("CS201 CLO3", 3)]) is None
    assert weighted_plo(RESULTS, [WeightedClo("CS101 CLO1", 0)]) is None
    assert rounded(None) is None
    assert rounded(Fraction(12425, 200)) == 62.1  # 62.125 -> 62.1 (one decimal)
    assert rounded(Fraction(249, 4)) == 62.3  # 62.25 -> 62.3, half up (not to even)
    assert rounded(Fraction(200, 3)) == 66.7
    # Targets compare the exact value: 69.96 is below a 70% target even though it shows as 70.0.
    assert Fraction(6996, 100) < 70 and rounded(Fraction(6996, 100)) == 70.0


def test_threshold_is_a_setting() -> None:
    assert clo_attainment(ALL, threshold=45)["CS101 CLO1"].attained == 4  # S02 at 45 now counts
