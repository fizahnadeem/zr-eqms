from typing import Literal

from pydantic import BaseModel

Health = Literal["ok", "unavailable"]


class Liveness(BaseModel):
    status: Literal["ok"]


class SystemStatus(BaseModel):
    status: Health
    database: Health
    migration: str | None
