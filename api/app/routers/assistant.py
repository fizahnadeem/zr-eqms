"""AI-4 assistant and drafting (phase 11): questions answered from the university's own evidence, and AI
suggestions for self-study sections and course-report narratives. Plan feature "ai". Nothing is stored; a person
decides what, if anything, to keep. Rate-limited per person."""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.errors import ApiError, rate_limited
from app.core.permissions import Right
from app.core.plans import Feature, has_feature
from app.core.principal import Principal
from app.core.ratelimit import RateLimiter
from app.db.session import tenant_session
from app.models import Criterion
from app.routers.deps import CurrentPrincipal, csrf_protect, get_rate_limiter, require, require_feature
from app.schemas.assistant import AskIn, AssistantReply, DraftIn
from app.services import assistant as assistant_service
from app.services import course_files as course_files_service
from app.services import outcomes as outcomes_service
from app.services import scope as scope_service

router = APIRouter(
    prefix="/v1/assistant",
    tags=["assistant"],
    dependencies=[Depends(csrf_protect), Depends(require_feature(Feature.AI))],
)
Limiter = Annotated[RateLimiter, Depends(get_rate_limiter)]
Editor = Annotated[Principal, Depends(require(Right.EDIT))]


def _limit(limiter: RateLimiter, principal: Principal) -> None:
    if not limiter.allow(f"assistant:{principal.user_id}", assistant_service.PER_HOUR, 3600):
        raise rate_limited(3600)


@router.post("/ask", response_model=AssistantReply, response_model_by_alias=True)
async def ask(body: AskIn, principal: CurrentPrincipal, limiter: Limiter) -> AssistantReply:
    """Anyone signed in. Searches only evidence the caller can see: university-wide documents and those of the
    programmes in their scope."""
    async with tenant_session(principal.university_id) as session:
        scope = await scope_service.load(session, principal)
    _limit(limiter, principal)
    return await assistant_service.ask(
        principal.university_id,
        "ask",
        body.locale,
        body.question.strip(),
        programs=None if scope.whole else scope.seen_programs,
    )


@router.post("/draft", response_model=AssistantReply, response_model_by_alias=True)
async def draft(body: DraftIn, editor: Editor, limiter: Limiter) -> AssistantReply:
    """An AI suggestion for a self-study section (criterionId) or a course-report narrative (courseId). Returned
    only: the editor copies what they want into the editor and saves it themselves."""
    async with tenant_session(editor.university_id) as session:
        scope = await scope_service.load(session, editor)
        if body.kind == "selfStudy":
            if body.criterion_id is None or await session.get(Criterion, body.criterion_id) is None:
                raise ApiError(404, "not_found")
            text, target = "-", body.criterion_id
        else:
            if not has_feature(editor.plan, Feature.OUTCOMES):
                raise ApiError(402, "plan_required")
            if body.course_id is None:
                raise ApiError(404, "not_found")
            await scope_service.check_course_change(session, scope, body.course_id)
            figures = course_files_service.draft(
                await outcomes_service.course_out(session, body.course_id), body.locale
            )
            if not figures.sources:  # no marks imported yet: nothing to narrate
                raise ApiError(409, "no_marks")
            text, target = figures.narrative, None
    _limit(limiter, editor)
    return await assistant_service.ask(
        editor.university_id,
        body.kind,
        body.locale,
        text,
        programs=None if scope.whole else scope.seen_programs,
        target=target,
    )
