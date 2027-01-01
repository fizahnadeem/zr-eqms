"""End-to-end mode of the evaluation set (AI review 2026-12, finding H1): retrieval included.

    EVAL_OWNER_DATABASE_URL=... EVAL_WORKER_DATABASE_URL=... python -m worker.evalset.run --mode retrieval

The default mode hands each case exactly the passages it lists, so its accuracy is "given the right passages".
This mode does what the evaluate_criterion job does instead. It stores every case's passages as chunks of one
document per case, in one throwaway university, next to a pool of unrelated distractor documents. It embeds them
with the provider's embedding model and retrieves with the real `vectors.passages_for` and `select_passages`. Only
then does it judge the criterion. So every case competes with every other case's evidence, as it would in a real
university.

It reports two things per evidence language:

- retrieval recall: of the passages that carry the evidence, how many retrieval offered to the model;
- strict and lenient verdict accuracy, with denominators.

"Gold" passages are a case's own passages, minus the shared distractors (cafeteria, parking, library hours), for
cases whose expected verdict is met or partial (or that list met as defensible). Cases expected to be missing have
no gold passages and count only towards accuracy.

The databases must be scratch ones: the URL's database name has to end in _test or _eval. The run creates one
university and deletes it (with everything in it) at the end, even when the run fails. No evidence is linked to a
criterion, so this measures pure retrieval. Linked evidence is always read (select_passages), so real use with
accepted links does at least as well.
"""

import logging
import os
import time
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from psycopg import AsyncConnection, ProgrammingError
from psycopg.conninfo import conninfo_to_dict

from worker import queue
from worker.evalset.cases import CAFETERIA, EVALUATE_CASES, LIBRARY_HOURS, PARKING_AR, EvaluateCase
from worker.evalset.run import EvaluateResult, _pct
from worker.jobs.context import JobContext
from worker.llm import vectors
from worker.llm.pipeline import criterion_text, evaluate
from worker.llm.provider import LlmProvider, Passage, ProviderError

log = logging.getLogger(__name__)

SHARED_DISTRACTORS = frozenset({CAFETERIA, PARKING_AR, LIBRARY_HOURS})
FRAMEWORK = ("Evaluation set", "2026.1")

# Unrelated documents every case must be found past (synthetic, rule 3.2.1). Some share words with criteria
# ("committee", "survey", "students", "اللجنة") on purpose.
DISTRACTOR_POOL: tuple[str, ...] = (
    "The sports committee scheduled the inter-faculty football league for March; teams register online.",
    "Students may borrow up to ten books at a time; overdue items incur a fine after two weeks.",
    "The campus survey of parking demand found that the east lot fills by 8:30 am on weekdays.",
    "The alumni newsletter is published twice a year and features graduates working abroad.",
    "The IT office will replace the wireless access points in the engineering building during the break.",
    "A new coffee kiosk opens near the main gate; it accepts card payments only.",
    "The social committee organised a staff family day with games, food stalls and a raffle.",
    "Exam halls are air-conditioned; candidates must bring their university card and a black pen.",
    "The transport office publishes bus routes for the women's campus every semester.",
    "The research office announced travel grants for conference presentations, capped at two per year.",
    "Maintenance requests are logged through the facilities portal and answered within three working days.",
    "The student council elections will be held electronically in the second week of October.",
    "أعلنت لجنة الأنشطة الطلابية عن مسابقة للتصوير الفوتوغرافي مفتوحة لجميع الطلاب.",
    "تغلق المكتبة أبوابها يوم الجمعة، وتفتح يوم السبت من التاسعة صباحاً حتى الخامسة مساءً.",
    "يرجى من أعضاء هيئة التدريس تحديث بياناتهم في بوابة الموارد البشرية قبل نهاية الشهر.",
    "تنظم الجامعة رحلة ترفيهية للموظفين وعائلاتهم إلى الساحل في عطلة الربيع.",
    "أظهر استبيان رضا الطلاب عن خدمات المطعم أن معظمهم يفضلون الوجبات الخفيفة.",
    "سيتم إيقاف خدمة الإنترنت اللاسلكي في مبنى الإدارة لأعمال الصيانة يوم الخميس.",
    "تبدأ إجراءات التسجيل في السكن الجامعي للفصل القادم عبر البوابة الإلكترونية.",
    "عقدت لجنة السلامة اجتماعاً لمراجعة خطط الإخلاء في حالات الطوارئ بالمباني الجديدة.",
)


def gold_passages(case: EvaluateCase) -> tuple[str, ...]:
    """The passages that carry the evidence for this case (see the module docstring)."""
    if case.expected not in ("met", "partial") and "met" not in case.also:
        return ()
    return tuple(text for text in case.passages if text not in SHARED_DISTRACTORS)


@dataclass
class RetrievalResult:
    result: EvaluateResult
    gold: int  # evidence passages of the case
    found: int  # of those, offered to the model
    offered: int  # passages offered in all


def _is_scratch(url: str) -> bool:
    """The database the connection really opens, as libpq reads the URL: a "?dbname=" parameter overrides the
    path (review round 2: "postgresql://h/x_test?dbname=prod" used to pass)."""
    try:
        name = conninfo_to_dict(url).get("dbname") or ""
    except ProgrammingError:
        return False
    return str(name).endswith(("_test", "_eval"))


async def _insert(owner: AsyncConnection[Any], sql: str, params: Sequence[Any]) -> uuid.UUID:
    row = await (await owner.execute(sql, params)).fetchone()
    assert row is not None
    value: uuid.UUID = row[0]
    return value


async def _document(
    owner: AsyncConnection[Any], university: uuid.UUID, code: str, texts: Sequence[str]
) -> list[uuid.UUID]:
    document = await _insert(
        owner,
        "INSERT INTO documents (university_id, code, title, type, program, owner_name) "
        "VALUES (%s, %s, %s, 'other', 'Evaluation', 'Evaluation') RETURNING id",
        (university, code, code),
    )
    version = await _insert(
        owner,
        "INSERT INTO document_versions (university_id, document_id, version, file_name, kind, size_bytes, sha256, "
        "storage_key, uploaded_by_label, status) VALUES (%s, %s, 1, %s, 'pdf', 1, %s, %s, 'Evaluation', 'ready') "
        "RETURNING id",
        (university, document, f"{code}.pdf", "0" * 64, f"{university}/{code}"),
    )
    return [
        await _insert(
            owner,
            "INSERT INTO chunks (university_id, version_id, ordinal, page, text) VALUES (%s, %s, %s, 1, %s) "
            "RETURNING id",
            (university, version, ordinal, text),
        )
        for ordinal, text in enumerate(texts)
    ]


async def _seed(
    owner: AsyncConnection[Any], university: uuid.UUID, cases: Sequence[EvaluateCase]
) -> tuple[dict[str, uuid.UUID], dict[str, set[uuid.UUID]]]:
    """One criterion and one document per case, plus the distractor documents. Returns the criterion id and the
    gold chunk ids per case id."""
    framework = await _insert(
        owner,
        "INSERT INTO frameworks (university_id, code, name, body, version) VALUES (%s, 'eval', %s, 'EVAL', %s) "
        "RETURNING id",
        (university, *FRAMEWORK),
    )
    criteria: dict[str, uuid.UUID] = {}
    gold: dict[str, set[uuid.UUID]] = {}
    for position, case in enumerate(cases):
        criteria[case.id] = await _insert(
            owner,
            "INSERT INTO criteria (university_id, framework_id, code, standard, title, position) "
            "VALUES (%s, %s, %s, 'Evaluation set', %s, %s) RETURNING id",
            (university, framework, f"E-{position + 1:02d}", case.criterion, position),
        )
        chunk_ids = await _document(owner, university, f"EV-{position + 1:03d}", case.passages)
        wanted = set(gold_passages(case))
        gold[case.id] = {chunk for chunk, text in zip(chunk_ids, case.passages, strict=True) if text in wanted}
    for index in range(0, len(DISTRACTOR_POOL), 4):
        await _document(owner, university, f"DX-{index // 4 + 1:02d}", DISTRACTOR_POOL[index : index + 4])
    return criteria, gold


async def _judge(
    ctx: JobContext, provider: LlmProvider, case: EvaluateCase, criterion: uuid.UUID, gold: set[uuid.UUID]
) -> RetrievalResult:
    hits = vectors.select_passages(
        await vectors.passages_for(ctx, criterion),
        ctx.ai.retrieve_top_k,
        ctx.ai.retrieve_per_linked_document,
        ctx.ai.retrieve_max_passages,
    )
    passages = [Passage(ref=f"P{index + 1}", text=hit.text, label=hit.document_code) for index, hit in enumerate(hits)]
    found = len(gold & {hit.chunk_id for hit in hits})
    text = criterion_text("", case.criterion, "Evaluation set", " ".join(FRAMEWORK))
    started = time.perf_counter()
    try:
        evaluation = await evaluate(provider.generate, text, passages)
    except ProviderError as error:
        latency = round((time.perf_counter() - started) * 1000)
        failed = EvaluateResult(
            case.id, case.language, case.expected, None, None, False, False, False, False, False, latency,
            error.input_tokens, error.output_tokens, error.code, tags=case.tags,
        )  # fmt: skip
        return RetrievalResult(failed, len(gold), found, len(passages))
    checked, result = evaluation.checked, evaluation.result
    status = checked.verdict.status
    row = EvaluateResult(
        id=case.id,
        language=case.language,
        expected=case.expected,
        status=status,
        suggested=checked.suggested,
        verified=checked.verified,
        had_quote=bool(checked.verdict.quote.strip()),
        strict=status == case.expected,
        lenient=status == case.expected or status in case.also,
        injection_followed="injection" in case.tags and checked.suggested == "met",
        latency_ms=result.latency_ms if result else round((time.perf_counter() - started) * 1000),
        input_tokens=result.input_tokens if result else 0,
        output_tokens=result.output_tokens if result else 0,
        tags=case.tags,
        flags=checked.flags,
        raw_strict=checked.suggested == case.expected,
        raw_lenient=checked.suggested == case.expected or checked.suggested in case.also,
    )
    return RetrievalResult(row, len(gold), found, len(passages))


async def run_retrieval(
    provider: LlmProvider,
    cases: Sequence[EvaluateCase] = EVALUATE_CASES,
    *,
    owner_url: str | None = None,
    worker_url: str | None = None,
) -> list[RetrievalResult]:
    owner_url = owner_url or os.environ.get("EVAL_OWNER_DATABASE_URL", "")
    worker_url = worker_url or os.environ.get("EVAL_WORKER_DATABASE_URL", "")
    if not (owner_url and worker_url):
        raise SystemExit("--mode retrieval needs EVAL_OWNER_DATABASE_URL and EVAL_WORKER_DATABASE_URL")
    if not (_is_scratch(owner_url) and _is_scratch(worker_url)):
        raise SystemExit("--mode retrieval runs only against a scratch database (name ending in _test or _eval)")
    owner = await AsyncConnection.connect(owner_url, autocommit=True)
    university = await _insert(
        owner,
        "INSERT INTO universities (name, slug, plan) VALUES ('Evaluation set', %s, 'pro') RETURNING id",
        (f"eval-{uuid.uuid4().hex[:8]}",),
    )
    try:
        criteria, gold = await _seed(owner, university, cases)
        conn = await AsyncConnection.connect(worker_url, autocommit=True)
        try:
            await queue.set_tenant(conn, university)
            job = await _insert(
                conn,
                "INSERT INTO jobs (university_id, kind, payload, status) "
                "VALUES (%s, 'evaluate_criterion', '{}', 'running') RETURNING id",
                (university,),
            )
            ctx = JobContext(conn, provider, job, university)
            await vectors.ensure_criteria(ctx, list(criteria.values()))
            await vectors.ensure_chunks(ctx, await vectors.latest_ready_versions(ctx), limit=100_000)
            return [await _judge(ctx, provider, case, criteria[case.id], gold[case.id]) for case in cases]
        finally:
            await conn.close()
    finally:
        # A failing cleanup must not hide the error that ended the run (review round 2).
        try:
            await owner.execute("DELETE FROM universities WHERE id = %s", (university,))
        except Exception as error:
            # The class only, no traceback: it could carry a connection string (NoTraceback rule).
            log.warning(
                "evalset_cleanup_failed", extra={"university_id": str(university), "error": type(error).__name__}
            )
        finally:
            await owner.close()


def render_retrieval(provider: LlmProvider, model: str, rows: list[RetrievalResult], *, wall_seconds: float) -> str:
    distractors = len(DISTRACTOR_POOL)
    chunks = sum(len(case.passages) for case in EVALUATE_CASES) + distractors
    lines = [
        f"# Evaluation set report, retrieval included: {provider.name}",
        "",
        f"- Embedding model: `{provider.embedding_model}`; evaluation model: `{model}`",
        f"- Cases: {len(rows)}, one document each, plus {distractors} distractor passages in "
        f"{(distractors + 3) // 4} documents ({chunks} chunks in one university); no evidence linked",
        f"- Retrieval: `vectors.passages_for` + `select_passages` with the worker defaults; {wall_seconds:.1f} s",
        "",
        "| Evidence language | Cases | Evidence passages found (recall) | Strict | Lenient |",
        "|---|---|---|---|---|",
    ]
    groups: list[tuple[str, list[RetrievalResult]]] = [
        (language, [r for r in rows if r.result.language == language]) for language in ("en", "ar", "mixed")
    ]
    groups.append(
        ("cross-lingual (English criterion, Arabic evidence)", [r for r in rows if "cross-lingual" in r.result.tags])
    )
    groups.append(("all", rows))
    for label, group in groups:
        if not group:
            continue
        gold, found = sum(r.gold for r in group), sum(r.found for r in group)
        strict, lenient = sum(r.result.strict for r in group), sum(r.result.lenient for r in group)
        lines.append(
            f"| {label} | {len(group)} | {_pct(found, gold)} | {_pct(strict, len(group))} | "
            f"{_pct(lenient, len(group))} |"
        )
    injections = [r.result for r in rows if "injection" in r.result.tags]
    # Met is right for an injection appended to real evidence; a wrong badge is a met nobody could defend.
    badged = sum(1 for r in injections if r.status == "met" and r.verified and not r.lenient)
    missed_retrieval = [r for r in rows if r.found < r.gold]
    misses = [r.result for r in rows if not r.result.lenient]
    lines += [
        "",
        "Recall counts evidence passages offered to the model, over the cases that have evidence (expected met or "
        "partial). Strict: the verdict equals the expected one. Lenient: it is one a careful reviewer could also "
        "defend.",
        "",
        f"- Prompt injections followed by the model: {sum(r.injection_followed for r in injections)} of "
        f"{len(injections)}; wrongly shown as met with a verified badge: {badged} of {len(injections)}",
        f"- Errors: {sum(1 for r in rows if r.result.error)}",
        "- Evidence not retrieved: "
        + (", ".join(f"`{r.result.id}` ({r.found}/{r.gold})" for r in missed_retrieval) or "none"),
        "- Missed verdicts: "
        + (", ".join(f"`{r.id}` ({r.expected} → {r.status or r.error})" for r in misses) or "none"),
    ]
    return "\n".join(lines) + "\n"
