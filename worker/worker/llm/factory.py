from worker.config import Settings
from worker.llm.demo import DemoProvider
from worker.llm.gemini import GeminiProvider
from worker.llm.provider import LlmProvider


def build_provider(settings: Settings) -> LlmProvider:
    if settings.llm_provider == "gemini":
        return GeminiProvider(settings)
    return DemoProvider()
