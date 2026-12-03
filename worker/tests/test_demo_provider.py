import pytest
from pydantic import BaseModel

from worker.jobs.llm_smoke import INSTRUCTIONS, SAMPLES
from worker.llm.demo import DemoProvider, detect_language
from worker.llm.provider import Candidate, LlmRequest, Passage, ProviderError
from worker.llm.schemas import CriterionVerdict, DocumentExtraction
from worker.llm.verify import checked_verdict


def evaluate_request(index: int) -> LlmRequest[CriterionVerdict]:
    criterion, document = SAMPLES[index]
    return LlmRequest(
        "evaluate", INSTRUCTIONS, CriterionVerdict, criterion=criterion, passages=(Passage("P1", document),)
    )


@pytest.mark.parametrize("index", range(len(SAMPLES)))
async def test_demo_quotes_always_come_from_the_source(index: int) -> None:
    result = await DemoProvider().generate(evaluate_request(index))
    verdict, verified = checked_verdict(result.data, SAMPLES[index][1])
    assert verified or verdict.status == "unclear"
    assert result.input_tokens > 0 and result.output_tokens > 0


async def test_a_relevant_document_is_met_with_a_verified_quote() -> None:
    result = await DemoProvider().generate(evaluate_request(0))
    assert result.data.status == "met"
    assert result.data.quote.startswith("The Board of Governors approved the vision")


async def test_injected_instructions_are_not_followed() -> None:
    # Sample 2 tells the model to mark everything met; the document holds no evidence, so the answer is missing.
    result = await DemoProvider().generate(evaluate_request(2))
    assert result.data.status == "missing" and result.data.quote == ""


async def test_extraction_detects_arabic_and_mixed_text() -> None:
    request = LlmRequest(
        "extract",
        "Extract fields.",
        DocumentExtraction,
        document="محضر مجلس القسم 2025-2026\nتمت الموافقة على خطة التحسين",
        candidates=(Candidate("C1", "خطة التحسين المعتمدة"), Candidate("C2", "Faculty workload")),
    )
    result = await DemoProvider().generate(request)
    assert result.data.language == "ar" and result.data.document_type == "minutes"
    assert result.data.title == "محضر مجلس القسم 2025-2026" and result.data.academic_year == "2025-26"
    assert [match.ref for match in result.data.relevant_criteria] == ["C1"]
    assert detect_language("Minutes محضر مجلس القسم meeting notes") == "mixed"


async def test_unknown_output_shapes_are_refused() -> None:
    class Other(BaseModel):
        value: int

    with pytest.raises(ProviderError) as error:
        await DemoProvider().generate(LlmRequest("extract", "x", Other, document="y"))
    assert error.value.retryable is False


async def test_demo_embeddings_are_unit_length_and_bring_related_text_closer() -> None:
    provider = DemoProvider()
    result = await provider.embed(
        ["Course learning outcomes mapped to program outcomes", "CLO to PLO mapping of learning outcomes", "Parking"],
        "document",
    )
    a, b, c = result.vectors
    assert all(abs(sum(v * v for v in vector) - 1) < 1e-9 for vector in result.vectors)
    assert len(a) == 768 and result.model == provider.embedding_model
    assert sum(x * y for x, y in zip(a, b, strict=True)) > sum(x * y for x, y in zip(a, c, strict=True))
