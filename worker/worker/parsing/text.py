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
_D = r"\d"
_ZERO = "[0٠]"
# Words that make a space-separated digit group a phone or an ID number (review round 2).
_PHONE_WORDS = (
    r"(?:\b(?:tel|telephone|phone|mobile|mob|cell|cellphone|fax|whatsapp|call|contact|office|landline|ext)\b"
    r"|جوال|الجوال|هاتف|الهاتف|تلفون|التلفون|الموبايل|موبايل|واتساب|اتصال|فاكس)"
)
_ID_WORDS = (
    r"(?:\b(?:id|iqama|national\s+id|civil\s+id|identity|cnic|passport)\b"
    r"|هوية|الهوية|إقامة|الإقامة|اقامة|السجل\s+المدني|رقم)"
)
_IDENTIFIERS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"), "[email]"),
    (re.compile(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,4})?\b"), "[account]"),  # IBAN
    (re.compile(r"\b784-?\d{4}-?\d{7}-?\d\b"), "[id-number]"),  # Emirates ID
    (re.compile(r"\b\d{5}-\d{7}-\d\b"), "[id-number]"),  # Pakistan CNIC
    (re.compile(r"(?:\+|\b00)\d{1,3}[\s().-]*\d(?:[\s().-]*\d){6,12}\b"), "[phone]"),  # international
    (re.compile(r"\b\d{9,}\b"), "[id-number]"),  # Saudi iqama/ID (10), Qatar QID (11), long account numbers
    # Saudi ID and iqama numbers written in groups (review round 2: amounts such as "1 234 567 890" stay).
    # Hyphenated groups count anywhere: 1023-456-789, 2-345-678-901, 102-345-6789.
    (
        re.compile(
            rf"(?<![\w+-])[12١٢](?:{_D}{{3}}-{_D}{{3}}-{_D}{{3}}|-{_D}{{3}}-{_D}{{3}}-{_D}{{3}}"
            rf"|{_D}{{2}}-{_D}{{3}}-{_D}{{4}})(?![\w-])"
        ),
        "[id-number]",
    ),
    # Space-separated groups only after an ID word: "ID 1023 456 789", "رقم الهوية" + digits.
    (
        re.compile(
            rf"(?P<ctx>{_ID_WORDS}[^\d\n]{{0,12}}?)(?<![\w+])[12١٢]"
            rf"(?:{_D}{{3}} {_D}{{3}} {_D}{{3}}|{_D}{{2}} {_D}{{3}} {_D}{{4}})(?![\w-])",
            re.IGNORECASE,
        ),
        r"\g<ctx>[id-number]",
    ),
    # Local phone numbers: a 0 and 1-3 more prefix digits, then groups of 3-4 digits ending in 4, with one
    # consistent separator. Dates ("01-02-2025 10:30") and zero-padded runs ("Weeks 01 02 03") never fit.
    (re.compile(rf"(?<![\w+.-])\({_ZERO}{_D}{{1,3}}\) ?(?:{_D}{{7,8}}|{_D}{{3}}[ -]{_D}{{4}})(?![\w.-])"), "[phone]"),
    (re.compile(rf"(?<![\w+.-]){_ZERO}{_D}{{1,3}}(?P<sep>[-.]){_D}{{3,4}}(?P=sep){_D}{{4}}(?![\w.-]|-\d)"), "[phone]"),
    (re.compile(rf"(?<![\w+.-]){_ZERO}{_D}{{1,3}}-{_D}{{7,8}}(?![\w.-])"), "[phone]"),
    # Space-separated or run-together local numbers only after a phone word: "Call 050 123 4567", "جوال" + digits.
    (
        re.compile(
            rf"(?P<ctx>{_PHONE_WORDS}[^\d\n]{{0,12}}?)(?<![\w+]){_ZERO}{_D}{{1,3}}"
            rf" (?:{_D}{{3,4}} {_D}{{4}}|{_D}{{7,8}})(?![\w.-])",
            re.IGNORECASE,
        ),
        r"\g<ctx>[phone]",
    ),
)

# Names introduced by a title (phase 5, before any model call). The title stays so the sentence still reads;
# the name goes. Names without a title are not detected: see docs/evaluation/redaction.md, known limits.
#
# English (review round 2): dotted "dr." and "prof." match in any case; Dr, Professor, Mr, Mrs, Ms, Miss, Engr, Eng
# and Sheikh only in proper case, so "MS Teams", "ENG 101", "MR Imaging" and "miss" stay. A name is at most three
# words plus initials and joiners (bin, ibn, Al), and it stops at a function word, a verb or a body noun
# ("Dr. [name] Presented The Annual Report", "Dr. [name] Quality Assurance Unit").
_EN_TITLE = re.compile(
    r"\b(?P<title>(?i:dr|prof)\.|(?:Dr|Professor|Mr|Mrs|Ms|Miss|Engr|Eng|Sheikh)\b\.?)"
    r"(?P<name>(?:\s+(?:(?:bin|binti|bint|ibn|al|Al)(?=\s)|[A-Z]\.|[A-Z][a-zA-Z'\-]+)){1,8})"
)
_EN_TOKEN = re.compile(r"\s+(\S+)")
_EN_JOINERS = frozenset({"bin", "binti", "bint", "ibn", "al", "al-"})
_EN_NOT_NAME = frozenset(
    """the a an and or of for in on at to by with from as is was were be has had have will shall would this that
    these those his her their its who which presented submitted chaired opened said says reviewed approved welcomed
    noted stated explained attended led signed spoke reported thanked introduced asked agreed added announced
    president chairman chairperson dean director head vice secretary member members coordinator rector
    provost registrar unit programme program committee report council board department office centre center
    college faculty university hall lab laboratory plan team school institute engineering science sciences studies
    management development review policy quality assurance annual self study course curriculum teaching load
    software computer electrical civil mechanical chemical excel word powerpoint outlook teams""".split()
)
# Arabic (review round 2): two words by default ("أحمد علي", "محمد العتيبي"), more only through joiners
# (بن, بنت, ابن, آل, أبو, عبد) or a final family name with ال. A word that cannot be part of a name ends it, the
# first word included ("السيدة رئيسة اللجنة" stays), and so does a later word with an attached conjunction or
# preposition (وأعضاء, بالكلية). A later name that starts with و (وليد) is therefore missed; that leaks one word
# rather than removing a committee.
_AR_TITLES = r"الدكتورة|الدكتور|الأستاذة|الأستاذ|المهندسة|المهندس|السيدة|السيد|أ\.د\.|د\.|أ\."
_NOT_A_TITLE = rf"(?!(?:{_AR_TITLES})(?![ء-ي]))"  # a name never runs into the next title ("بحضور د. منى")
_AR_TITLE = re.compile(
    rf"(?<![ء-ي])(?P<title>(?:{_AR_TITLES})\s?)(?P<name>{_NOT_A_TITLE}[ء-ي]+(?:\s+{_NOT_A_TITLE}[ء-ي]+){{0,8}})"
)
_AR_JOINERS = frozenset({"بن", "بنت", "ابن", "آل", "أبو", "ابو", "عبد"})
_AR_NOT_NAME = frozenset(
    """بحضور و في من على إلى الى عن مع رئيس رئيسة عميد عميدة مدير مديرة وكيل وكيلة نائب منسق منسقة عضو أستاذ أستاذة
    بتاريخ خلال حيث الذي التي وقد كما ثم بعد قبل حول لدى عند قدم قدمت ترأس ترأست أكد أكدت أوضح أوضحت عرض عرضت ناقش
    ناقشت أشار أشارت افتتح افتتحت حضر حضرت شارك شاركت أعد أعدت راجع راجعت اعتمد اعتمدت وافق وافقت تحدث تحدثت ألقى
    ألقت أعلن أعلنت رأس تقرير التقرير كلمة عرضا ورقة نتائج بحث محاضرة الرئيس الرئيسة المساعد المساعدة المشارك
    المشاركة العميد الوكيل المدير المنسق الدكتورة الدكتور الأستاذة الأستاذ المهندسة المهندس السيدة السيد د أ""".split()
)
_AR_ATTACHED = re.compile(r"^(?:و|وال|فال|بال|لل|كال)")


def _en_name(match: re.Match[str]) -> str:
    name = match.group("name")
    end, words = 0, 0
    for token in _EN_TOKEN.finditer(name):
        word = token.group(1)
        folded = word.casefold()
        if folded in _EN_JOINERS:
            continue  # kept only if a name word follows
        if folded in _EN_NOT_NAME:
            break
        if not (len(word) == 2 and word.endswith(".")):
            words += 1
        end = token.end()
        if words == 3:
            break
    if not words:
        return match.group(0)
    return f"{match.group('title')} [name]{name[end:]}"


def _ar_name(match: re.Match[str]) -> str:
    name = match.group("name")
    tokens = list(re.finditer(r"[ء-ي]+", name))
    words = [token.group(0) for token in tokens]

    def usable(index: int) -> bool:
        return index < len(words) and words[index] not in _AR_NOT_NAME and not _AR_ATTACHED.match(words[index])

    if not words or words[0] in _AR_NOT_NAME:
        return match.group(0)
    last = 0
    if words[0].startswith("ال"):
        return f"{match.group('title').rstrip()} [name]{name[tokens[0].end() :]}"
    if usable(1) and words[1] not in _AR_JOINERS and not words[1].startswith("ال"):
        last = 1
    index = last + 1
    while index + 1 < len(words) and words[index] in _AR_JOINERS and usable(index + 1):
        last, index = index + 1, index + 2
    if usable(index) and words[index].startswith("ال"):
        last = index
    return f"{match.group('title').rstrip()} [name]{name[tokens[last].end() :]}"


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
    for name_pattern, replace in ((_EN_TITLE, _en_name), (_AR_TITLE, _ar_name)):
        before = text
        text = name_pattern.sub(replace, text)
        total += text.count("[name]") - before.count("[name]")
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
