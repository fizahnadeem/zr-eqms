from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin


class University(IdMixin, CreatedAtMixin, Base):
    """The tenant. Not tenant-scoped itself; every other business table points here."""

    __tablename__ = "universities"
    __table_args__ = (CheckConstraint("status IN ('active', 'suspended')", name="status"),)

    name: Mapped[str] = mapped_column(String(200))
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    status: Mapped[str] = mapped_column(String(20), server_default="active")
    # Demo access ends here for every user of the university (requirements 1.6, phase 9).
    access_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set while a written approval for real data is in force (real_data_approvals, services/pilot.py).
    real_data_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
