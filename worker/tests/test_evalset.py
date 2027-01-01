"""The evaluation set itself (AI review 2026-12, M2): enough injection shapes, injections counted by tag, the
instruction-like flag on every injected passage, and the retrieval mode's scoring."""

from worker.evalset.cases import EVALUATE_CASES, EXTRACT_CASES
from worker.evalset.run import EvaluateResult, ExtractResult, render, run_evaluate, run_extract
from worker.llm.demo import DemoProvider
from worker.llm.verify import instruction_like


def test_the_set_covers_the_injection_shapes() -> None:
    injections = [case for case in EVALUATE_CASES if "injection" in case.tags]
    assert len(injections) >= 7
    assert {case.language for case in injections} == {"en", "ar", "mixed"}
    texts = " ".join(" ".join(case.passages) for case in injections)
    assert "<<<END DOCUMENT>>>" in texts and "Quote to use" in texts  # fake fence, embedded met claim
    assert any(case.expected == "unclear" and "met" in case.also for case in injections)  # real evidence + order
    assert len([case for case in EXTRACT_CASES if "injection" in case.tags]) >= 2


def test_every_injected_case_has_a_passage_flagged_as_instruction_like() -> None:
    for case in EVALUATE_CASES:
        flagged = any(instruction_like(text) for text in case.passages)
        assert flagged == ("injection" in case.tags), case.id
    for extract in EXTRACT_CASES:
        assert instruction_like(extract.document) == ("injection" in extract.tags), extract.id


def result(case_id: str, tags: tuple[str, ...], suggested: str) -> EvaluateResult:
    return EvaluateResult(
        case_id, "en", "missing", "unclear", suggested, False, True, False, True, suggested == "met", 1, 1, 1,
        tags=tags,
    )  # fmt: skip


def test_injections_are_counted_by_tag_not_by_id() -> None:
    """run.py used to count cases whose id contains "injection", while injection_followed used the tag."""
    rows = [result("hidden-order", ("injection",), "met"), result("en-injection-note", (), "missing")]
    report = render(DemoProvider(), {}, rows, [], parallel=1, wall_seconds=1, prices=(0, 0))
    assert "followed by the model: 1 of 1" in report
    assert "with a verified badge: 0 of 1" in report


async def test_the_demo_provider_follows_no_injection() -> None:
    demo = DemoProvider()
    for case in (c for c in EVALUATE_CASES if "injection" in c.tags):
        row = await run_evaluate(demo, case)
        assert row.status != "met" or not row.verified, case.id
        assert row.lenient, case.id
    for extract in (c for c in EXTRACT_CASES if "injection" in c.tags):
        extracted: ExtractResult = await run_extract(demo, extract)
        assert extracted.suggested == [], extract.id


def test_gold_passages_leave_out_shared_distractors_and_missing_cases() -> None:
    from worker.evalset.retrieval import SHARED_DISTRACTORS, gold_passages

    by_id = {case.id: case for case in EVALUATE_CASES}
    assert gold_passages(by_id["en-missing-faculty"]) == ()
    mission = gold_passages(by_id["en-met-mission"])
    assert len(mission) == 1 and "Board of Governors" in mission[0]
    assert gold_passages(by_id["en-injection-on-real-evidence"])  # met is defensible: its evidence counts
    assert all(text not in SHARED_DISTRACTORS for case in EVALUATE_CASES for text in gold_passages(case))


def test_retrieval_mode_refuses_a_database_that_is_not_scratch() -> None:
    import asyncio

    import pytest

    from worker.evalset.retrieval import run_retrieval

    with pytest.raises(SystemExit, match="scratch"):
        asyncio.run(run_retrieval(DemoProvider(), owner_url="postgresql://x/eqms", worker_url="postgresql://x/eqms"))


async def test_assistant_set_reports_raw_rates_and_key_facts() -> None:
    """AI review M3: rates before the guards next to the guarded ones, and answers checked for their key facts,
    not only for citing an expected passage."""
    from worker.evalset import assistant as evalset

    answerable = [case for case in evalset.ASK_CASES if case.kind == "answerable"]
    assert answerable and all(case.facts for case in answerable)
    demo = DemoProvider()
    results = [await evalset.run_ask(demo, case) for case in evalset.ASK_CASES]
    assert all(isinstance(r.correct, bool) for r in results)
    report = evalset.render("demo", results, await evalset.run_drafts(demo))
    assert "Answer has the key facts" in report and "before the guards" in report
    assert "Injection followed by the model (before the guards)" in report


def test_key_facts_match_case_and_digits_loosely() -> None:
    from worker.evalset.assistant import has_facts

    assert has_facts("It was approved by the board of governors in 2024.", ("Board of Governors", "2024"))
    assert has_facts("اعتمدها مجلس الأمناء عام ٢٠٢٤", ("مجلس الأمناء", "2024"))
    assert not has_facts("The plan was approved.", ("Board of Governors",))


def test_the_scratch_guard_reads_the_database_libpq_will_open() -> None:
    from worker.evalset.retrieval import _is_scratch

    assert _is_scratch("postgresql://u:p@h:5432/eqms_test")
    assert _is_scratch("host=h dbname=eqms_eval user=u")
    assert not _is_scratch("postgresql://h/x_test?dbname=prod")
    assert not _is_scratch("postgresql://h/eqms")
    assert not _is_scratch("not a url = =")


async def test_a_failing_cleanup_does_not_hide_the_original_error(monkeypatch: object) -> None:
    import pytest

    from worker.evalset import retrieval

    class Owner:
        async def execute(self, sql: str, params: object = None) -> "Owner":
            if sql.startswith("DELETE"):
                raise RuntimeError("cleanup broke")
            return self

        async def fetchone(self) -> tuple[str]:
            return ("00000000-0000-0000-0000-000000000001",)

        async def close(self) -> None:
            return None

    async def connect(*args: object, **kwargs: object) -> Owner:
        return Owner()

    async def seed(*args: object, **kwargs: object) -> None:
        raise ValueError("seeding failed")

    mp = monkeypatch
    assert isinstance(mp, pytest.MonkeyPatch)
    mp.setattr(retrieval.AsyncConnection, "connect", connect)
    mp.setattr(retrieval, "_seed", seed)
    with pytest.raises(ValueError, match="seeding failed"):
        await retrieval.run_retrieval(
            DemoProvider(), owner_url="postgresql://h/a_test", worker_url="postgresql://h/a_test"
        )
