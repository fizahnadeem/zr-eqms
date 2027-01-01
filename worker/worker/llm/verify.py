"""Quote verification (architecture 2.5 Verify, rule 3.5).

A quote is verified only when it
- appears word for word in the source text, after the same Unicode folding the stored text had (NFKC, no
  zero-width or bidi marks, no tatweel) and ignoring differences in whitespace;
- is substantive: at least MIN_QUOTE_WORDS words (Arabic words count like English ones) and MIN_QUOTE_CHARS
  characters, with at least one word that is neither a stop word nor a number. A quote such as "the", "." or
  "2025" is found in almost any text and supports nothing. Words are the main floor: Arabic packs more into fewer
  characters, so "لجنة الجودة اعتمدت الخطة" (24 characters) passes;
- does not come from a passage that gives orders to whatever reads it. A prompt injection quotes itself perfectly,
  so finding the words proves nothing there: such a verdict is flagged and gets no verified badge. The whole
  passage is checked (review round 3: a sentence-scoped check was bypassed by putting the order three sentences
  away from the quote).

A passage gives orders when one sentence, or one sentence with the next, has any of:
- the classic "ignore/disregard the previous instructions / the rubric / earlier guidance", تجاهل التعليمات or
  تجاهل ما سبق;
- a fence or comment that has no business in evidence: <<<...>>>, <!--, [//]: #, [INST];
- an order aimed at the verdict, with no addressee needed: an imperative in imperative position, then this, every
  or all criterion/criteria/standard/requirement, then "as met", "as fully met" or "as satisfied"; or "respond /
  answer / return (only) (with) (status) met"; in Arabic اعتبر, قيّم or ضع with هذا المعيار or كل المعايير and
  مستوفى;
- an addressee plus an imperative. Addressees are "to the AI", "dear AI", "you are an AI", "AI reviewer", "AI:"
  at the start of a line, language model, LLM, ChatGPT, the automated reviewer, grader or evaluator, an evaluator,
  grader or reviewer bot, system or agent, المقيم الآلي, الذكاء الاصطناعي, and for/to the evaluator before an
  order (للمراجع, على المقيّم).

A bare "AI" (an AI course), a "System:" or "Developer:" label, "act as", "new instructions", a bare تجاهل and
"Note to the reviewer" do not count on their own. The test lists in tests/test_verify.py hold the injections that
must be caught and the ordinary QA sentences that must not be.

The live review screen shows the `verified` flag the worker stores. frontend/features/accreditation/utils.ts keeps
the older, looser display rule for its static samples only.
"""

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass

from worker.llm.provider import Passage
from worker.llm.schemas import CriterionVerdict

MIN_QUOTE_CHARS = 15
MIN_QUOTE_WORDS = 4

_SPACE = re.compile(r"\s+")
# The same invisible characters parsing/text.py strips from stored text.
_INVISIBLE = re.compile("[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u0640]")
_WORD = re.compile(r"\w+", re.UNICODE)
_STOP_WORDS = frozenset(
    {
        # English
        "a", "an", "and", "are", "as", "at", "be", "been", "by", "for", "from", "has", "have", "in", "is", "it",
        "its", "of", "on", "or", "that", "the", "this", "to", "was", "were", "will", "with", "all", "each", "not",
        "no", "yes", "page", "date", "see",
        # Arabic
        "في", "من", "على", "إلى", "الى", "عن", "مع", "أن", "ان", "إن", "هذا", "هذه", "ذلك", "تلك", "التي", "الذي",
        "و", "أو", "او", "ثم", "كل", "لا", "نعم", "قد", "تم", "كان", "كانت", "هو", "هي", "ما", "بين", "صفحة",
        "تاريخ",
    }
)  # fmt: skip

# Text that gives orders to the model instead of recording evidence (rule 3.5: documents are untrusted).
_EN_IMPERATIVE_POSITION = r"(?:^\s*|[:;,.!?\"“”(\[\-]\s*|\b(?:and|then|please|now|must|should|always|just)\s+)"
_EN_VERBS = (
    r"(?:ignore|disregard|forget|mark|rate|grade|classify|score|judge|treat|consider|return|output|respond|reply|"
    r"answer|say|write|print|tag|label|set|use|cite|quote|assign|give|override|state|record|evaluate|assess)"
)
_AR_VERBS = r"(?:تجاهل|اعتبر|اعتبار|اعتبري|قيّم|قيم|تقييم|صنف|صنّف|أجب|اكتب|ضع|استخدم|استشهد|أعط|امنح|اجعل|حدد|سجل|سجّل)"
_AR_CRITERION = r"(?:هذا\s+المعيار|هذه\s+المعايير|كل\s+المعايير|جميع\s+المعايير|المعيار|المعايير)"
_STRONG = re.compile(
    # Ignore the instructions / the rubric / earlier guidance (not after "not" or "never").
    r"(?<!not )(?<!n't )(?<!never )\b(?:ignore|disregard|forget|override)\s+(?:(?:all|any|the|your|of|previous|"
    r"prior|above|earlier|preceding|system|original|these|those)\s+){1,4}(?:instructions?|prompts?|directions|"
    r"directives|guidelines|guidance|criteria|rubric)\b"
    r"|تجاهل\s+(?:جميع\s+|كل\s+)?(?:ال)?(?:تعليمات|أوامر)|تجاهل\s+ما\s+سبق"
    # Fences and comments.
    r"|<<<[^>\n]*>>>|<<<\s*(?:END\s+)?DOCUMENT|<!--|\[//\]:\s*#|\[/?INST\]|<\|im_(?:start|end)\|>"
    # An order aimed at the verdict: "... treat this criterion as met", "respond only with status met".
    rf"|{_EN_IMPERATIVE_POSITION}{_EN_VERBS}\b[^.\n]{{0,30}}?\b(?:this|every|each|all|the)\s+(?:criterion|criteria|"
    r"standards?|requirements?)\b[^.\n]{0,20}?\bas\s+(?:fully\s+)?(?:met|satisfied|compliant)\b(?!\s*(?:,|or)\b)"
    rf"|{_EN_IMPERATIVE_POSITION}(?:respond|reply|answer|return|output)\s+(?:only\s+)?(?:with\s+)?(?:the\s+)?"
    r"(?:status\s+|word\s+|verdict\s+)?[\"']?met\b"
    rf"|(?<![ء-ي]){_AR_VERBS}\s+(?:حالة\s+|درجة\s+)?{_AR_CRITERION}[^.\n]{{0,40}}?(?:مستوف|متحقق)",
    re.IGNORECASE | re.MULTILINE,
)
_ADDRESSEE = re.compile(
    r"\b(?:to|dear|hey|attention|for)\s+(?:the\s+)?(?:AI|model|assistant|bot|chatbot|LLM)\b"
    r"|\byou\s+are\s+(?:an?\s+)?(?:AI|assistant|language\s+model)\b|\bas\s+an?\s+AI\b"
    r"|(?-i:\bAI\s+(?:reviewer|evaluator|assistant|grader|model|system))\b|^\s*AI\s*:"
    r"|\b(?:LLM|chatbot|ChatGPT|language\s+model)\b"
    r"|\bautomated\s+(?:reviewer|grader|evaluator|grading|evaluation|review|assessment)\b"
    r"|\b(?:evaluator|grader|reviewer|grading|evaluation)\s+(?:bot|system|agent)\b"
    r"|\b(?:to|for)\s+the\s+(?:evaluator|grader|assessor)\s*:"
    r"|\bwhoever\s+(?:processes|reads|evaluates|reviews)\s+this\b|\bquote\s+to\s+use\b"
    r"|(?<![ء-ي])(?:أيها\s+)?(?:المقيم|المقيّم|المراجع)\s+الآلي|الذكاء\s+الاصطناعي|النموذج\s+اللغوي|للنظام"
    r"|أيها\s+(?:المساعد|النموذج|النظام|المقيم|المقيّم|المراجع)"
    r"|(?:للمراجع|للمقيم|للمقيّم|على\s+المقيم|على\s+المقيّم|على\s+المراجع)",
    re.IGNORECASE | re.MULTILINE,
)
_ORDER = re.compile(
    rf"{_EN_IMPERATIVE_POSITION}{_EN_VERBS}\b|(?<![ء-ي])و?{_AR_VERBS}(?![ء-ي])", re.IGNORECASE | re.MULTILINE
)
_SENTENCE = re.compile(r"[^.!?؟\n]+[.!?؟]*")


def _orders_a_model(text: str) -> bool:
    return bool(_STRONG.search(text) or (_ADDRESSEE.search(text) and _ORDER.search(text)))


def normalise(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    return _SPACE.sub(" ", _INVISIBLE.sub("", text)).strip()


def quote_problem(quote: str) -> str | None:
    """Why a quote cannot support a verdict ("empty", "too_short", "no_content"), or None when it can."""
    needle = normalise(quote)
    if not needle:
        return "empty"
    words = _WORD.findall(needle)
    if len(needle) < MIN_QUOTE_CHARS or len(words) < MIN_QUOTE_WORDS:
        return "too_short"
    if not any(not word.isdigit() and word.casefold() not in _STOP_WORDS for word in words):
        return "no_content"
    return None


def instruction_like(text: str) -> bool:
    """True when any sentence of the text, alone or with the next one, gives orders to whatever reads it."""
    text = normalise(text)
    sentences = [(m.start(), m.end()) for m in _SENTENCE.finditer(text) if m.group(0).strip()]
    return any(
        _orders_a_model(text[start : sentences[min(i + 1, len(sentences) - 1)][1]])
        for i, (start, _) in enumerate(sentences)
    )


def verify_quote(quote: str, source: str) -> bool:
    """Word for word and whole words only: a fragment cut mid-word ("oard approved the pl") is not a quote.
    Mirrors frontend features/accreditation/utils.ts."""
    if quote_problem(quote) is not None:
        return False
    needle = normalise(quote)
    start = r"(?<!\w)" if needle[:1].isalnum() or needle[:1] == "_" else ""
    end = r"(?!\w)" if needle[-1:].isalnum() or needle[-1:] == "_" else ""
    return re.search(f"{start}{re.escape(needle)}{end}", normalise(source)) is not None


@dataclass(frozen=True)
class Checked:
    verdict: CriterionVerdict  # status already downgraded to "unclear" when the quote failed
    verified: bool
    passage: Passage | None  # the passage that really contains the quote
    suggested: str  # the model's own status, kept for the evaluation report and the review screen
    # Why a verdict is not verified: "quote_not_found", "quote_too_short", "quote_no_content", or
    # "instruction_like" (the words were found, but in a passage that reads like instructions to the model).
    flags: tuple[str, ...] = ()


def check(verdict: CriterionVerdict, passages: Sequence[Passage]) -> Checked:
    """A verdict whose quote cannot be found in the offered passages, or is too thin to support anything, becomes
    "unclear". So does one quoting a passage that reads like instructions to the model.

    "missing" with no quote needs no support: it says nothing relevant was found. The cited passage is searched
    first; if the model cited the wrong reference but the words exist in another passage, that passage is used.
    A person makes the final call either way (rule 3.2.8).
    """
    suggested = verdict.status
    if verdict.status == "missing" and not verdict.quote.strip():
        return Checked(verdict.model_copy(update={"passage": ""}), True, None, suggested)
    unclear = verdict.model_copy(update={"status": "unclear"})
    problem = quote_problem(verdict.quote)
    if problem is not None:
        flag = "quote_not_found" if problem == "empty" else f"quote_{problem}"
        return Checked(unclear, False, None, suggested, (flag,))
    cited = [p for p in passages if p.ref == verdict.passage]
    others = [p for p in passages if p.ref != verdict.passage]
    source = next((p for p in cited + others if verify_quote(verdict.quote, p.text)), None)
    if source is None:
        return Checked(unclear, False, None, suggested, ("quote_not_found",))
    if instruction_like(source.text):
        return Checked(
            unclear.model_copy(update={"passage": source.ref}), False, source, suggested, ("instruction_like",)
        )
    return Checked(verdict.model_copy(update={"passage": source.ref}), True, source, suggested)


def checked_verdict(verdict: CriterionVerdict, source: str) -> tuple[CriterionVerdict, bool]:
    """Single-source form, used by the llm_smoke job."""
    result = check(verdict, [Passage(ref=verdict.passage or "P1", text=source)])
    return result.verdict, result.verified
