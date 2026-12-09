"""Recall evaluation of name stripping (phase 11, rule 3.5): synthetic English and Arabic snippets of the kind
found in quality evidence, each with the names that must go and the words that must stay.

    python -m worker.evalset.redaction            # prints the markdown report

Some cases are expected misses (names with no label, title or signature rule): they are kept in the set so the
reported recall is honest. Every name here is invented.
"""

import argparse
from dataclasses import dataclass

from worker.parsing.text import redact


@dataclass(frozen=True)
class RedactionCase:
    id: str
    language: str  # "en" or "ar"
    text: str
    names: tuple[str, ...]  # must not survive
    kept: tuple[str, ...] = ()  # must survive (bodies, roles, figures)


CASES: tuple[RedactionCase, ...] = (
    # English
    RedactionCase("en-prepared", "en", "Prepared by: Sana Iqbal\nDate: 2025-10-02", ("Sana Iqbal",), ("2025-10-02",)),
    RedactionCase(
        "en-approved-on", "en", "Approved by: Omar Farooq on 12 May 2025", ("Omar Farooq",), ("12 May 2025",)
    ),
    RedactionCase("en-approved-body", "en", "Approved by: Academic Council", (), ("Academic Council",)),
    RedactionCase(
        "en-name-field",
        "en",
        "Name: Hira Baig\nDesignation: Assistant Professor",
        ("Hira Baig",),
        ("Assistant Professor",),
    ),
    RedactionCase("en-reviewed", "en", "Reviewed by - Bilal A. Siddiqui", ("Bilal", "Siddiqui"), ()),
    RedactionCase("en-instructor", "en", "Course instructor: Maryam Khalid (CS101)", ("Maryam Khalid",), ("CS101",)),
    RedactionCase(
        "en-signature-rule",
        "en",
        "Recommendations accepted.\n______________\nImran Haider\nDirector QEC",
        ("Imran Haider",),
        ("Director QEC",),
    ),
    RedactionCase("en-signature-word", "en", "Signature\nNadia Rauf\nDean of Engineering", ("Nadia Rauf",), ("Dean",)),
    RedactionCase("en-title", "en", "The audit was led by Dr. Kamran Ali.", ("Kamran Ali",), ("audit",)),
    RedactionCase("en-chair", "en", "Chairperson: Zainab Malik\nQuorum: 7 of 9", ("Zainab Malik",), ("7 of 9",)),
    RedactionCase("en-secretary", "en", "Minute taker: Usman Tariq", ("Usman Tariq",), ()),
    RedactionCase("en-submitted-dept", "en", "Submitted by: Department of Physics", (), ("Department of Physics",)),
    RedactionCase(
        "en-unlabelled", "en", "Ayesha Noor presented the survey results to the board.", ("Ayesha Noor",), ("survey",)
    ),  # expected miss
    RedactionCase(
        "en-list", "en", "Members present: Faisal Shah, Rabia Aslam, Hamza Javed", ("Faisal Shah", "Rabia Aslam")
    ),  # expected miss: "Members present" is not a name label
    # Arabic
    RedactionCase("ar-prepared", "ar", "إعداد: سارة العتيبي\nالتاريخ: ٢٠٢٥/١٠/٠٢", ("سارة", "العتيبي"), ("التاريخ",)),
    RedactionCase("ar-approved-body", "ar", "اعتماد: مجلس الكلية", (), ("مجلس الكلية",)),
    RedactionCase(
        "ar-name", "ar", "الاسم: محمد القحطاني\nالوظيفة: أستاذ مشارك", ("محمد", "القحطاني"), ("أستاذ مشارك",)
    ),
    RedactionCase("ar-reviewed", "ar", "راجعه: نورة الشمري", ("نورة", "الشمري"), ()),
    RedactionCase(
        "ar-signature", "ar", "التوقيع: ____________\nفهد الدوسري\nعميد كلية العلوم", ("فهد الدوسري",), ("عميد",)
    ),
    RedactionCase("ar-title", "ar", "ترأس الجلسة الدكتور خالد المالكي", ("خالد",), ("ترأس الجلسة",)),
    RedactionCase("ar-instructor", "ar", "مدرس المقرر: ريم الحربي", ("ريم", "الحربي"), ()),
    RedactionCase("ar-secretary", "ar", "أمين السر: عبدالله الزهراني", ("عبدالله", "الزهراني"), ()),
    RedactionCase("ar-submitted-dept", "ar", "مقدم من: قسم الرياضيات", (), ("قسم الرياضيات",)),
    RedactionCase(
        "ar-unlabelled", "ar", "قدمت هند السبيعي نتائج الاستبيان للمجلس.", ("هند", "السبيعي"), ("الاستبيان",)
    ),  # expected miss
)


@dataclass(frozen=True)
class Score:
    language: str
    names: int
    removed: int
    kept_total: int
    kept_lost: int
    missed_cases: tuple[str, ...]

    @property
    def recall(self) -> float:
        return self.removed / self.names if self.names else 1.0


def score(cases: tuple[RedactionCase, ...] = CASES) -> dict[str, Score]:
    result: dict[str, Score] = {}
    for language in ("en", "ar"):
        names = removed = kept_total = kept_lost = 0
        missed: list[str] = []
        for case in (c for c in cases if c.language == language):
            cleaned, _ = redact(case.text)
            gone = [name for name in case.names if name not in cleaned]
            names += len(case.names)
            removed += len(gone)
            if len(gone) < len(case.names):
                missed.append(case.id)
            kept_total += len(case.kept)
            kept_lost += sum(1 for word in case.kept if word not in cleaned)
        result[language] = Score(language, names, removed, kept_total, kept_lost, tuple(missed))
    return result


def report(scores: dict[str, Score]) -> str:
    lines = [
        "| Language | Names | Removed | Recall | Words that must stay | Lost | Cases with a miss |",
        "|---|---|---|---|---|---|---|",
    ]
    for s in scores.values():
        lines.append(
            f"| {s.language} | {s.names} | {s.removed} | {s.recall:.0%} | {s.kept_total} | {s.kept_lost} | "
            f"{', '.join(s.missed_cases) or 'none'} |"
        )
    return "\n".join(lines)


def main() -> None:
    argparse.ArgumentParser(description=__doc__).parse_args()
    print(report(score()))


if __name__ == "__main__":
    main()
