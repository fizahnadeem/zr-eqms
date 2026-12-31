"""Clean extracted text, strip personal identifiers, detect the language and cut it into chunks.

Identifier stripping (rule 3.5) happens here, before text is stored or ever sent to a model, so every later
step (chunks, retrieval, quotes) sees only redacted text. It removes identifiers with a recognisable shape:
emails, phone numbers, national ID and account numbers, names that follow a title (Dr., الدكتور), and since
phase 11 names on labelled lines ("Prepared by:", "Name:", "إعداد:", "الاسم:") and in signature blocks (a name
next to a signature rule or a "Signature" line). It is rule-based: other names are not detected. The measured
recall and the limits are in docs/evaluation/redaction.md.
"""

import re
import unicodedata
from dataclasses import dataclass
from typing import Literal

from worker.parsing.extract import Page

Language = Literal["en", "ar", "mixed"]

CHUNK_CHARS = 1500

# Zero-width and bidi control characters: invisible, and they break quote matching.
_INVISIBLE = re.compile("[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u0640]")
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SPACES = re.compile("[ \t\u00a0]+")
_BLANK_LINES = re.compile(r"\n{3,}")

# Order matters: the most specific shapes first. \d also matches Arabic-Indic digits.
_IDENTIFIERS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"), "[email]"),
    (re.compile(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,4})?\b"), "[account]"),  # IBAN
    (re.compile(r"\b784-?\d{4}-?\d{7}-?\d\b"), "[id-number]"),  # Emirates ID
    (re.compile(r"\b\d{5}-\d{7}-\d\b"), "[id-number]"),  # Pakistan CNIC
    (re.compile(r"(?:\+|\b00)\d{1,3}[\s().-]*\d(?:[\s().-]*\d){6,12}\b"), "[phone]"),  # international
    (re.compile(r"\b\d{9,}\b"), "[id-number]"),  # Saudi iqama/ID (10), Qatar QID (11), long account numbers
    # Saudi ID and iqama numbers written in groups: 1023 456 789, 2-345-678-901, 102 345 6789.
    (
        re.compile(
            r"(?<![\w+])[12١٢](?:\d{3}[\s-]\d{3}[\s-]\d{3}|[\s-]\d{3}[\s-]\d{3}[\s-]\d{3}|\d{2}[\s-]\d{3}[\s-]\d{4})"
            r"(?!\w)"
        ),
        "[id-number]",
    ),
    # Local numbers with a leading 0 and any grouping: 050 123 4567, 055-123-4567, (050) 1234567, 04 123 4567,
    # 0300-123-4567. Seven to ten more digits after the area or mobile prefix; dates (8 digits) stay.
    (re.compile(r"(?<![\w+])\(?[0٠]\d{1,3}\)?(?:[\s.-]?\d){7,10}(?!\w)"), "[phone]"),
)

# Names introduced by a title (phase 5, before any model call). The title stays so the sentence still reads;
# the name goes. Names without a title are not detected: see docs/features/evidence.md, known limits.
# AI review H3: titles in any case (DR., prof.), names with inner capitals (McDonald) or in capitals, joiners
# (bin, binti, ibn); Arabic names of up to six parts (محمد بن عبدالله القحطاني), stopping at the next title or at
# a word that cannot be part of a name (بحضور, رئيس, في ...).
_AR_TITLES = r"الدكتورة|الدكتور|الأستاذة|الأستاذ|المهندسة|المهندس|السيدة|السيد|أ\.د\.|د\."
_AR_NOT_NAME = (
    r"بحضور|و|في|من|على|إلى|الى|عن|مع|رئيس|رئيسة|عميد|عميدة|مدير|مديرة|وكيل|وكيلة|نائب|منسق|منسقة|عضو|أستاذ|"
    r"أستاذة|بتاريخ|خلال|حيث|الذي|التي|وقد|كما|ثم|بعد|قبل|حول|لدى|عند|قدم|قدمت|ترأس|ترأست|أكد|أكدت|أوضح|"
    r"الدكتورة|الدكتور|الأستاذة|الأستاذ|المهندسة|المهندس|السيدة|السيد|د|أ"
)
_NAMES: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b(?P<title>(?i:Dr|Prof|Professor|Mr|Mrs|Ms|Miss|Engr|Eng|Sheikh)\.?)"
        r"(?P<name>(?:\s+(?:(?:bin|binti|bint|ibn)\s+)?(?:[A-Z][a-zA-Z'\-]+|[A-Z]\.)){1,5})"
    ),
    re.compile(
        rf"(?P<title>(?:{_AR_TITLES})\s?)"
        rf"(?P<name>[ء-ي]+(?:\s+(?!(?:{_AR_NOT_NAME})(?![ء-ي]))[ء-ي]+){{0,5}})"
    ),
)

# Phase 11: labels that introduce a person's name on the rest of the line, in English and Arabic.
_LABELS_EN = (
    r"(?:prepared|approved|reviewed|checked|verified|submitted|compiled|written|authored|signed|endorsed|"
    r"recommended|presented|issued|recorded|minuted|chaired|attested)\s+by"
    r"|name(?:\s+of\s+(?:the\s+)?[a-z]+)?|full\s+name|student\s+name|faculty\s+name|instructor|lecturer"
    r"|course\s+(?:instructor|coordinator|teacher)|signatory|signature|signed|minute\s+taker|secretary|chair(?:person)?"
)
_LABELS_AR = (
    r"إعداد|اعداد|أعده|أعدّه|أعدها|من\s+إعداد|إعتماد|اعتماد|اعتمده|راجعه|مراجعة|المراجع|تدقيق|دققه|مقدم\s+من"
    r"|مقدمة\s+من|الاسم|اسم\s+[ء-ي]+|الاسم\s+الكامل|التوقيع|توقيع|الموقع|مدرس\s+المقرر|أستاذ\s+المقرر"
    r"|منسق\s+المقرر|المحاضر|أمين\s+السر|مقرر\s+الجلسة|رئيس\s+الجلسة"
)
_LABEL_LINE = re.compile(
    rf"^(?P<label>\s*(?:{_LABELS_EN}|{_LABELS_AR})\s*[:：\-–]\s*)(?P<value>.+)$", re.IGNORECASE | re.MULTILINE
)
# A value that names a body, not a person, stays: committees, councils, offices.
_BODY_WORDS = re.compile(
    r"\b(?:council|committee|board|department|office|cell|unit|faculty\s+of|college|university|senate|centre|center|"
    r"directorate|deanship|programme|program|team|management|administration)\b"
    r"|مجلس|لجنة|اللجنة|قسم|عمادة|وحدة|إدارة|ادارة|مكتب|مركز|كلية|جامعة|الجامعة|فريق|برنامج",
    re.IGNORECASE,
)
_PERSON_EN = re.compile(
    r"^(?:[A-Z][a-zA-Z'\-]+\.?|[A-Z]\.)(?:\s+(?:[A-Z][a-zA-Z'\-]+\.?|[A-Z]\.|bin|binti|al-|Al-|ibn)){0,6}$"
)
_PERSON_AR = re.compile(r"^[ء-ي]+(?:\s+[ء-ي]+){0,6}$")
# A signature rule (underscores, dots or dashes) or a line that only says "Signature".
_SIGNATURE_RULE = re.compile(
    r"^\s*(?:[_.\-–—]{5,}|signature|signed|التوقيع|توقيع)\s*[:：]?\s*[_.\-–—]*\s*$", re.IGNORECASE
)
_TRAILING = re.compile(r"\s*(?:[,;(\[]|\bon\b|\bdated?\b|\bat\b|بتاريخ|في\s+\d).*$", re.IGNORECASE)

_ARABIC = re.compile("[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]")
_LATIN = re.compile("[A-Za-z\u00c0-\u024f]")


@dataclass(frozen=True)
class Chunk:
    ordinal: int
    page: int | None
    text: str


@dataclass(frozen=True)
class Prepared:
    chunks: list[Chunk]
    language: Language | None
    char_count: int
    redactions: int


_MIRRORED = str.maketrans("()[]{}", ")(][}{")


def _unmirror(line: str) -> str:
    """Right-to-left PDF text layers often store brackets as their mirrored glyphs: ")عينة(" for "(عينة)".
    In a line with Arabic letters whose first bracket is a closing one, swap every bracket pair back."""
    if not _ARABIC.search(line):
        return line
    first = next((char for char in line if char in "()[]{}"), None)
    return line.translate(_MIRRORED) if first in (")", "]", "}") else line


def normalize(text: str) -> str:
    # NFKC folds Arabic presentation forms (common in PDF text layers) back to ordinary letters.
    text = unicodedata.normalize("NFKC", text)
    text = _INVISIBLE.sub("", text)
    text = _CONTROL.sub(" ", text.replace("\r\n", "\n").replace("\r", "\n"))
    lines = [_unmirror(_SPACES.sub(" ", line).strip()) for line in text.split("\n")]
    return _BLANK_LINES.sub("\n\n", "\n".join(lines)).strip()


def _looks_like_person(value: str) -> bool:
    value = value.strip().strip(".")
    if not value or any(char.isdigit() for char in value) or _BODY_WORDS.search(value) or "[" in value:
        return False
    return bool(_PERSON_EN.match(value) or _PERSON_AR.match(value))


def _labelled(match: re.Match[str]) -> str:
    value = match.group("value")
    name = _TRAILING.sub("", value).strip()
    if not _looks_like_person(name):
        return match.group(0)
    # The label consumed the spaces before the value, so the name is the start of it; what follows it stays.
    return f"{match.group('label')}[name]{value[len(name) :]}"


def _signature_blocks(text: str) -> tuple[str, int]:
    """A person's name on the line just before or after a signature rule (or a bare "Signature" line)."""
    lines = text.split("\n")
    count = 0
    for index, line in enumerate(lines):
        if not _SIGNATURE_RULE.match(line):
            continue
        for near in (index - 1, index + 1):
            if 0 <= near < len(lines) and _looks_like_person(lines[near]) and len(lines[near].split()) >= 2:
                lines[near] = "[name]"
                count += 1
    return "\n".join(lines), count


def redact(text: str) -> tuple[str, int]:
    total = 0
    for pattern, replacement in _IDENTIFIERS:
        text, count = pattern.subn(replacement, text)
        total += count
    for name_pattern in _NAMES:
        text, count = name_pattern.subn(lambda match: f"{match.group('title').rstrip()} [name]", text)
        total += count
    before = text
    text = _LABEL_LINE.sub(_labelled, text)
    total += sum(1 for a, b in zip(before.split("\n"), text.split("\n"), strict=True) if a != b)
    text, count = _signature_blocks(text)
    total += count
    return text, total


def detect_language(text: str) -> Language | None:
    arabic, latin = len(_ARABIC.findall(text)), len(_LATIN.findall(text))
    letters = arabic + latin
    if letters < 20:
        return None
    if arabic / letters >= 0.85:
        return "ar"
    if latin / letters >= 0.85:
        return "en"
    return "mixed"


def split(text: str, limit: int = CHUNK_CHARS) -> list[str]:
    """Paragraph-aligned pieces of at most `limit` characters; long paragraphs break at a space."""
    pieces: list[str] = []
    current = ""
    for paragraph in (part.strip() for part in text.split("\n")):
        if not paragraph:
            continue
        while len(paragraph) > limit:
            cut = paragraph.rfind(" ", 0, limit)
            cut = cut if cut > limit // 2 else limit
            head, paragraph = paragraph[:cut].strip(), paragraph[cut:].strip()
            if current:
                pieces.append(current)
                current = ""
            pieces.append(head)
        if current and len(current) + 1 + len(paragraph) > limit:
            pieces.append(current)
            current = paragraph
        else:
            current = f"{current}\n{paragraph}" if current else paragraph
    if current:
        pieces.append(current)
    return pieces


def prepare(pages: list[Page]) -> Prepared:
    chunks: list[Chunk] = []
    redactions = 0
    clean_pages: list[str] = []
    for page in pages:
        text, count = redact(normalize(page.text))
        redactions += count
        clean_pages.append(text)
        for piece in split(text):
            chunks.append(Chunk(len(chunks), page.number, piece))
    full = "\n".join(clean_pages)
    return Prepared(chunks, detect_language(full), sum(len(chunk.text) for chunk in chunks), redactions)
