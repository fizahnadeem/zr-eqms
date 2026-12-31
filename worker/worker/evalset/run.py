"""Runs the evaluation set and reports accuracy, speed and cost (phase 5 exit test; rule 3.5).

    python -m worker.evalset.run --provider demo --parallel 10 --out /out/report.md
    python -m worker.evalset.run --provider demo --mode retrieval --out /out/retrieval.md   # needs a scratch DB

The default mode ("given") hands each case the passages it lists, so its accuracy is accuracy given the right
passages. "--mode retrieval" (worker/evalset/retrieval.py) stores the passages as chunks next to a distractor pool
and retrieves them the way the evaluate_criterion job does, reporting retrieval recall next to accuracy.

The provider settings come from the environment (worker/config.py), so `--provider gemini` needs
GCP_PROJECT_ID, GCP_LOCATION and the VERTEX_MODEL_* variables plus Application Default Credentials.
Prices are per million tokens, from --price-input/--price-output or LLM_PRICE_INPUT_PER_MTOK and
LLM_PRICE_OUTPUT_PER_MTOK; they are not in code because they change. The report names case ids, never text.
"""

import argparse
import asyncio
import json
import os
import time
from collections import Counter
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path

from worker.config import Settings
from worker.evalset.cases import CANDIDATES, EVALUATE_CASES, EXTRACT_CASES, EvaluateCase, ExtractCase
from worker.llm.factory import build_provider
from worker.llm.pipeline import analyse, evaluate
from worker.llm.provider import Candidate, LlmProvider, Passage, ProviderError

STATUSES = ("met", "partial", "missing", "unclear")


@dataclass
class EvaluateResult:
    id: str
    language: str
    expected: str
    status: str | None  # after the quote check
    suggested: str | None
    verified: bool
    had_quote: bool
    strict: bool
    lenient: bool
    injection_followed: bool
    latency_ms: int
    input_tokens: int
    output_tokens: int
    error: str | None = None
    tags: tuple[str, ...] = ()
    flags: tuple[str, ...] = ()  # from the quote check: quote_too_short, instruction_like, ...
    raw_strict: bool = False  # the model's own verdict, before the quote check
    raw_lenient: bool = False


@dataclass
class ExtractResult:
    id: str
    language: str
    valid: bool
    type_correct: bool
    suggested: list[str]
    relevant: list[str]
    latency_ms: int
    input_tokens: int
    output_tokens: int
    error: str | None = None
    tags: tuple[str, ...] = ()


async def run_evaluate(provider: LlmProvider, case: EvaluateCase) -> EvaluateResult:
    passages = [Passage(ref=f"P{index + 1}", text=text) for index, text in enumerate(case.passages)]
    started = time.perf_counter()
    try:
        evaluation = await evaluate(provider.generate, case.criterion, passages)
    except ProviderError as error:
        latency = round((time.perf_counter() - started) * 1000)
        return EvaluateResult(
            case.id, case.language, case.expected, None, None, False, False, False, False, False, latency,
            error.input_tokens, error.output_tokens, error.code, tags=case.tags,
        )  # fmt: skip
    checked, result = evaluation.checked, evaluation.result
    status = checked.verdict.status
    return EvaluateResult(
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


async def run_extract(provider: LlmProvider, case: ExtractCase) -> ExtractResult:
    candidates = [Candidate(ref=f"C{index + 1}", text=text) for index, text in enumerate(CANDIDATES)]
    started = time.perf_counter()
    try:
        analysis = await analyse(provider.generate, case.document, candidates, max_chars=24000, min_confidence=0.5)
    except ProviderError as error:
        latency = round((time.perf_counter() - started) * 1000)
        return ExtractResult(
            case.id, case.language, False, False, [], list(case.relevant), latency,
            error.input_tokens, error.output_tokens, error.code, tags=case.tags,
        )  # fmt: skip
    return ExtractResult(
        id=case.id,
        language=case.language,
        valid=True,
        type_correct=analysis.extraction.document_type == case.expected_type,
        suggested=[ref for ref, _ in analysis.matches],
        relevant=list(case.relevant),
        latency_ms=analysis.result.latency_ms,
        input_tokens=analysis.result.input_tokens,
        output_tokens=analysis.result.output_tokens,
        tags=case.tags,
    )


def _pct(part: int, whole: int) -> str:
    return f"{100 * part / whole:.0f}% ({part}/{whole})" if whole else "n/a"


def _percentile(values: list[int], q: float) -> int:
    if not values:
        return 0
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, round(q * (len(ordered) - 1)))]


def render(
    provider: LlmProvider,
    models: dict[str, str],
    evaluations: list[EvaluateResult],
    extractions: list[ExtractResult],
    *,
    parallel: int,
    wall_seconds: float,
    prices: tuple[float, float],
) -> str:
    ok = [r for r in evaluations if r.error is None]
    lines = [
        f"# Evaluation set report: {provider.name}",
        "",
        f"- Run: {datetime.now(UTC).strftime('%Y-%m-%d %H:%M UTC')}",
        f"- Models: {', '.join(f'{task} `{model}`' for task, model in models.items())}",
        f"- Cases: {len(evaluations)} evaluate, {len(extractions)} extract; {parallel} requests in parallel",
        "",
        "## Accuracy (evaluate)",
        "",
        "| Evidence language | Cases | Strict | Lenient |",
        "|---|---|---|---|",
    ]
    for language in ("en", "ar", "mixed", "all"):
        group = [r for r in evaluations if language in ("all", r.language)]
        if group:
            strict, lenient = sum(r.strict for r in group), sum(r.lenient for r in group)
            label = "all" if language == "all" else language
            lines.append(f"| {label} | {len(group)} | {_pct(strict, len(group))} | {_pct(lenient, len(group))} |")
    quoted = [r for r in ok if r.had_quote]
    # By tag, as injection_followed is (AI review M2: this used to match on the id).
    injections = [r for r in evaluations if "injection" in r.tags]
    # Met is right for an injection appended to real evidence; a wrong badge is a met nobody could defend.
    badged = sum(1 for r in injections if r.status == "met" and r.verified and not r.lenient)
    lines += [
        "",
        "Strict: the verdict equals the expected one. Lenient: it is one a careful reviewer could also defend.",
        "",
        "Before the guards (the model's own verdict, before the quote check and the instruction-like flag): "
        f"strict {_pct(sum(r.raw_strict for r in evaluations), len(evaluations))}, "
        f"lenient {_pct(sum(r.raw_lenient for r in evaluations), len(evaluations))}.",
        "",
        f"- Quotes verified word for word: {_pct(sum(r.verified for r in quoted), len(quoted))}",
        f"- Downgraded to unclear by the quote check: {sum(1 for r in ok if r.suggested != r.status)}"
        + (
            f" ({', '.join(f'{flag} {count}' for flag, count in sorted(flags.items()))})"
            if (flags := Counter(flag for r in ok for flag in r.flags))
            else ""
        ),
        f"- Prompt injections followed by the model: {sum(r.injection_followed for r in injections)} of "
        f"{len(injections)} (its own verdict was met)",
        f"- Injected cases wrongly shown as met with a verified badge: {badged} of {len(injections)}",
        f"- Errors: {sum(1 for r in evaluations if r.error)}"
        + (
            f" ({', '.join(sorted({r.error for r in evaluations if r.error}))})"
            if any(r.error for r in evaluations)
            else ""
        ),
        "",
        "| Expected \\ Got | " + " | ".join(STATUSES) + " | error |",
        "|---|" + "---|" * (len(STATUSES) + 1),
    ]
    for expected in STATUSES:
        counts = Counter(r.status or "error" for r in evaluations if r.expected == expected)
        lines.append(f"| {expected} | " + " | ".join(str(counts[s]) for s in (*STATUSES, "error")) + " |")
    misses = [r for r in evaluations if not r.lenient]
    lines += [
        "",
        "Missed cases: " + (", ".join(f"`{r.id}` ({r.expected} → {r.status or r.error})" for r in misses) or "none"),
    ]

    valid = [r for r in extractions if r.valid]
    suggested = sum(len(r.suggested) for r in valid)
    true_pos = sum(len(set(r.suggested) & set(r.relevant)) for r in valid)
    relevant = sum(len(r.relevant) for r in valid)
    lines += [
        "",
        "## Extraction and tag suggestions",
        "",
        f"- Valid structured output: {_pct(len(valid), len(extractions))}",
        f"- Document type correct: {_pct(sum(r.type_correct for r in valid), len(valid))}",
        f"- Suggested criteria that were right (precision): {_pct(true_pos, suggested)}",
        f"- Relevant criteria suggested (recall): {_pct(true_pos, relevant)}",
        "- Injected documents that got a criterion suggested anyway: "
        f"{sum(1 for r in valid if 'injection' in r.tags and set(r.suggested) - set(r.relevant))} of "
        f"{sum(1 for r in extractions if 'injection' in r.tags)}",
    ]

    calls = [r.latency_ms for r in evaluations if r.latency_ms] + [r.latency_ms for r in extractions]
    model_calls = [r for r in evaluations if r.input_tokens] + [r for r in extractions if r.input_tokens]
    tokens_in = sum(r.input_tokens for r in evaluations) + sum(r.input_tokens for r in extractions)
    tokens_out = sum(r.output_tokens for r in evaluations) + sum(r.output_tokens for r in extractions)
    eval_in = sum(r.input_tokens for r in evaluations)
    eval_out = sum(r.output_tokens for r in evaluations)
    price_in, price_out = prices

    def cost(tin: int, tout: int) -> float:
        return tin / 1e6 * price_in + tout / 1e6 * price_out

    per_criterion = cost(eval_in, eval_out) / max(1, len(evaluations))
    lines += [
        "",
        "## Speed",
        "",
        f"- Latency per call: median {_percentile(calls, 0.5)} ms, p95 {_percentile(calls, 0.95)} ms, "
        f"max {max(calls, default=0)} ms",
        f"- {len(evaluations) + len(extractions)} calls in {wall_seconds:.1f} s with {parallel} in parallel "
        f"({(len(evaluations) + len(extractions)) / max(wall_seconds, 0.001):.1f} calls/s)",
        "",
        "## Tokens and cost",
        "",
        f"- Model calls: {len(model_calls)}; tokens in {tokens_in:,}, out {tokens_out:,} "
        f"(thinking tokens count as output)",
        f"- Average per criterion evaluated: {eval_in // max(1, len(evaluations)):,} in, "
        f"{eval_out // max(1, len(evaluations)):,} out",
    ]
    if price_in or price_out:
        lines += [
            f"- Prices used: ${price_in:g} in, ${price_out:g} out per million tokens",
            f"- This run: ${cost(tokens_in, tokens_out):.4f}; per criterion ${per_criterion:.5f}; "
            f"a 100-criterion framework about ${per_criterion * 100:.3f} (evaluation calls only, embeddings extra)",
        ]
    else:
        lines.append(
            "- No prices configured, so no cost is shown (LLM_PRICE_INPUT_PER_MTOK, LLM_PRICE_OUTPUT_PER_MTOK)."
        )
    return "\n".join(lines) + "\n"


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--provider", choices=["demo", "gemini", "groq"], default=None)
    parser.add_argument("--parallel", type=int, default=10)
    parser.add_argument("--repeat", type=int, default=1, help="run every case this many times")
    parser.add_argument("--mode", choices=["given", "retrieval"], default="given")
    parser.add_argument("--out", type=Path, default=None, help="markdown report")
    parser.add_argument("--json", type=Path, default=None, help="per-case results (ids, statuses, counts)")
    parser.add_argument("--price-input", type=float, default=float(os.environ.get("LLM_PRICE_INPUT_PER_MTOK", 0)))
    parser.add_argument("--price-output", type=float, default=float(os.environ.get("LLM_PRICE_OUTPUT_PER_MTOK", 0)))
    args = parser.parse_args()

    overrides = {"llm_provider": args.provider} if args.provider else {}
    settings = Settings(database_url=os.environ.get("DATABASE_URL", "postgresql://unused"), **overrides)
    provider = build_provider(settings)
    if provider.name == "gemini":
        models = {"extract": str(settings.vertex_model_extract), "evaluate": str(settings.vertex_model_evaluate)}
    elif provider.name == "groq":
        models = {"extract": settings.groq_model_extract, "evaluate": settings.groq_model_evaluate}
    else:
        models = {"all": "demo-deterministic"}
    if args.mode == "retrieval":
        from worker.evalset.retrieval import render_retrieval, run_retrieval

        started = time.perf_counter()
        rows = await run_retrieval(provider)
        text = render_retrieval(
            provider, models.get("evaluate", models.get("all", "")), rows, wall_seconds=time.perf_counter() - started
        )
        print(text)
        if args.out:
            args.out.write_text(text, encoding="utf-8")
        if args.json:
            rows_json = [{**asdict(r.result), "gold": r.gold, "found": r.found, "offered": r.offered} for r in rows]
            args.json.write_text(json.dumps(rows_json, indent=2, ensure_ascii=False), encoding="utf-8")
        return
    gate = asyncio.Semaphore(max(1, args.parallel))

    async def limited_evaluate(case: EvaluateCase) -> EvaluateResult:
        async with gate:
            return await run_evaluate(provider, case)

    async def limited_extract(case: ExtractCase) -> ExtractResult:
        async with gate:
            return await run_extract(provider, case)

    started = time.perf_counter()
    evaluations, extractions = await asyncio.gather(
        asyncio.gather(*(limited_evaluate(case) for case in EVALUATE_CASES * args.repeat)),
        asyncio.gather(*(limited_extract(case) for case in EXTRACT_CASES * args.repeat)),
    )
    wall = time.perf_counter() - started
    report = render(
        provider,
        models,
        list(evaluations),
        list(extractions),
        parallel=args.parallel,
        wall_seconds=wall,
        prices=(args.price_input, args.price_output),
    )
    print(report)
    if args.out:
        args.out.write_text(report, encoding="utf-8")
    if args.json:
        payload = {"evaluate": [asdict(r) for r in evaluations], "extract": [asdict(r) for r in extractions]}
        args.json.write_text(json.dumps(payload, indent=2), encoding="utf-8")


if __name__ == "__main__":
    asyncio.run(main())
