import logging

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.db.session import system_session
from app.schemas.health import SystemStatus

logger = logging.getLogger("eqms.api.health")


async def read_status() -> SystemStatus:
    try:
        async with system_session() as session:
            revision = (await session.execute(text("SELECT version_num FROM alembic_version"))).scalar_one_or_none()
    except (SQLAlchemyError, OSError) as exc:
        logger.warning("database_unavailable", extra={"error_type": type(exc).__name__})
        return SystemStatus(status="unavailable", database="unavailable", migration=None)
    return SystemStatus(status="ok", database="ok", migration=revision)
