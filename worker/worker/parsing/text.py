"""Clean extracted text, strip personal identifiers, detect the language and cut it into chunks.

Identifier stripping (rule 3.5) happens here, before text is stored or ever sent to a model, so every later
step (chunks, retrieval, quotes) sees only redacted text. It removes identifiers with a recognisable shape:
emails, phone numbers, national ID and account numbers, and names that follow a title (Dr., الدكتور).
Other names are not detected; see docs/features/evidence.md.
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
    (re.compile(r"\b0\d{2,4}[\s-]?\d{6,8}\b"), "[phone]"),  # local numbers such as 0300-1234567
)

# Names introduced by a title (phase 5, before any model call). The title stays so the sentence still reads;
# the name goes. Names without a title are not detected: see docs/features/evidence.md, known limits.
_NAMES: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b(?P<title>(?:Dr|Prof|Professor|Mr|Mrs|Ms|Miss|Engr|Eng|Sheikh)\.?)"
        r"(?P<name>(?:\s+(?:[A-Z][a-z'\-]+|[A-Z]\.)){1,3})"
    ),
    re.compile(
        r"(?P<title>(?:الدكتورة|الدكتور|الأستاذة|الأستاذ|المهندسة|المهندس|السيدة|السيد|أ\.د\.|د\.)\s?)"
        r"(?P<name>[ء-ي]+(?:\s+[ء-ي]+)?)"
    ),
)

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


def redact(text: str) -> tuple[str, int]:
    total = 0
    for pattern, replacement in _IDENTIFIERS:
        text, count = pattern.subn(replacement, text)
        total += count
    for name_pattern in _NAMES:
        text, count = name_pattern.subn(lambda match: f"{match.group('title').rstrip()} [name]", text)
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
