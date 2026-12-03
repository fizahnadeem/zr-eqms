"""Framework import (ACC-1). Each import is a new, immutable version; the same code and version twice is refused."""

import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import ApiError
from app.core.principal import Principal
from app.models import Criterion, Framework
from app.schemas.frameworks import FrameworkImport, FrameworkOut
from app.services import audit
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


async def import_framework(
    session: AsyncSession, university_id: uuid.UUID, actor: Principal | None, body: FrameworkImport
) -> Framework:
    """actor is None for operator imports (python -m app.cli import-framework)."""
    framework = Framework(
        university_id=university_id,
        code=body.code,
        name=body.name.strip(),
        body=body.body.strip(),
        version=body.version.strip(),
        imported_by=actor.user_id if actor else None,
    )
    framework.criteria = [
        Criterion(
            university_id=framework.university_id,
            code=item.code,
            standard=item.standard.strip(),
            title=item.title.strip(),
            weight=item.weight,
            position=index,
        )
        for index, item in enumerate(body.criteria)
    ]
    session.add(framework)
    try:
        async with session.begin_nested():
            await session.flush()
    except IntegrityError:
        raise ApiError(409, "framework_version_exists") from None
    await session.refresh(framework, ["created_at", "criteria"])
    await audit.record(
        session,
        "frameworkImported",
        university_id=framework.university_id,
        actor_id=actor.user_id if actor else None,
        actor_label=actor.name if actor else "operator",
        target_type="framework",
        target_id=f"{framework.code} {framework.version}",
        details={"criteria": len(body.criteria)},
    )
    return framework
