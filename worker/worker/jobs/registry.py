from collections.abc import Awaitable, Callable
from typing import Any

from worker.jobs import analyse_document, evaluate_criterion, llm_smoke, process_document
from worker.jobs.context import JobContext

Handler = Callable[[JobContext, dict[str, Any]], Awaitable[dict[str, Any]]]

# Job kinds and their handlers. Payloads carry identifiers only, never document text.
HANDLERS: dict[str, Handler] = {
    "llm_smoke": llm_smoke.run,
    "process_document": process_document.run,
    "analyse_document": analyse_document.run,
    "evaluate_criterion": evaluate_criterion.run,
}
