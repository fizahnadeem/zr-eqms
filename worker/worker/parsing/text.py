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
from collections.abc import Callable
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


def _luhn_id(match: re.Match[str]) -> str:
    """A grouped number with no ID word nearby counts as a Saudi ID only when its check digit is valid (the ID
    uses the Luhn scheme), so amounts and references with the same shape stay (review round 3)."""
    digits = [unicodedata.digit(char) for char in match.group(0) if char.isdigit()]
    total = 0
    for position, digit in enumerate(reversed(digits)):
        if position % 2:
            digit *= 2
            digit -= 9 if digit > 9 else 0
        total += digit
    return "[id-number]" if total % 10 == 0 else match.group(0)


_IDENTIFIERS: tuple[tuple[re.Pattern[str], str | Callable[[re.Match[str]], str]], ...] = (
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
            rf"(?P<ctx>{_ID_WORDS}[^\d]{{0,30}}?)(?<![\w+])[12١٢]"
            rf"(?:{_D}{{3}} {_D}{{3}} {_D}{{3}}|{_D}{{2}} {_D}{{3}} {_D}{{4}}| {_D}{{3}} {_D}{{3}} {_D}{{3}})(?![\w-])",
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
            rf"(?P<ctx>{_PHONE_WORDS}[^\d]{{0,30}}?)(?<![\w+]){_ZERO}{_D}{{1,3}}"
            rf" (?:{_D}{{3,4}} {_D}{{4}}|{_D}{{7,8}})(?![\w.-])",
            re.IGNORECASE,
        ),
        r"\g<ctx>[phone]",
    ),
    # Review round 3: Saudi shapes need no phone word. Mobiles 05X 3-4 or 05X 7 ("050 123 4567", "055 1234567");
    # landlines 0X 3-4 ("011 467 1234", "04 123 4567"). Groups of 2 and 3 ("Weeks 01 02 03", "Room 012 345 678")
    # never fit, and a number inside a longer run of groups is left alone.
    (
        re.compile(rf"(?<![\w+.-])(?<!\d )[0٠](?:[5٥]{_D} {_D}{{7}}|[1-9١-٩]{_D}? {_D}{{3}} {_D}{{4}})(?![\w.-]| \d)"),
        "[phone]",
    ),
    # Ten digits from 1 or 2 in 4-3-3 groups with a valid check digit: a Saudi ID with no ID word nearby.
    (re.compile(rf"(?<![\w+.-])(?<!\d )[12١٢]{_D}{{3}} {_D}{{3}} {_D}{{3}}(?![\w.-]| \d)"), _luhn_id),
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
# Review round 3: what ends a name depends on the word and its place. Function words always do. Verbs and body
# nouns do from the second word on ("Dr. [name] Presented …", "Dr. [name] Hall room"), never as the first word
# ("Mr. Hall spoke" is a name). Role words end it only as a lone first word ("Mr. President opened"); later they
# are surnames ("Dr. Grace Dean").
_EN_FUNCTION = frozenset(
    "the a an and or of for in on at to by with from as is was were be has had have this that these those his her "
    "their its who which".split()
)
_EN_VERBS = frozenset(
    """presented submitted chaired opened said says reviewed approved welcomed noted stated explained attended led
    signed spoke reported thanked introduced asked agreed added announced""".split()
)
_EN_ROLES = frozenset(
    "president chairman chairperson dean director head vice secretary member members coordinator rector provost "
    "registrar".split()
)
_EN_BODIES = frozenset(
    """unit programme program committee report council board department office centre center college faculty
    university hall lab laboratory plan team school institute engineering science sciences studies management
    development review policy quality assurance annual self study course curriculum excel word powerpoint outlook
    teams""".split()
)
# Arabic (review rounds 2 and 3): two words by default ("أحمد علي", "محمد العتيبي"), more only through joiners
# (بن, بنت, ابن, آل) or a final family name with ال; "عبد" and "أبو" join the next word into one part ("عبد الله",
# "أبو بكر"). A word that cannot be part of a name ends it, the first word included ("السيدة رئيسة اللجنة" stays),
# and so does a later word with an attached conjunction or preposition (وأعضاء, بالكلية), except right after a
# joiner and for names that start with و (وليد, وائل …).
# Outline letters (review round 3): a bare "أ." is never a title (only "أ.د." is), and "د." is not one before a
# word with ال ("د. المعايير المؤسسية") or in a list of lettered headings ("ج. …" on the line before or after).
_AR_TITLES = r"الدكتورة|الدكتور|الأستاذة|الأستاذ|المهندسة|المهندس|السيدة|السيد|أ\.د\.|د\."
_NOT_A_TITLE = rf"(?!(?:{_AR_TITLES}|أ\.)(?![ء-ي]))"  # a name never runs into the next title ("بحضور د. منى")
_AR_TITLE = re.compile(
    rf"(?<![ء-ي.])(?P<title>(?:{_AR_TITLES})\s?)(?P<name>{_NOT_A_TITLE}[ء-ي]+(?:\s+{_NOT_A_TITLE}[ء-ي]+){{0,8}})"
)
_AR_JOINERS = frozenset({"بن", "بنت", "ابن", "آل"})
_AR_PREFIXES = frozenset({"عبد", "أبو", "ابو"})
_AR_WAW_NAMES = frozenset({"وليد", "وائل", "وفاء", "وعد", "وسام", "وجدان", "وداد", "وديع"})
_AR_NOT_NAME = frozenset(
    """بحضور و في من على إلى الى عن مع رئيس رئيسة عميد عميدة مدير مديرة وكيل وكيلة نائب منسق منسقة عضو أستاذ أستاذة
    بتاريخ خلال حيث الذي التي وقد كما ثم بعد قبل حول لدى عند قدم قدمت ترأس ترأست أكد أكدت أوضح أوضحت عرض عرضت ناقش
    ناقشت أشار أشارت افتتح افتتحت حضر حضرت شارك شاركت أعد أعدت راجع راجعت اعتمد اعتمدت وافق وافقت تحدث تحدثت ألقى
    ألقت أعلن أعلنت رأس تقرير التقرير كلمة عرضا ورقة نتائج بحث محاضرة الرئيس الرئيسة المساعد المساعدة المشارك
    المشاركة العميد الوكيل المدير المنسق الدكتورة الدكتور الأستاذة الأستاذ المهندسة المهندس السيدة السيد د أ
    خطة رسالة أهداف مخرجات معايير مؤشرات تقويم تحليل مراجعة سياسة إجراءات متطلبات نتائج""".split()
)
_AR_ATTACHED = re.compile(r"^(?:و|وال|فال|بال|لل|كال)")
_AR_ENUMERATOR = re.compile(r"^\s*(?:[أ-ي]|هـ)\s?[.)-]", re.MULTILINE)


def _en_name(match: re.Match[str]) -> str:
    name = match.group("name")
    tokens = [(token.group(1), token.end()) for token in _EN_TOKEN.finditer(name)]
    end, words = 0, 0
    for index, (word, token_end) in enumerate(tokens):
        folded = word.casefold()
        if folded in _EN_JOINERS:
            continue  # kept only if a name word follows
        followed = index + 1 < len(tokens) and tokens[index + 1][0][:1].isupper()
        if folded in _EN_FUNCTION:
            break
        if words and folded in _EN_VERBS | _EN_BODIES:
            break
        if not words and not followed and folded in _EN_ROLES | _EN_VERBS:
            break
        if not (len(word) == 2 and word.endswith(".")):
            words += 1
        end = token_end
        if words == 3:
            break
    if not words:
        return match.group(0)
    return f"{match.group('title')} [name]{name[end:]}"


def _outline_letter(match: re.Match[str]) -> bool:
    """ "د." used as the fourth letter of a lettered list, not as "Dr."."""
    if match.group("title").strip() != "د.":
        return False
    text, start = match.string, match.start()
    line_start = text.rfind("\n", 0, start) + 1
    line_end = text.find("\n", start)
    before = text[line_start:start]
    if before.strip() and not before.rstrip().endswith(":"):
        return False  # in running text ("بحضور د. منى"): a title
    previous = text[text.rfind("\n", 0, max(line_start - 1, 0)) + 1 : max(line_start - 1, 0)]
    following = text[line_end + 1 : text.find("\n", line_end + 1) if text.find("\n", line_end + 1) >= 0 else None]
    return (line_end >= 0 and bool(_AR_ENUMERATOR.match(following))) or bool(_AR_ENUMERATOR.match(previous))


def _ar_name(match: re.Match[str]) -> str:
    name = match.group("name")
    # Name parts: "عبد" and "أبو" join the next word ("عبد الله" is one part).
    parts: list[tuple[str, int]] = []
    tokens = list(re.finditer(r"[ء-ي]+", name))
    index = 0
    while index < len(tokens):
        word, end = tokens[index].group(0), tokens[index].end()
        if word in _AR_PREFIXES and index + 1 < len(tokens):
            index += 1
            word, end = f"{word} {tokens[index].group(0)}", tokens[index].end()
        parts.append((word, end))
        index += 1
    words = [word for word, _ in parts]

    def usable(at: int, *, after_joiner: bool = False) -> bool:
        if at >= len(words) or words[at] in _AR_NOT_NAME:
            return False
        return after_joiner or words[at] in _AR_WAW_NAMES or not _AR_ATTACHED.match(words[at])

    title = match.group("title").rstrip()
    if not words or words[0] in _AR_NOT_NAME or _outline_letter(match):
        return match.group(0)
    if title == "د." and words[0].startswith("ال"):
        return match.group(0)  # "د. المعايير المؤسسية": an outline letter before a heading
    last = 0
    if not words[0].startswith("ال"):
        if usable(1) and words[1] not in _AR_JOINERS and not words[1].startswith("ال"):
            last = 1
        at = last + 1
        while at + 1 < len(words) and words[at] in _AR_JOINERS and usable(at + 1, after_joiner=True):
            last, at = at + 1, at + 2
        if usable(at) and words[at].startswith("ال"):
            last = at
    return f"{title} [name]{name[parts[last][1] :]}"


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
        if isinstance(replacement, str):
            text, count = pattern.subn(replacement, text)
            total += count
            continue
        # A checked rule (the ID check digit) may keep a match as it is: count only the ones it replaced.
        total += sum(replacement(match) != match.group(0) for match in pattern.finditer(text))
        text = pattern.sub(replacement, text)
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
