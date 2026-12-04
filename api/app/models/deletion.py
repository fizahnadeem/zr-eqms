"""Records of carried-out "Delete my data" requests (EVD-3; migration 0005). Identifiers and counts only."""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, TenantMixin


class DeletionRequest(IdMixin, TenantMixin, Base):
    __tablename__ = "deletion_requests"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))  # no foreign key: the user is gone
    role: Mapped[str] = mapped_column(String(40))
    documents_deleted: Mapped[int] = mapped_column(Integer)
    files_deleted: Mapped[int] = mapped_column(Integer)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    backups_clear_by: Mapped[datetime] = mapped_column(DateTime(timezone=True))
