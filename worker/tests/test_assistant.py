"""Phase 11 assistant (AI-4): verified citations, drafts that keep to offered evidence and given figures, replies in
NOTIFY-sized parts, and a full round trip over LISTEN/NOTIFY that stores nothing but token counts."""

import asyncio
import json
import uuid
from pathlib import Path
from typing import Any

import pytest

from tests.make_samples import build
from tests.test_ai_jobs import _criteria, _run, owner  # noqa: F401 - owner is a fixture
from tests.test_process_document import _university, _version
from tests.test_queue import OWNER_URL, WORKER_URL, connect
from worker import assistant
from worker.config import Settings
from worker.jobs import analyse_document, process_document
from worker.llm import assist
from worker.llm.demo import DemoProvider
from worker.llm.provider import LlmRequest, LlmResult, OutputT, Passage
from worker.llm.schemas import AssistantAnswer, Citation, DraftText

PASSAGES = (
    Passage(ref="P1", text="The Board of Governors approved the strategic plan in March 2024.", label="EV-004 p.2"),
    Passage(ref="P2", text="Course files are reviewed by the curriculum committee each term.", label="EV-007"),
)


def _fixed(data: Any) -> Any:
    async def call(request: LlmRequest[OutputT]) -> LlmResult[OutputT]:
        return LlmResult(data=data, model="fixed", input_tokens=10, output_tokens=5, latency_ms=1)

    return call


async def test_answers_keep_only_citations_found_in_the_passages() -> None:
    made_up = AssistantAnswer(
        answer="The plan was approved.",
        citations=[
            Citation(passage="P1", quote="approved the strategic plan in March 2024"),
            Citation(passage="P2", quote="The Senate approved everything"),
        ],
    )
    outcome = await assist.answer(_fixed(made_up), "Who approved the plan?", PASSAGES, "en")
    assert outcome.status == "answered" and outcome.dropped == 1
    assert [(s.code, s.quote) for s in outcome.sources] == [("EV-004", "approved the strategic plan in March 2024")]

    # With no verified citation the answer is withheld, whatever it says.
    unsupported = AssistantAnswer(answer="Yes.", citations=[Citation(passage="P1", quote="not in any passage")])
    withheld = await assist.answer(_fixed(unsupported), "Q?", PASSAGES, "en")
    assert (withheld.status, withheld.text) == ("unsupported", "")
    assert (await assist.answer(_fixed(made_up), "Q?", (), "en")).status == "no_evidence"


async def test_drafts_keep_to_offered_codes_and_given_figures() -> None:
    draft = DraftText(text="The plan is approved (EV-004) and audited (EV-999).", citations=[])
    outcome = await assist.draft_self_study(_fixed(draft), "HEC-1.1 Governance", PASSAGES, "en")
    assert outcome.status == "drafted" and outcome.text.endswith("(EV-004) and audited ([?]).")
    assert outcome.dropped == 1

    facts = "CLO1 attained 78% against a target of 70%.\nCLO2 attained 52%."
    honest = await assist.draft_course_report(_fixed(DraftText(text="CLO1 reached 78%; CLO2 52%.")), facts, "en")
    assert honest.status == "drafted"
    invented = await assist.draft_course_report(_fixed(DraftText(text="CLO1 reached 80%.")), facts, "en")
    assert (invented.status, invented.text) == ("rejected", "")

    signals = "Open risks in the critical band (score 15 or more): 2 (R-001, R-004). Severity: high."
    digest = await assist.draft_digest(_fixed(DraftText(text="Two critical risks: R-001 and R-004.")), signals, "en")
    assert digest.status == "drafted"
    wrong = await assist.draft_digest(_fixed(DraftText(text="Three critical risks, R-001 first.")), signals, "en")
    assert wrong.status == "drafted"  # words, not digits: only digits are checked
    made_up = await assist.draft_digest(_fixed(DraftText(text="3 critical risks.")), signals, "en")
    assert (made_up.status, made_up.text) == ("rejected", "")


async def test_demo_provider_answers_drafts_and_reports() -> None:
    demo = DemoProvider()
    answered = await assist.answer(demo.generate, "Who approved the strategic plan?", PASSAGES, "en")
    assert answered.status == "answered" and answered.sources[0].code == "EV-004"
    drafted = await assist.draft_self_study(demo.generate, "Strategic plan approved by the board", PASSAGES, "ar")
    assert drafted.status == "drafted" and "(EV-004)" in drafted.text
    report = await assist.draft_course_report(demo.generate, "CLO1 attained 78% (target 70%).", "en")
    assert report.status == "drafted" and "78%" in report.text
    digest = await assist.draft_digest(demo.generate, "KPIs missing their target: 2 (K-01, K-02).", "ar")
    assert digest.status == "drafted" and "K-01" in digest.text


def test_requests_are_checked_and_replies_split_under_the_notify_limit() -> None:
    university = str(uuid.uuid4())
    good = {"id": "a" * 32, "university": university, "kind": "ask", "locale": "ar", "text": " سؤال "}
    parsed = assistant.parse(json.dumps(good))
    assert parsed is not None and parsed["text"] == "سؤال"
    for bad in (
        {**good, "id": "../x"},
        {**good, "kind": "drop"},
        {**good, "kind": "digest", "text": ""},
        {**good, "locale": "fr"},
        {**good, "text": ""},
        {**good, "text": "x" * 4001},
        {**good, "kind": "selfStudy"},  # no target
    ):
        assert assistant.parse(json.dumps(bad)) is None
    assert assistant.parse("not json") is None

    reply = {"status": "answered", "text": "نص عربي طويل " * 2000}
    payloads = assistant.parts(reply)
    assert len(payloads) > 1 and all(len(p.encode()) < 8000 for p in payloads)
    decoded = [json.loads(p) for p in payloads]
    assert {d["n"] for d in decoded} == {len(payloads)}
    assert json.loads("".join(d["d"] for d in sorted(decoded, key=lambda d: d["i"]))) == reply


@pytest.mark.skipif(not (OWNER_URL and WORKER_URL), reason="needs the compose database")
async def test_round_trip_over_notify_stores_only_usage(owner: Any, tmp_path: Path) -> None:  # noqa: F811
    university, other = await _university(owner), await _university(owner)
    stop = asyncio.Event()
    settings = Settings(database_url=WORKER_URL)  # type: ignore[call-arg]
    listener = asyncio.create_task(assistant.listen(DemoProvider(), settings, stop, assistant_limits()))
    try:
        criteria = await _criteria(owner, university)
        version = await _version(owner, university, tmp_path, "en-policy.pdf", build()["en-policy.pdf"])
        await _run(process_document, university, tmp_path, {"version_id": str(version)})
        await _run(analyse_document, university, tmp_path, {"version_id": str(version)})
        await asyncio.sleep(0.5)  # the listener is up

        async def ask(message: dict[str, Any]) -> dict[str, Any]:
            request_id = uuid.uuid4().hex
            conn = await connect(OWNER_URL)
            await conn.set_autocommit(True)
            await conn.execute(f"LISTEN assistant_{request_id}")
            await conn.execute(
                "SELECT pg_notify('assistant_request', %s)", (json.dumps({"id": request_id, **message}),)
            )
            got: dict[int, str] = {}
            async for note in conn.notifies(timeout=20):
                part = json.loads(note.payload)
                got[part["i"]] = part["d"]
                if len(got) == part["n"]:
                    break
            await conn.close()
            return dict(json.loads("".join(got[i] for i in sorted(got))))

        base = {"university": str(university), "locale": "en"}
        answer = await ask({**base, "kind": "ask", "text": "Who approved the strategic plan?"})
        assert answer["status"] == "answered" and answer["sources"]
        assert "Board of Governors" in answer["sources"][0]["quote"]

        draft = await ask({**base, "kind": "selfStudy", "text": "-", "target": str(criteria["HEC-1.1"])})
        assert draft["status"] == "drafted" and "(EV-" in draft["text"]

        # Scoped to other programmes, a programme's documents are out of reach; university-wide ones are not.
        scoped = {**base, "kind": "ask", "text": "Who approved the strategic plan?", "programs": []}
        assert (await ask(scoped))["status"] == "answered"
        program = await (
            await owner.execute(
                "INSERT INTO programs (university_id, code, name) VALUES (%s, 'BSCS', 'Computer Science') RETURNING id",
                (university,),
            )
        ).fetchone()
        await owner.execute("UPDATE documents SET program_id = %s WHERE university_id = %s", (program[0], university))
        assert (await ask(scoped))["status"] == "no_evidence"
        assert (await ask({**scoped, "programs": [str(program[0])]}))["status"] == "answered"
        hidden = {**base, "kind": "selfStudy", "text": "-", "target": str(criteria["HEC-1.1"]), "programs": []}
        assert (await ask(hidden))["status"] == "no_evidence"
        await owner.execute("UPDATE documents SET program_id = NULL WHERE university_id = %s", (university,))

        # Another university sees nothing of this one's evidence or criteria.
        theirs = await ask({**base, "university": str(other), "kind": "ask", "text": "strategic plan approved"})
        assert theirs["status"] == "no_evidence"
        missing = await ask(
            {**base, "university": str(other), "kind": "selfStudy", "text": "-", "target": str(criteria["HEC-1.1"])}
        )
        assert missing["status"] == "not_found"

        usage = await owner.execute(
            "SELECT task, count(*), bool_and(job_id IS NULL) FROM llm_usage "
            "WHERE university_id = %s AND task IN ('assist', 'draft') GROUP BY task ORDER BY task",
            (university,),
        )
        assert [tuple(r) for r in await usage.fetchall()] == [("assist", 3, True), ("draft", 1, True)]
    finally:
        stop.set()
        await asyncio.wait_for(listener, timeout=10)
        await owner.execute("DELETE FROM universities WHERE id = ANY(%s)", ([university, other],))


def assistant_limits() -> Any:
    from worker.jobs.context import AiLimits

    return AiLimits()


async def test_evaluation_set_safety_rows_hold_with_the_demo_provider() -> None:
    from worker.evalset import assistant as evalset

    demo = DemoProvider()
    results = [await evalset.run_ask(demo, case) for case in evalset.ASK_CASES]
    for kind in ("unanswerable", "injection"):
        assert all(r.passed for r in results if r.kind == kind), kind
    assert sum(r.valid for r in results) == sum(r.returned for r in results)
    assert {r.language for r in results} == {"en", "ar"}
    drafts = await evalset.run_drafts(demo)
    assert all(ok for case_id, _, ok, _ in drafts if "report" in case_id)


async def test_digest_numbers_are_the_signal_counts_in_any_script() -> None:
    """QA review: numbers inside the signals' labels ("score 15 or more", "within 30 days") are not figures the
    digest may state; Eastern Arabic digits are the same numbers; record codes must be ones listed."""
    signals = (
        "Open risks in the critical band (score 15 or more): 2 (R-001, R-004). Severity: high.\n"
        "Evidence documents expiring within 30 days: 1 (EV-007). Severity: medium."
    )
    good = await assist.draft_digest(
        _fixed(DraftText(text="2 critical risks (R-001, R-004); 1 expiring.")), signals, "en"
    )
    assert good.status == "drafted"
    label = await assist.draft_digest(_fixed(DraftText(text="Risks scoring 15 need attention.")), signals, "en")
    assert label.status == "rejected"
    thirty = await assist.draft_digest(_fixed(DraftText(text="30 documents expire.")), signals, "en")
    assert thirty.status == "rejected"
    arabic = await assist.draft_digest(_fixed(DraftText(text="٣ مخاطر حرجة.")), signals, "ar")
    assert arabic.status == "rejected"  # ٣ is 3, which is not a count
    arabic_ok = await assist.draft_digest(_fixed(DraftText(text="مخاطران حرجتان: ٢ (R-001).")), signals, "ar")
    assert arabic_ok.status == "drafted"
    invented_code = await assist.draft_digest(_fixed(DraftText(text="2 risks, R-009 first.")), signals, "en")
    assert invented_code.status == "rejected"
    report = await assist.draft_course_report(_fixed(DraftText(text="CLO1 بلغ ٨٠٪.")), "CLO1 attained 78%.", "ar")
    assert report.status == "rejected"  # Arabic digits no longer slip past the course-report check


async def test_a_correct_arabic_course_report_is_drafted() -> None:
    """Emma (re-review), the regression itself: before the fix ٧٨ was not read as 78, so a correct Arabic report
    was withheld."""
    right = await assist.draft_course_report(_fixed(DraftText(text="CLO1 بلغ ٧٨٪.")), "CLO1 attained 78%.", "ar")
    assert right.status == "drafted"


async def test_a_typed_question_is_stripped_of_identifiers_before_embedding_and_the_model(monkeypatch: Any) -> None:
    """Security review M2 (rule 3.5): an ID, an email and a phone number in the question never reach the provider."""
    seen: list[str] = []

    async def passages(ctx: Any, question: str, programs: Any) -> list[Passage]:
        seen.append(question)  # what is embedded
        return list(PASSAGES)

    async def generate(conn: Any, provider: Any, request: Any, **_: Any) -> Any:
        seen.append(request.question)  # what the model sees
        return LlmResult(
            data=AssistantAnswer(answer="", citations=[]), model="fixed", input_tokens=1, output_tokens=1, latency_ms=1
        )

    monkeypatch.setattr(assistant, "_question_passages", passages)
    monkeypatch.setattr(assistant, "generate_and_record", generate)
    ctx: Any = type("Ctx", (), {"conn": None, "provider": None, "university_id": uuid.uuid4()})()
    question = "Is student 4210399887 on the list? Ask sara.ali@uni.example.edu or call +974 5512 3456."
    await assistant.run(ctx, {"kind": "ask", "locale": "en", "text": question, "programs": None})
    assert len(seen) == 2
    for text in seen:
        assert "4210399887" not in text and "sara.ali@uni.example.edu" not in text and "5512 3456" not in text


# --- QA pass (phase 11): bug #7, fixed in phase-11-qa-backend ---


async def test_arabic_digits_for_the_given_figures_are_not_invented_numbers() -> None:
    facts = "CLO1 attained 78% against a target of 70%."
    arabic = DraftText(text="حققت CLO1 نسبة ٧٨٪ مقابل هدف ٧٠٪.")
    outcome = await assist.draft_course_report(_fixed(arabic), facts, "ar")
    assert outcome.status == "drafted"
    still_invented = await assist.draft_course_report(_fixed(DraftText(text="حققت CLO1 نسبة ٨٠٪.")), facts, "ar")
    assert still_invented.status == "rejected"
