from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    """JSON uses camelCase, like the frontend's TypeScript types."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class LinkRequest(CamelModel):
    email: str = Field(max_length=320)


class LinkRequested(CamelModel):
    link_minutes: int


class DevUser(CamelModel):
    email: str
    name: str
    role: str


class VerifyRequest(CamelModel):
    token: str = Field(max_length=200)


class Me(CamelModel):
    user_id: str
    email: str
    name: str
    role: str
    university_id: str
    university_name: str
    access_expires_at: datetime | None
    data_mode: str
    # Phase 10 (COM-1): the university's plan and what it unlocks (app/core/plans.py).
    plan: str = "basic"
    features: list[str] = []
    # Returned by verify and csrf only. The browser keeps it in memory and sends it as X-CSRF-Token.
    csrf_token: str | None = None
