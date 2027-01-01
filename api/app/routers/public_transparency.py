"""The public transparency page (GOV-1): a university's approved and published policies, its published committees
and its contact email, for anyone, without signing in. Nothing shows unless a person approved it (services/
governance.py). An unknown slug and a page that is switched off give the same 404. Rate limited per client address
(the address itself is not stored)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.config import get_settings
from app.core.errors import rate_limited
from app.core.ratelimit import RateLimiter
from app.routers.deps import client_ip, get_rate_limiter
from app.schemas.governance import PublicTransparencyOut
from app.services import governance

router = APIRouter(prefix="/v1/public/transparency", tags=["public"])
Limiter = Annotated[RateLimiter, Depends(get_rate_limiter)]
READS_PER_IP = 60


@router.get("/{slug}", response_model=PublicTransparencyOut, response_model_by_alias=True)
async def public_transparency(slug: str, request: Request, limiter: Limiter) -> PublicTransparencyOut:
    if not limiter.allow(
        f"transparency:ip:{client_ip(request)}", READS_PER_IP, get_settings().rate_limit_window_seconds
    ):
        raise rate_limited(get_settings().rate_limit_window_seconds)
    return await governance.public_transparency(slug)
