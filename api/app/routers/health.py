from fastapi import APIRouter

from app.schemas.health import Liveness, SystemStatus
from app.services.health import read_status

router = APIRouter(tags=["health"])


@router.get("/health", response_model=Liveness)
async def liveness() -> Liveness:
    """Docker liveness probe. No database call, no secret, nothing revealed."""
    return Liveness(status="ok")


@router.get("/v1/status", response_model=SystemStatus)
async def status() -> SystemStatus:
    """Readiness: database reachable and migrated. Used by the web health route and the 5-minute probe (2.9)."""
    return await read_status()
