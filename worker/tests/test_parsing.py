"""Parsing and OCR on synthetic English and Arabic files (phase 4 exit test: "Arabic and English files processed")."""

import difflib
import io
import zipfile
from functools import cache

import pytest

from tests.make_samples import AR_SCAN, EN_SCAN, SAMPLES, build
from worker.parsing import extract
from worker.parsing.errors import ParseError
from worker.parsing.extract import extract_pages
from worker.parsing.sniff import detect
from worker.parsing.text import detect_language, normalize, prepare, redact, split


@cache
def files() -> dict[str, bytes]:
    return build()


@cache
def processed(name: str) -> tuple[str, str | None, bool]:
    _, pages = extract_pages(files()[name])
    prepared = prepare(pages)
    return "\n".join(chunk.text for chunk in prepared.chunks), prepared.language, any(page.ocr for page in pages)


@pytest.mark.parametrize("sample", SAMPLES, ids=lambda sample: sample.name)
def test_each_sample_yields_its_text_language_and_scan_flag(sample) -> None:  # type: ignore[no-untyped-def]
    text, language, scanned = processed(sample.name)
    assert language == sample.language
    assert scanned is sample.scanned
    missing = [phrase for phrase in sample.phrases if phrase not in text]
    assert not missing, f"{sample.name}: {len(missing)} of {len(sample.phrases)} phrases not found"


@pytest.mark.parametrize(("name", "lines", "floor"), [("en-scan.png", EN_SCAN, 0.95), ("ar-scan.pdf", AR_SCAN, 0.75)])
def test_ocr_character_accuracy(name: str, lines: list[str], floor: float) -> None:
    """Similarity of OCR output to the known text. Arabic has a lower floor: Tesseract's Arabic model is weaker."""
    text, _, _ = processed(name)
    expected = " ".join(lines)
    ratio = difflib.SequenceMatcher(None, " ".join(text.split()), expected).ratio()
    assert ratio >= floor, f"{name}: accuracy {ratio:.2f} below {floor}"


def test_identifiers_are_removed_before_storage() -> None:
    text, _, _ = processed("en-policy.pdf")
    assert "alnoor.example" not in text and "1234567" not in text
    assert text.count("[email]") == 1 and "[phone]" in text and "[id-number]" in text
    arabic, _, _ = processed("ar-minutes.pdf")
    assert "alnoor.example" not in arabic and "[email]" in arabic


def test_redaction_shapes() -> None:
    cases = {
        "Call 0300-1234567 today": "[phone]",
        "QID 28763412345 on file": "[id-number]",
        "IBAN PK36 SCBL 0000 0011 2345 6702": "[account]",
        "Emirates ID 784-1990-1234567-1": "[id-number]",
        "هاتف +٩٦٦ ٥٠ ١٢٣ ٤٥٦٧": "[phone]",
    }
    for raw, marker in cases.items():
        cleaned, count = redact(raw)
        assert marker in cleaned and count == 1, raw
    kept = "Attainment was 72% in 2025 for 38 courses; PLO 3 target 70."
    assert redact(kept) == (kept, 0)


def test_names_after_a_title_are_removed() -> None:
    cleaned, count = redact("Signed by Dr. Ayesha Rahman and Prof. J. Malik on behalf of the Board.")
    assert cleaned == "Signed by Dr. [name] and Prof. [name] on behalf of the Board." and count == 2
    arabic, count = redact("ترأس الاجتماع الدكتور خالد العتيبي بحضور د. منى")
    assert "خالد" not in arabic and "منى" not in arabic and count == 2
    assert arabic.startswith("ترأس الاجتماع الدكتور [name]")
    # Titles without a following capitalised name, and ordinary capitalised words, are left alone.
    kept = "The Dean and the Quality Enhancement Cell met. Mr Chair asked for minutes."
    assert redact("The Dean and the Quality Enhancement Cell met.") == (
        "The Dean and the Quality Enhancement Cell met.",
        0,
    )
    assert "[name]" in redact(kept)[0]


def test_mirrored_brackets_in_arabic_text_layers_are_restored() -> None:
    assert normalize("جامعة النور )عينة(") == "جامعة النور (عينة)"
    assert normalize("Policy (draft)") == "Policy (draft)"
    text, _, _ = processed("ar-minutes.pdf")
    assert "(عينة)" in text


def test_language_detection() -> None:
    assert detect_language("The quality committee approved the plan for the program.") == "en"
    assert detect_language("وافقت اللجنة على مصفوفة ربط مخرجات التعلم للمقررات الأساسية") == "ar"
    assert detect_language("CS 210 syllabus. يهدف المقرر إلى تنمية مهارات حل المشكلات") == "mixed"
    assert detect_language("12 34 56") is None


def test_chunks_respect_the_limit_and_keep_paragraphs() -> None:
    text = "\n".join(["short paragraph"] * 3 + ["x" * 50 + " " + "y" * 3000])
    pieces = split(text, limit=1000)
    assert all(len(piece) <= 1000 for piece in pieces)
    assert pieces[0] == "short paragraph\nshort paragraph\nshort paragraph"


def test_file_kind_comes_from_content_not_name() -> None:
    assert detect(b"MZ\x90\x00 executable") is None
    assert detect(b"<html><script>") is None
    assert detect(files()["en-policy.pdf"]) == "pdf"
    assert detect(files()["mixed-syllabus.docx"]) == "docx"
    with pytest.raises(ParseError, match="unsupported_file"):
        extract_pages(b"plain text pretending to be a pdf")


def test_zip_bombs_are_refused_before_parsing() -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", b"0" * (210 * 1024 * 1024))
    assert detect(buffer.getvalue()) is None


def test_page_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(extract, "MAX_OCR_PAGES", 0)
    with pytest.raises(ParseError, match="too_many_scanned_pages"):
        extract_pages(files()["ar-scan.pdf"])
    monkeypatch.setattr(extract, "MAX_PAGES", 0)
    with pytest.raises(ParseError, match="too_many_pages"):
        extract_pages(files()["en-policy.pdf"])


def test_corrupt_files_fail_with_a_code_only() -> None:
    broken = files()["en-policy.pdf"][:200]
    with pytest.raises(ParseError) as raised:
        extract_pages(broken)
    assert raised.value.code == "file_unreadable"


def test_names_on_labelled_lines_and_in_signature_blocks_are_removed() -> None:
    """Phase 11: "Prepared by:", "Name:", "إعداد:", signature rules; bodies such as councils stay."""
    cleaned, count = redact("Prepared by: Sana Iqbal on 2 May 2025\nApproved by: Academic Council")
    assert cleaned == "Prepared by: [name] on 2 May 2025\nApproved by: Academic Council" and count == 1
    cleaned, count = redact("Accepted.\n__________\nImran Haider\nDirector of Quality")
    assert cleaned == "Accepted.\n__________\n[name]\nDirector of Quality" and count == 1
    arabic, count = redact("إعداد: سارة العتيبي\nاعتماد: مجلس الكلية")
    assert arabic == "إعداد: [name]\nاعتماد: مجلس الكلية" and count == 1
    # Figures, codes and dates on labelled lines are never taken for names.
    for kept in ("Name: CS101 Programming", "Prepared by: QA Office", "Instructor: 3 sections", "الاسم: ٢٠٢٥"):
        assert redact(kept) == (kept, 0), kept


def test_redaction_recall_evaluation() -> None:
    """The measured recall (docs/evaluation/redaction.md). A drop means a rule broke; a rise, update the doc."""
    from worker.evalset.redaction import score

    scores = score()
    assert scores["en"].recall >= 0.78 and scores["ar"].recall >= 0.85
    assert scores["en"].kept_lost == 0 and scores["ar"].kept_lost == 0  # no committee or figure removed
    assert set(scores["en"].missed_cases) == {"en-unlabelled", "en-list"}
    assert set(scores["ar"].missed_cases) == {"ar-unlabelled"}
