import uuid
from typing import Any

from sqlalchemy import ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin


class AuditLog(IdMixin, CreatedAtMixin, Base):
    """One row per create, update, delete and approval (rule 3.4). Append-only: the migration blocks UPDATE and DELETE.

    action uses the same names as the frontend's AUDIT_ACTIONS (features/admin/types.ts).
    """

    __tablename__ = "audit_log"

    # Null only for platform events (no university). Universities never see those rows.
    university_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("universities.id", ondelete="CASCADE"), index=True
    )
    # Null for system actions (worker, migrations).
    actor_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    actor_label: Mapped[str] = mapped_column(String(120))
    action: Mapped[str] = mapped_column(String(60))
    target_type: Mapped[str] = mapped_column(String(60))
    target_id: Mapped[str] = mapped_column(String(120))
    # Changed field names and identifiers, never document text or personal data.
    details: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
