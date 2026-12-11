"""KPIs (KPI-1): the university's KPI library with targets, and the value measured for each period.

The Administer right defines KPIs; the Edit right records values. Recording the same period again replaces its
value (audited with the previous one). A value recorded for a KPI with open findings is added to each finding's
closing-the-loop history, which is how a finding shows that its actions worked (services/findings.py).
"""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.principal import Principal
from app.models import Finding, FindingEvent, Kpi, KpiValue
from app.schemas.quality import KpiIn, KpiOut, KpiPatch, KpiPoint, KpiValueIn
from app.services import audit

# Roles that see every KPI on their dashboard; others see the KPIs their role owns.
SEE_ALL = {Role.QA_DIRECTOR, Role.UNIVERSITY_ADMIN}


def on_target(kpi: Kpi, value: Decimal | None) -> bool | None:
    if value is None:
        return None
    return value >= kpi.target if kpi.direction == "higher" else value <= kpi.target


def _money(value: float) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.01"))


async def _get(session: AsyncSession, kpi_id: uuid.UUID) -> Kpi:
    kpi = await session.get(Kpi, kpi_id)
    if kpi is None:
        raise ApiError(404, "kpi_not_found")
    return kpi


async def _values(session: AsyncSession, kpi_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[KpiValue]]:
    grouped: dict[uuid.UUID, list[KpiValue]] = {kpi_id: [] for kpi_id in kpi_ids}
    if kpi_ids:
        rows = await session.execute(select(KpiValue).where(KpiValue.kpi_id.in_(kpi_ids)).order_by(KpiValue.position))
        for value in rows.scalars():
            grouped[value.kpi_id].append(value)
    return grouped


async def _open_findings(session: AsyncSession) -> dict[uuid.UUID, int]:
    rows = await session.execute(
        select(Finding.kpi_id, func.count())
        .where(Finding.kpi_id.is_not(None), Finding.status != "closed")
        .group_by(Finding.kpi_id)
    )
    return {kpi_id: count for kpi_id, count in rows.all() if kpi_id is not None}


def _out(kpi: Kpi, values: list[KpiValue], open_findings: int) -> KpiOut:
    latest = values[-1].value if values else None
    return KpiOut(
        id=str(kpi.id),
        code=kpi.code,
        name=kpi.name,
        category=kpi.category,
        unit=kpi.unit,
        direction=kpi.direction,
        target=float(kpi.target),
        frequency=kpi.frequency,
        owner_role=kpi.owner_role,
        values=[
            KpiPoint(
                period=value.period,
                value=float(value.value),
                note=value.note,
                recorded_by=value.recorded_by_label,
                recorded_at=value.recorded_at,
            )
            for value in values
        ],
        latest=float(latest) if latest is not None else None,
        on_target=on_target(kpi, latest),
        open_findings=open_findings,
        retired_at=kpi.retired_at,
    )


async def list_kpis(
    session: AsyncSession, principal: Principal, mine: bool = False, include_retired: bool = False
) -> list[KpiOut]:
    """Retired KPIs (phase 11) are left out unless asked for, and never on a dashboard (`mine`)."""
    query = select(Kpi).order_by(Kpi.position, Kpi.code)
    if mine and principal.role not in SEE_ALL:
        query = query.where(Kpi.owner_role == principal.role.value)
    if mine or not include_retired:
        query = query.where(Kpi.retired_at.is_(None))
    kpis = list((await session.execute(query)).scalars())
    values = await _values(session, [kpi.id for kpi in kpis])
    findings = await _open_findings(session)
    return [_out(kpi, values[kpi.id], findings.get(kpi.id, 0)) for kpi in kpis]


async def kpi_out(session: AsyncSession, kpi_id: uuid.UUID) -> KpiOut:
    kpi = await _get(session, kpi_id)
    values = await _values(session, [kpi.id])
    findings = await _open_findings(session)
    return _out(kpi, values[kpi.id], findings.get(kpi.id, 0))


async def create(session: AsyncSession, admin: Principal, body: KpiIn, now: datetime) -> Kpi:
    code = body.code.upper()
    if (await session.execute(select(Kpi.id).where(Kpi.code == code))).first():
        raise ApiError(409, "kpi_exists")
    position = (await session.execute(select(func.coalesce(func.max(Kpi.position), 0)))).scalar_one()
    kpi = Kpi(
        university_id=admin.university_id,
        code=code,
        name=body.name.strip(),
        category=body.category,
        unit=body.unit,
        direction=body.direction,
        target=_money(body.target),
        frequency=body.frequency,
        owner_role=body.owner_role,
        position=position + 1,
        created_at=now,
    )
    session.add(kpi)
    await session.flush()
    await audit.record(
        session,
        "kpiCreated",
        university_id=admin.university_id,
        actor_id=admin.user_id,
        actor_label=admin.name,
        target_type="kpi",
        target_id=code,
        details={"target": str(kpi.target), "direction": kpi.direction},
    )
    return kpi


async def update(session: AsyncSession, admin: Principal, kpi_id: uuid.UUID, body: KpiPatch) -> None:
    """Phase 11: edit the definition. Past values stay as recorded; on-target is worked out again from them."""
    kpi = await _get(session, kpi_id)
    changes: dict[str, dict[str, str]] = {}
    fields = body.model_dump(exclude_unset=True, exclude_none=True)
    for field, value in fields.items():
        new = _money(value) if field == "target" else (value.strip() if isinstance(value, str) else value)
        old = getattr(kpi, field)
        if new != old:
            changes[KpiPatch.model_fields[field].alias or field] = {"from": str(old), "to": str(new)}
            setattr(kpi, field, new)
    if not changes:
        return
    await session.flush()
    await audit.record(
        session,
        "kpiUpdated",
        university_id=admin.university_id,
        actor_id=admin.user_id,
        actor_label=admin.name,
        target_type="kpi",
        target_id=kpi.code,
        details={k: v for k, v in changes.items() if k != "name"} | ({"name": "changed"} if "name" in changes else {}),
    )


async def set_retired(session: AsyncSession, admin: Principal, kpi_id: uuid.UUID, retired: bool, now: datetime) -> None:
    """Retire (no new values, off the lists) or bring back a KPI. Its values and findings stay."""
    kpi = await _get(session, kpi_id)
    if (kpi.retired_at is not None) == retired:
        return
    kpi.retired_at = now if retired else None
    await session.flush()
    await audit.record(
        session,
        "kpiRetired" if retired else "kpiRestored",
        university_id=admin.university_id,
        actor_id=admin.user_id,
        actor_label=admin.name,
        target_type="kpi",
        target_id=kpi.code,
    )


async def record_value(
    session: AsyncSession, editor: Principal, kpi_id: uuid.UUID, body: KpiValueIn, now: datetime
) -> None:
    kpi = await _get(session, kpi_id)
    if kpi.retired_at is not None:
        raise ApiError(409, "kpi_retired")
    period, value = body.period.strip(), _money(body.value)
    if not period:
        raise ApiError(422, "invalid_request", ["period"])
    existing = (
        await session.execute(select(KpiValue).where(KpiValue.kpi_id == kpi.id, KpiValue.period == period))
    ).scalar_one_or_none()
    previous = existing.value if existing else None
    if existing is None:
        position = (
            await session.execute(
                select(func.coalesce(func.max(KpiValue.position), 0)).where(KpiValue.kpi_id == kpi.id)
            )
        ).scalar_one()
        existing = KpiValue(university_id=editor.university_id, kpi_id=kpi.id, period=period, position=position + 1)
        session.add(existing)
    existing.value, existing.note = value, body.note.strip()
    existing.recorded_by, existing.recorded_by_label, existing.recorded_at = editor.user_id, editor.name, now
    await session.flush()

    reached = bool(on_target(kpi, value))
    open_findings = (
        await session.execute(select(Finding).where(Finding.kpi_id == kpi.id, Finding.status != "closed"))
    ).scalars()
    for finding in open_findings:
        session.add(
            FindingEvent(
                university_id=editor.university_id,
                finding_id=finding.id,
                kind="kpiMeasured",
                detail={"period": period, "value": float(value), "target": float(kpi.target), "onTarget": reached},
                actor_id=editor.user_id,
                actor_label=editor.name,
                at=now,
            )
        )
    await session.flush()
    await audit.record(
        session,
        "kpiValueRecorded",
        university_id=editor.university_id,
        actor_id=editor.user_id,
        actor_label=editor.name,
        target_type="kpi",
        target_id=kpi.code,
        details={
            "period": period,
            "value": str(value),
            "previous": str(previous) if previous is not None else None,
            "onTarget": reached,
        },
    )
