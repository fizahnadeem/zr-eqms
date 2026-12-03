from collections.abc import Callable
from datetime import UTC, datetime

from fastapi import Request

Clock = Callable[[], datetime]


def utcnow() -> datetime:
    return datetime.now(UTC)


def get_clock(request: Request) -> Clock:
    """Tests replace the clock through app.state.clock to check expiry without waiting."""
    clock: Clock | None = getattr(request.app.state, "clock", None)
    return clock or utcnow
