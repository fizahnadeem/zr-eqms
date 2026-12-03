import uuid
from dataclasses import dataclass
from datetime import datetime

from app.core.permissions import Role


@dataclass(frozen=True)
class Principal:
    """The signed-in caller: who they are, their university and their role."""

    user_id: uuid.UUID
    university_id: uuid.UUID
    university_name: str
    role: Role
    email: str
    name: str
    access_expires_at: datetime | None
