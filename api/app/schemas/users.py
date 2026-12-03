from datetime import datetime
from typing import Literal

from pydantic import Field

from app.core.permissions import Role
from app.schemas.auth import CamelModel


class UserOut(CamelModel):
    """Matches frontend/features/admin/types.ts AdminUser."""

    id: str
    name: str
    email: str
    role: Role
    program: str
    status: Literal["invited", "active", "suspended"]
    last_active: datetime


class InviteUser(CamelModel):
    email: str = Field(max_length=320)
    name: str = Field(min_length=1, max_length=200)
    role: Role
    program: str | None = Field(default=None, max_length=200)


class UpdateUser(CamelModel):
    role: Role | None = None
    status: Literal["active", "suspended"] | None = None


class AuditEntryOut(CamelModel):
    """Matches frontend/features/admin/types.ts AuditEntry."""

    id: str
    at: datetime
    actor: str
    action: str
    target: str
