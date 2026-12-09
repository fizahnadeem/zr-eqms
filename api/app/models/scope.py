"""Role scoping (phase 11, AUTH-2): colleges and the programmes a Programme Coordinator runs (migration 0016).

A Dean's college is users.college_id; a Faculty member's courses are courses.instructor_id. See services/scope.py.
"""

import uuid

from sqlalchemy import String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin


class College(IdMixin, TenantMixin, CreatedAtMixin, Base):
    __tablename__ = "colleges"

    code: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(200))


class UserProgram(TenantMixin, Base):
    __tablename__ = "user_programs"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    program_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
