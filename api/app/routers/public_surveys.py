"""Public survey link (SUR-1): respondents answer without signing in. The university comes from the survey's
unguessable token; responses store the answers and the language only, never who answered or from where. Rate
limited per client address (the address itself is not stored)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.ratelimit import RateLimiter
from app.db.session import tenant_session
from app.routers.deps import Now, client_ip, get_rate_limiter
from app.schemas.quality import PublicSurveyOut, ResponseIn
from app.services import surveys as surveys_service

router = APIRouter(prefix="/v1/public/surveys", tags=["public"])
Limiter = Annotated[RateLimiter, Depends(get_rate_limiter)]
RESPONSES_PER_IP = 30


@router.get("/{token}", response_model=PublicSurveyOut, response_model_by_alias=True)
async def public_survey(token: str, current: Now) -> PublicSurveyOut:
    university_id = await surveys_service.university_for_token(token)
    async with tenant_session(university_id) as session:
        return await surveys_service.public_survey(session, token, current.date())


@router.post("/{token}/responses", status_code=201)
async def respond(token: str, body: ResponseIn, request: Request, current: Now, limiter: Limiter) -> Response:
    window = get_settings().rate_limit_window_seconds
    if not limiter.allow(f"survey:ip:{client_ip(request)}", RESPONSES_PER_IP, window):
        raise ApiError(429, "rate_limited")
    university_id = await surveys_service.university_for_token(token)
    async with tenant_session(university_id) as session:
        await surveys_service.respond(session, token, body.language, body.answers, current)
    return Response(status_code=201)
