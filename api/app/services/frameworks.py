"""A university's frameworks (ACC-1). Since REG-1 they are copies of its regulators' framework versions, made and
activated by the Super Admin (services/regulators.py); inactive copies are hidden by row-level security."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import ApiError
from app.models import Framework
from app.schemas.frameworks import FrameworkOut
from app.services.evaluation import CriterionState, criterion_out, criterion_states


def to_out(
    framework: Framework, *, with_criteria: bool, states: dict[uuid.UUID, CriterionState] | None = None
) -> FrameworkOut:
    return FrameworkOut(
        id=str(framework.id),
        code=framework.code,
        name=framework.name,
        body=framework.body,
        version=framework.version,
        imported_on=framework.created_at.date(),
        criteria_count=len(framework.criteria),
        criteria=[criterion_out(c, (states or {}).get(c.id, CriterionState())) for c in framework.criteria]
        if with_criteria
        else [],
    )


async def list_frameworks(session: AsyncSession) -> list[FrameworkOut]:
    rows = await session.execute(
        select(Framework).options(selectinload(Framework.criteria)).order_by(Framework.name, Framework.version)
    )
    frameworks = list(rows.scalars())
    states = await criterion_states(session, [c.id for framework in frameworks for c in framework.criteria])
    return [to_out(framework, with_criteria=True, states=states) for framework in frameworks]


async def get_framework(session: AsyncSession, framework_id: uuid.UUID) -> Framework:
    framework = await session.get(Framework, framework_id, options=[selectinload(Framework.criteria)])
    if framework is None:
        raise ApiError(404, "framework_not_found")
    return framework


async def framework_detail(session: AsyncSession, framework_id: uuid.UUID) -> FrameworkOut:
    framework = await get_framework(session, framework_id)
    states = await criterion_states(session, [c.id for c in framework.criteria])
    return to_out(framework, with_criteria=True, states=states)
