from worker.config import Settings
from worker.llm.demo import DemoProvider
from worker.llm.gemini import GeminiProvider
from worker.llm.groq import GroqProvider
from worker.llm.provider import LlmProvider


def build_provider(settings: Settings) -> LlmProvider:
    if settings.llm_provider == "gemini":
        return GeminiProvider(settings)
    if settings.llm_provider == "groq":
        return GroqProvider(settings)
    return DemoProvider()
