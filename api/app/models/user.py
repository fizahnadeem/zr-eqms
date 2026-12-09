import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import CheckConstraint, DateTime, String, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin


class UserStatus(StrEnum):
    INVITED = "invited"  # may sign in; becomes active at first sign-in
    ACTIVE = "active"
    SUSPENDED = "suspended"  # cannot sign in; open sessions stop working at the next request


class User(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """A person who signs in. Belongs to exactly one university (AUTH-2)."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "role IN ('qaDirector', 'dean', 'programCoordinator', 'faculty', 'externalReviewer', 'universityAdmin')",
            name="role",
        ),
        CheckConstraint("status IN ('invited', 'active', 'suspended')", name="status"),
    )

    # Stored normalised (lower case). Unique across universities: one address, one account.
    email: Mapped[str] = mapped_column(String(320), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(40))
    program: Mapped[str | None] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(20), server_default=UserStatus.INVITED.value)
    # Time-limited access (phase 9): always set for external reviewers. Access ends at this instant.
    access_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The end of access a reminder email was sent for (services/access.py).
    access_reminded_for: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Single sign-on (AUTH-3): the identity provider's stable id for this person, linked at their first SSO sign-in
    # with a verified email; unique within the university, cleared only by an administrator.
    sso_subject: Mapped[str | None] = mapped_column(String(255))
    # Role scoping (phase 11): a Dean's college. Coordinators use user_programs; Faculty courses.instructor_id.
    college_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    # Phase 11: email choices (services/preferences.py); empty means the defaults.
    notification_prefs: Mapped[dict[str, bool]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)
