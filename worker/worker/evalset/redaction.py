"""Recall evaluation of name stripping (phase 11, rule 3.5): synthetic English and Arabic snippets of the kind
found in quality evidence, each with the names that must go and the words that must stay.

    python -m worker.evalset.redaction            # prints the markdown report

Recall is counted per person (AI review L4): a person counts as removed only when no word of their name survives,
so "Dr. [name] Ali" is a miss, not half a hit. Phone and ID numbers are scored as their own row.

Some cases are expected misses (names with no label, title or signature rule): they are kept in the set so the
reported recall is honest. Every name and number here is invented.
"""

import argparse
from dataclasses import dataclass

from worker.parsing.text import redact


@dataclass(frozen=True)
class RedactionCase:
    id: str
    language: str  # "en" or "ar"
    text: str
    names: tuple[str, ...]  # one entry per person or identifier; no word of it may survive
    kept: tuple[str, ...] = ()  # must survive (bodies, roles, figures)
    kind: str = "name"  # "name" or "identifier" (phone, national ID)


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
    RedactionCase("en-reviewed", "en", "Reviewed by - Bilal A. Siddiqui", ("Bilal Siddiqui",), ()),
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
        "en-list",
        "en",
        "Members present: Faisal Shah, Rabia Aslam, Hamza Javed",
        ("Faisal Shah", "Rabia Aslam", "Hamza Javed"),
    ),  # expected miss: "Members present" is not a name label
    # H3 (AI review 2026-12): titles in any case, three-part names, long names on labelled lines
    RedactionCase(
        "en-title-lower", "en", "Minutes signed by prof. Adeel Raza Khan.", ("Adeel Raza Khan",), ("Minutes",)
    ),
    RedactionCase("en-title-bin", "en", "Chaired by Sheikh Tariq bin Saeed", ("Tariq Saeed",), ("Chaired",)),
    RedactionCase(
        "en-prepared-long",
        "en",
        "Prepared by: Muhammad Ali Hassan Qureshi\nVersion 3",
        ("Muhammad Ali Hassan Qureshi",),
        ("Version 3",),
    ),
    # Review round 3: names that are also common words.
    RedactionCase("en-title-verb-name", "en", "Prof. Will Turner chaired the panel.", ("Will Turner",), ("panel",)),
    RedactionCase("en-title-surname", "en", "Mr. Hall spoke first.", ("Hall",), ("spoke first",)),
    RedactionCase("en-title-word-names", "en", "Dr. Grace Dean reviewed it.", ("Grace Dean",), ("reviewed",)),
    # Arabic
    RedactionCase("ar-abd-prefix", "ar", "ترأس الاجتماع د. عبد الله الحربي", ("عبد الله الحربي",), ("الاجتماع",)),
    RedactionCase("ar-waw-name", "ar", "بحضور د. خالد بن وليد الحربي", ("خالد بن وليد الحربي",), ("بحضور",)),
    RedactionCase("ar-outline", "ar", "ج. التقويم\nد. المعايير المؤسسية", (), ("المعايير المؤسسية", "التقويم")),
    RedactionCase("ar-prepared", "ar", "إعداد: سارة العتيبي\nالتاريخ: ٢٠٢٥/١٠/٠٢", ("سارة العتيبي",), ("التاريخ",)),
    RedactionCase("ar-approved-body", "ar", "اعتماد: مجلس الكلية", (), ("مجلس الكلية",)),
    RedactionCase("ar-name", "ar", "الاسم: محمد القحطاني\nالوظيفة: أستاذ مشارك", ("محمد القحطاني",), ("أستاذ مشارك",)),
    RedactionCase("ar-reviewed", "ar", "راجعه: نورة الشمري", ("نورة الشمري",), ()),
    RedactionCase(
        "ar-signature", "ar", "التوقيع: ____________\nفهد الدوسري\nعميد كلية العلوم", ("فهد الدوسري",), ("عميد",)
    ),
    RedactionCase("ar-title", "ar", "ترأس الجلسة الدكتور خالد المالكي", ("خالد المالكي",), ("ترأس الجلسة",)),
    RedactionCase("ar-instructor", "ar", "مدرس المقرر: ريم الحربي", ("ريم الحربي",), ()),
    RedactionCase("ar-secretary", "ar", "أمين السر: عبدالله الزهراني", ("عبدالله الزهراني",), ()),
    RedactionCase("ar-submitted-dept", "ar", "مقدم من: قسم الرياضيات", (), ("قسم الرياضيات",)),
    RedactionCase(
        "ar-unlabelled", "ar", "قدمت هند السبيعي نتائج الاستبيان للمجلس.", ("هند السبيعي",), ("الاستبيان",)
    ),  # expected miss
    # H3: multi-part names after a title, two people in one line, long names on labelled lines
    RedactionCase(
        "ar-title-long",
        "ar",
        "ترأس الجلسة الدكتور عبدالرحمن بن سعد بن محمد القحطاني بحضور د. منى الحربي",
        ("عبدالرحمن بن سعد بن محمد القحطاني", "منى الحربي"),
        ("ترأس الجلسة", "بحضور"),
    ),
    RedactionCase("ar-title-female", "ar", "قدمت الدكتورة هيا عبدالعزيز الراشد التقرير", ("هيا عبدالعزيز الراشد",)),
    RedactionCase(
        "ar-prepared-long", "ar", "إعداد: فاطمة بنت علي بن حسن الغامدي", ("فاطمة بنت علي بن حسن الغامدي",), ("إعداد",)
    ),
    # Review round 2: words that look like titles or names but are not, and names that end at a verb or a body.
    RedactionCase(
        "en-not-titles",
        "en",
        "Classes ran on MS Teams; ENG 101 and the MR Imaging Lab follow the Prof Development Plan.",
        (),
        ("MS Teams", "ENG 101", "MR Imaging Lab", "Prof Development Plan"),
    ),
    RedactionCase(
        "en-title-verb", "en", "Dr. Ahmed Presented The Annual Report", ("Ahmed",), ("Presented The Annual Report",)
    ),
    RedactionCase(
        "ar-title-verb",
        "ar",
        "الدكتور أحمد عرض نتائج الاستبيان وتمت مناقشة الخطة",
        ("أحمد",),
        ("عرض نتائج الاستبيان", "مناقشة الخطة"),
    ),
    RedactionCase(
        "ar-title-committee", "ar", "الدكتور محمد العتيبي وأعضاء اللجنة", ("محمد العتيبي",), ("وأعضاء اللجنة",)
    ),
    RedactionCase("ar-role-not-name", "ar", "السيدة رئيسة اللجنة افتتحت الجلسة", (), ("رئيسة اللجنة",)),
    # Identifiers (L4)
    RedactionCase("id-phone-gulf", "en", "Call 050 123 4567 today", ("050 123 4567",), ("today",), "identifier"),
    RedactionCase("id-phone-dashes", "en", "Mobile: 055-123-4567", ("055-123-4567",), (), "identifier"),
    RedactionCase("id-phone-pk", "en", "Tel 0300-123-4567", ("0300-123-4567",), (), "identifier"),
    RedactionCase("id-phone-intl", "en", "WhatsApp +966 50 123 4567", ("50 123 4567",), (), "identifier"),
    RedactionCase("id-phone-ar", "ar", "جوال ٠٥٠ ١٢٣ ٤٥٦٧ للتواصل", ("٠٥٠ ١٢٣ ٤٥٦٧",), ("للتواصل",), "identifier"),
    RedactionCase("id-national", "en", "ID 1023 456 789 on file", ("1023 456 789",), ("on file",), "identifier"),
    RedactionCase("id-iqama", "en", "Iqama 2-345-678-901", ("2-345-678-901",), (), "identifier"),
    RedactionCase("id-national-ar", "ar", "هوية ١٠٢٣ ٤٥٦ ٧٨٩", ("١٠٢٣ ٤٥٦ ٧٨٩",), (), "identifier"),
    RedactionCase(
        "id-not-figures",
        "en",
        "Enrolment 2024-2025 rose to 1,250 students; code CS-101-2025.",
        (),
        ("2024-2025", "1,250", "CS-101-2025"),
        "identifier",
    ),
    RedactionCase(
        "id-not-dates-or-runs",
        "en",
        "Meeting on 01-02-2025 10:30; held 05.03.2025 14 members attended; weeks 01 02 03 04 05; "
        "grades: 090 085 078 092; version 01.02.03.04.05",
        (),
        ("01-02-2025 10:30", "05.03.2025 14", "01 02 03 04 05", "090 085 078 092", "01.02.03.04.05"),
        "identifier",
    ),
    RedactionCase(
        "id-not-amounts",
        "en",
        "Budget 1 234 567 890 SAR for 1 100 200 300 students; Ref 1234 567 890",
        (),
        ("1 234 567 890", "1 100 200 300", "1234 567 890"),
        "identifier",
    ),
    RedactionCase(
        "id-not-arabic-figures",
        "ar",
        "العدد ٠٥ ٠٦ ٢٠٢٥ ١٢ طالبا، وعدد الطلاب ١٢٣٤ ٥٦٧ ٨٩٠",
        (),
        ("٠٥ ٠٦ ٢٠٢٥ ١٢", "١٢٣٤ ٥٦٧ ٨٩٠"),
        "identifier",
    ),
    # Review round 3: no context word, or the context word further away.
    RedactionCase(
        "phone-shape-only",
        "en",
        "Staff list\nMobile\n055 1234567 and 011 467 1234",
        ("055 1234567", "011 467 1234"),
        ("Staff list",),
        "identifier",
    ),
    RedactionCase(
        "id-shape-checked",
        "en",
        "Student 1023 456 781 enrolled; Ref 2987 654 321",
        ("1023 456 781",),
        ("2987 654 321",),
        "identifier",
    ),
)


def _survives(entry: str, cleaned: str, kind: str) -> bool:
    """Whether any part of one person's name (initials aside) or one identifier is still in the text."""
    if kind == "identifier":
        return any(group in cleaned for group in entry.replace("-", " ").split() if len(group) >= 3)
    parts = [part for part in entry.split() if len(part.rstrip(".")) > 1 and part not in _CONNECTORS]
    return any(part in cleaned for part in parts)


_CONNECTORS = frozenset({"bin", "binti", "bint", "ibn", "بن", "بنت", "ابن"})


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
    """Per-person recall for English and Arabic names, and recall over phone and ID numbers ("identifiers")."""
    result: dict[str, Score] = {}
    groups = {
        "en": [c for c in cases if c.language == "en" and c.kind == "name"],
        "ar": [c for c in cases if c.language == "ar" and c.kind == "name"],
        "identifiers": [c for c in cases if c.kind == "identifier"],
    }
    for language, group in groups.items():
        names = removed = kept_total = kept_lost = 0
        missed: list[str] = []
        for case in group:
            cleaned, _ = redact(case.text)
            gone = [name for name in case.names if not _survives(name, cleaned, case.kind)]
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
        "| Set | People / numbers | Removed | Recall | Words that must stay | Lost | Cases with a miss |",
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
