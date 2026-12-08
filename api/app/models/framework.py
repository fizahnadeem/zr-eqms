import uuid

from sqlalchemy import Boolean, ForeignKey, ForeignKeyConstraint, Integer, SmallInteger, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAtMixin, IdMixin, TenantMixin


class Framework(IdMixin, TenantMixin, CreatedAtMixin, Base):
    """An imported accreditation framework at one version (ACC-1). A new version is a new row."""

    __tablename__ = "frameworks"

    code: Mapped[str] = mapped_column(String(60))
    name: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(String(200))
    version: Mapped[str] = mapped_column(String(40))
    imported_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    # REG-1: the regulator's template this copy came from, and whether the university uses it (migration 0010).
    template_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("framework_templates.id", ondelete="SET NULL"), index=True
    )
    active: Mapped[bool] = mapped_column(Boolean, server_default="true")

    criteria: Mapped[list["Criterion"]] = relationship(
        back_populates="framework", order_by="Criterion.position", cascade="all, delete-orphan"
    )


class Criterion(IdMixin, TenantMixin, Base):
    __tablename__ = "criteria"
    __table_args__ = (
        ForeignKeyConstraint(
            ["university_id", "framework_id"], ["frameworks.university_id", "frameworks.id"], ondelete="CASCADE"
        ),
    )

    framework_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    code: Mapped[str] = mapped_column(String(60))
    standard: Mapped[str] = mapped_column(String(200))
    title: Mapped[str] = mapped_column(String(500))
    weight: Mapped[int] = mapped_column(SmallInteger)
    position: Mapped[int] = mapped_column(Integer)
    active: Mapped[bool] = mapped_column(Boolean, server_default="true")  # follows its framework

    framework: Mapped[Framework] = relationship(back_populates="criteria")
