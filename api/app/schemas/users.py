from datetime import date, datetime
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
    # Last day of access (UTC), or None for no end. Access ends when the day is over (phase 9).
    access_expires_on: date | None
    access_expired: bool
    # Single sign-on (AUTH-3): linked to an identity-provider account. The id itself is never shown.
    sso_linked: bool = False
    # Role scoping (phase 11): a Dean's college; a Programme Coordinator's programmes.
    college_id: str | None = None
    program_ids: list[str] = Field(default_factory=list)


class InviteUser(CamelModel):
    email: str = Field(max_length=320)
    name: str = Field(min_length=1, max_length=200)
    role: Role
    program: str | None = Field(default=None, max_length=200)
    # Required in effect for external reviewers: when missing, the default reviewer period applies.
    access_expires_on: date | None = None


class UpdateUser(CamelModel):
    role: Role | None = None
    status: Literal["active", "suspended"] | None = None
    # Sent as null to remove the end (not allowed for external reviewers); left out to keep it.
    access_expires_on: date | None = None


class AuditEntryOut(CamelModel):
    """Matches frontend/features/admin/types.ts AuditEntry."""

    id: str
    at: datetime
    actor: str
    action: str
    target: str
    target_type: str = ""  # phase 11
