"""Regulators by region (REG-1).

The Super Admin keeps the catalogue (regulators, rule documents, framework versions) and allocates regulators to
universities: one primary, optional extras. A university uses a framework version once it is activated for it;
activation copies the template into the university's frameworks and criteria (or reactivates the copy it already
has), so reviews, evidence links and self-study keep working as before. Removing a regulator deactivates its
copies; their reviews stay in the database, hidden, and come back if it is allocated again.

Super Admin functions run in platform_session(); the university view runs in tenant_session(), where row-level
security shows only the allocated regulators (migration 0010).
"""

import asyncio
import uuid
from datetime import datetime
from pathlib import Path

from sqlalchemy import func, insert, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.plans import Feature, has_feature
from app.core.principal import Principal
from app.models import (
    Criterion,
    CriterionTemplate,
    Framework,
    FrameworkTemplate,
    Regulator,
    RegulatorDocument,
    University,
    UniversityRegulator,
    User,
)
from app.schemas.frameworks import FrameworkImport
from app.schemas.regulators import (
    AllocatedRegulator,
    AllocationIn,
    FrameworkTemplateOut,
    MyRegulator,
    PlatformUniversityOut,
    RegulatorDocumentOut,
    RegulatorIn,
    RegulatorOut,
    RegulatorUpdate,
    UniversityCreate,
    UniversityFramework,
)
from app.schemas.users import InviteUser
from app.services import audit, billing
from app.services import users as users_service
from app.services.access import last_day
from app.services.actor import Actor
from app.services.files import StoredFile


def _uuid(value: str, code: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError:
        raise ApiError(404, code) from None


async def _record(
    session: AsyncSession,
    actor: Actor,
    action: audit.AuditAction,
    target_type: str,
    target_id: str,
    university_id: uuid.UUID | None = None,
    details: dict[str, object] | None = None,
) -> None:
    await audit.record(
        session,
        action,
        university_id=university_id,
        actor_id=actor.id,
        actor_label=actor.label,
        target_type=target_type,
        target_id=target_id,
        details=details,
    )


# --- Shapes ---


def document_out(document: RegulatorDocument) -> RegulatorDocumentOut:
    return RegulatorDocumentOut(
        id=str(document.id),
        title=document.title,
        edition=document.edition,
        language=document.language,
        file_name=document.file_name,
        kind=document.kind,
        size_bytes=document.size_bytes,
        uploaded_at=document.created_at,
        superseded=document.superseded_at is not None,
    )


def template_out(template: FrameworkTemplate) -> FrameworkTemplateOut:
    return FrameworkTemplateOut(
        id=str(template.id),
        code=template.code,
        name=template.name,
        body=template.body,
        version=template.version,
        criteria_count=len(template.criteria),
        imported_on=template.created_at.date(),
    )


async def _documents(session: AsyncSession, regulator_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[RegulatorDocument]]:
    rows = await session.execute(
        select(RegulatorDocument)
        .where(RegulatorDocument.regulator_id.in_(regulator_ids))
        .order_by(
            RegulatorDocument.superseded_at.is_not(None), RegulatorDocument.title, RegulatorDocument.created_at.desc()
        )
    )
    found: dict[uuid.UUID, list[RegulatorDocument]] = {}
    for document in rows.scalars():
        found.setdefault(document.regulator_id, []).append(document)
    return found


async def _templates(session: AsyncSession, regulator_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[FrameworkTemplate]]:
    rows = await session.execute(
        select(FrameworkTemplate)
        .options(selectinload(FrameworkTemplate.criteria))
        .where(FrameworkTemplate.regulator_id.in_(regulator_ids))
        .order_by(FrameworkTemplate.name, FrameworkTemplate.version)
    )
    found: dict[uuid.UUID, list[FrameworkTemplate]] = {}
    for template in rows.scalars():
        found.setdefault(template.regulator_id, []).append(template)
    return found


# --- Catalogue (Super Admin) ---


async def list_regulators(session: AsyncSession) -> list[RegulatorOut]:
    regulators = list((await session.execute(select(Regulator).order_by(Regulator.region, Regulator.name))).scalars())
    ids = [regulator.id for regulator in regulators]
    documents, templates = await _documents(session, ids), await _templates(session, ids)
    counts = dict(
        (
            await session.execute(
                select(UniversityRegulator.regulator_id, func.count()).group_by(UniversityRegulator.regulator_id)
            )
        ).all()
    )
    return [
        RegulatorOut(
            id=str(regulator.id),
            code=regulator.code,
            name=regulator.name,
            region=regulator.region,
            scope=regulator.scope,
            website=regulator.website,
            notes=regulator.notes,
            documents=[document_out(d) for d in documents.get(regulator.id, [])],
            frameworks=[template_out(t) for t in templates.get(regulator.id, [])],
            universities=counts.get(regulator.id, 0),
        )
        for regulator in regulators
    ]


async def get_regulator(session: AsyncSession, regulator_id: uuid.UUID) -> Regulator:
    regulator = await session.get(Regulator, regulator_id)
    if regulator is None:
        raise ApiError(404, "regulator_not_found")
    return regulator


async def regulator_detail(session: AsyncSession, regulator_id: uuid.UUID) -> RegulatorOut:
    await get_regulator(session, regulator_id)
    return next(r for r in await list_regulators(session) if r.id == str(regulator_id))


async def create_regulator(session: AsyncSession, actor: Actor, body: RegulatorIn) -> Regulator:
    regulator = Regulator(
        code=body.code,
        name=body.name.strip(),
        region=body.region.strip(),
        scope=body.scope.strip(),
        website=body.website.strip(),
        notes=body.notes.strip(),
    )
    session.add(regulator)
    try:
        async with session.begin_nested():
            await session.flush()
    except IntegrityError:
        raise ApiError(409, "regulator_code_exists", ["code"]) from None
    await session.refresh(regulator)
    await _record(session, actor, "regulatorAdded", "regulator", regulator.code, details={"region": regulator.region})
    return regulator


async def update_regulator(session: AsyncSession, actor: Actor, regulator_id: uuid.UUID, body: RegulatorUpdate) -> None:
    regulator = await get_regulator(session, regulator_id)
    changed = sorted(body.model_fields_set)
    for field in changed:
        value = getattr(body, field)
        if value is not None:
            setattr(regulator, field, value.strip())
    await _record(session, actor, "regulatorUpdated", "regulator", regulator.code, details={"fields": changed})


async def add_document(
    session: AsyncSession,
    actor: Actor,
    regulator_id: uuid.UUID,
    stored: StoredFile,
    title: str,
    edition: str,
    language: str,
    replaces: uuid.UUID | None,
    now: datetime,
) -> RegulatorDocument:
    regulator = await get_regulator(session, regulator_id)
    if replaces is not None:
        old = await session.get(RegulatorDocument, replaces)
        if old is None or old.regulator_id != regulator.id:
            raise ApiError(404, "document_not_found", ["replaces"])
        old.superseded_at = now
    document = RegulatorDocument(
        regulator_id=regulator.id,
        title=title.strip(),
        edition=edition.strip(),
        language=language,
        file_key=stored.key,
        file_name=stored.file_name,
        kind=stored.kind,
        size_bytes=stored.size_bytes,
        sha256=stored.sha256,
        uploaded_by_label=actor.label,
    )
    session.add(document)
    await session.flush()
    await session.refresh(document)
    await _record(
        session,
        actor,
        "regulatorDocumentAdded",
        "regulator",
        regulator.code,
        details={"title": document.title, "edition": document.edition, "replaces": str(replaces) if replaces else None},
    )
    return document


async def document_file(session: AsyncSession, document_id: uuid.UUID, root: Path) -> tuple[Path, RegulatorDocument]:
    """The stored file. In a university's session, row-level security hides documents of other regulators."""
    document = await session.get(RegulatorDocument, document_id)
    if document is None:
        raise ApiError(404, "document_not_found")
    path = await asyncio.to_thread(_stored_path, root, document.file_key)
    if path is None:
        raise ApiError(404, "document_not_found")
    return path, document


def _stored_path(root: Path, key: str) -> Path | None:
    path = (root / key).resolve()
    return path if root.resolve() in path.parents and path.is_file() else None


async def import_template(
    session: AsyncSession, actor: Actor, regulator_id: uuid.UUID, body: FrameworkImport
) -> FrameworkTemplate:
    regulator = await get_regulator(session, regulator_id)
    template = FrameworkTemplate(
        regulator_id=regulator.id,
        code=body.code,
        name=body.name.strip(),
        body=body.body.strip(),
        version=body.version.strip(),
    )
    template.criteria = [
        CriterionTemplate(
            code=item.code, standard=item.standard.strip(), title=item.title.strip(), weight=item.weight, position=index
        )
        for index, item in enumerate(body.criteria)
    ]
    session.add(template)
    try:
        async with session.begin_nested():
            await session.flush()
    except IntegrityError:
        raise ApiError(409, "framework_version_exists") from None
    await session.refresh(template, ["created_at", "criteria"])
    await _record(
        session,
        actor,
        "frameworkTemplateImported",
        "regulator",
        regulator.code,
        details={"framework": f"{template.code} {template.version}", "criteria": len(template.criteria)},
    )
    return template


# --- Universities (Super Admin) ---


def _allocated(rows: list[tuple[UniversityRegulator, Regulator]]) -> list[AllocatedRegulator]:
    return [
        AllocatedRegulator(
            regulator_id=str(regulator.id),
            code=regulator.code,
            name=regulator.name,
            region=regulator.region,
            is_primary=link.is_primary,
        )
        for link, regulator in sorted(rows, key=lambda row: (not row[0].is_primary, row[1].name))
    ]


async def _allocations(session: AsyncSession) -> dict[uuid.UUID, list[tuple[UniversityRegulator, Regulator]]]:
    rows = await session.execute(
        select(UniversityRegulator, Regulator).join(Regulator, Regulator.id == UniversityRegulator.regulator_id)
    )
    found: dict[uuid.UUID, list[tuple[UniversityRegulator, Regulator]]] = {}
    for link, regulator in rows:
        found.setdefault(link.university_id, []).append((link, regulator))
    return found


def _university_out(
    university: University, allocated: list[tuple[UniversityRegulator, Regulator]]
) -> PlatformUniversityOut:
    return PlatformUniversityOut(
        id=str(university.id),
        name=university.name,
        slug=university.slug,
        status=university.status,
        access_expires_on=last_day(university.access_expires_at) if university.access_expires_at else None,
        plan=university.plan,
        plan_renews_on=university.plan_renews_on,
        regulators=_allocated(allocated),
    )


async def list_universities(session: AsyncSession) -> list[PlatformUniversityOut]:
    universities = (await session.execute(select(University).order_by(University.name))).scalars()
    allocations = await _allocations(session)
    return [_university_out(u, allocations.get(u.id, [])) for u in universities]


async def get_university(session: AsyncSession, university_id: uuid.UUID) -> University:
    university = await session.get(University, university_id)
    if university is None:
        raise ApiError(404, "university_not_found")
    return university


async def university_detail(session: AsyncSession, university_id: uuid.UUID) -> PlatformUniversityOut:
    """Needs platform_session(university_id): the university's own framework copies are read under its RLS."""
    university = await get_university(session, university_id)
    allocated = (await _allocations(session)).get(university.id, [])
    out = _university_out(university, allocated)
    regulators = {regulator.id: regulator for _, regulator in allocated}
    templates = await _templates(session, list(regulators))
    copies = {
        framework.template_id: framework.active
        for framework in (
            await session.execute(
                select(Framework).where(Framework.university_id == university.id, Framework.template_id.is_not(None))
            )
        ).scalars()
    }
    out.frameworks = [
        UniversityFramework(
            template_id=str(template.id),
            regulator_code=regulators[regulator_id].code,
            code=template.code,
            name=template.name,
            version=template.version,
            active=copies.get(template.id, False),
        )
        for regulator_id, items in templates.items()
        for template in items
    ]
    out.usage = await billing.usage(session, university.id)
    out.invoices = await billing.list_invoices(session, university.id)
    return out


async def _regulators_by_id(session: AsyncSession, ids: list[str]) -> dict[uuid.UUID, Regulator]:
    wanted = {_uuid(value, "regulator_not_found") for value in ids}
    found = {r.id: r for r in (await session.execute(select(Regulator).where(Regulator.id.in_(wanted)))).scalars()}
    if len(found) != len(wanted):
        raise ApiError(404, "regulator_not_found")
    return found


async def create_university(
    session: AsyncSession, actor: Actor, body: UniversityCreate, now: datetime
) -> tuple[University, User]:
    """A new university with its primary regulator, that regulator's newest framework versions active, and its
    first University Admin invited. The caller sends the invitation email after the commit."""
    regulator = next(iter((await _regulators_by_id(session, [body.primary_regulator_id])).values()))
    # Only name and slug: the console may set nothing else on a university (column grants, migration 0010).
    try:
        async with session.begin_nested():
            university_id = (
                await session.execute(
                    insert(University).values(name=body.name.strip(), slug=body.slug).returning(University.id)
                )
            ).scalar_one()
    except IntegrityError:
        raise ApiError(409, "slug_exists", ["slug"]) from None
    # The plan goes through set_university_plan(), which only a Super Admin session may call (migration 0011).
    await session.execute(text("SELECT set_university_plan(:u, :p, NULL)"), {"u": university_id, "p": body.plan})
    university = await get_university(session, university_id)
    await session.refresh(university)
    # From here the transaction acts inside the new university, under its row-level security.
    await session.execute(text("SELECT set_config('app.university_id', :u, true)"), {"u": str(university.id)})
    session.add(UniversityRegulator(university_id=university.id, regulator_id=regulator.id, is_primary=True))
    await session.flush()
    await _record(
        session,
        actor,
        "universityCreated",
        "university",
        university.slug,
        university.id,
        {"name": university.name, "plan": university.plan},
    )
    await _record(session, actor, "regulatorAllocated", "regulator", regulator.code, university.id, {"primary": True})
    for template in _newest(await _templates(session, [regulator.id])):
        await _activate(session, actor, university.id, template)
    acting = Principal(
        user_id=actor.id or uuid.uuid4(),
        university_id=university.id,
        university_name=university.name,
        role=Role.UNIVERSITY_ADMIN,
        email="",
        name=actor.label,
        access_expires_at=None,
    )
    admin = await users_service.invite(
        session,
        acting,
        InviteUser(email=body.admin_email, name=body.admin_name, role=Role.UNIVERSITY_ADMIN),
        now,
    )
    return university, admin


def _newest(templates: dict[uuid.UUID, list[FrameworkTemplate]]) -> list[FrameworkTemplate]:
    """The newest version of each framework code (by import date)."""
    newest: dict[str, FrameworkTemplate] = {}
    for items in templates.values():
        for template in items:
            current = newest.get(template.code)
            if current is None or template.created_at > current.created_at:
                newest[template.code] = template
    return list(newest.values())


async def set_allocation(session: AsyncSession, actor: Actor, university_id: uuid.UUID, body: AllocationIn) -> None:
    """Needs platform_session(university_id). Removed regulators' framework copies are deactivated."""
    university = await get_university(session, university_id)
    wanted_ids = [body.primary_regulator_id, *[i for i in body.extra_regulator_ids if i != body.primary_regulator_id]]
    wanted = await _regulators_by_id(session, wanted_ids)
    if len(wanted) > 1 and not has_feature(university.plan, Feature.EXTRA_REGULATORS):
        raise ApiError(402, "plan_required")
    primary = _uuid(body.primary_regulator_id, "regulator_not_found")
    current = {
        link.regulator_id: link
        for link in (
            await session.execute(select(UniversityRegulator).where(UniversityRegulator.university_id == university.id))
        ).scalars()
    }
    # Clear the old primary first: the unique partial index allows one primary at a time.
    await session.execute(
        update(UniversityRegulator).where(UniversityRegulator.university_id == university.id).values(is_primary=False)
    )
    await session.flush()
    for regulator_id, link in current.items():
        if regulator_id not in wanted:
            await session.delete(link)
            for template in [t for items in (await _templates(session, [regulator_id])).values() for t in items]:
                await _set_copy_active(session, university.id, template.id, False)
            removed = await session.get(Regulator, regulator_id)
            await _record(
                session,
                actor,
                "regulatorRemoved",
                "regulator",
                removed.code if removed else str(regulator_id),
                university.id,
            )
    await session.flush()
    for regulator_id, regulator in wanted.items():
        existing = current.get(regulator_id)
        is_primary = regulator_id == primary
        if existing is None:
            session.add(
                UniversityRegulator(university_id=university.id, regulator_id=regulator_id, is_primary=is_primary)
            )
            await _record(
                session,
                actor,
                "regulatorAllocated",
                "regulator",
                regulator.code,
                university.id,
                {"primary": is_primary},
            )
        else:
            existing.is_primary = is_primary
    await session.flush()


async def _set_copy_active(
    session: AsyncSession, university_id: uuid.UUID, template_id: uuid.UUID, active: bool
) -> Framework | None:
    # university_id is explicit (not only RLS) so the operator's commands, which bypass RLS, stay correct.
    framework = (
        await session.execute(
            select(Framework).where(Framework.university_id == university_id, Framework.template_id == template_id)
        )
    ).scalar_one_or_none()
    if framework is None:
        return None
    framework.active = active
    await session.execute(update(Criterion).where(Criterion.framework_id == framework.id).values(active=active))
    return framework


async def _activate(session: AsyncSession, actor: Actor, university_id: uuid.UUID, template: FrameworkTemplate) -> None:
    framework = await _set_copy_active(session, university_id, template.id, True)
    if framework is None:
        # A copy made before REG-1 (same code and version, no template): adopt it, with its reviews.
        framework = (
            await session.execute(
                select(Framework).where(
                    Framework.university_id == university_id,
                    Framework.code == template.code,
                    Framework.version == template.version,
                    Framework.template_id.is_(None),
                )
            )
        ).scalar_one_or_none()
        if framework is not None:
            framework.template_id = template.id
            await session.flush()
            await _set_copy_active(session, university_id, template.id, True)
        else:
            framework = Framework(
                university_id=university_id,
                code=template.code,
                name=template.name,
                body=template.body,
                version=template.version,
                imported_by=None,
                template_id=template.id,
                active=True,
            )
            framework.criteria = [
                Criterion(
                    university_id=university_id,
                    code=item.code,
                    standard=item.standard,
                    title=item.title,
                    weight=item.weight,
                    position=item.position,
                    active=True,
                )
                for item in template.criteria
            ]
            session.add(framework)
    await session.flush()
    await _record(
        session,
        actor,
        "frameworkActivated",
        "framework",
        f"{template.code} {template.version}",
        university_id,
    )


async def set_framework_active(
    session: AsyncSession, actor: Actor, university_id: uuid.UUID, template_id: uuid.UUID, active: bool
) -> None:
    """Needs platform_session(university_id). Only templates of an allocated regulator can be activated."""
    university = await get_university(session, university_id)
    template = await session.get(FrameworkTemplate, template_id, options=[selectinload(FrameworkTemplate.criteria)])
    if template is None:
        raise ApiError(404, "framework_not_found")
    allocated = await session.get(UniversityRegulator, (university.id, template.regulator_id))
    if active and allocated is None:
        raise ApiError(409, "regulator_not_allocated")
    if active:
        await _activate(session, actor, university.id, template)
        return
    if await _set_copy_active(session, university.id, template.id, False) is not None:
        await _record(
            session, actor, "frameworkDeactivated", "framework", f"{template.code} {template.version}", university.id
        )


# --- A university's own view ---


async def my_regulators(session: AsyncSession) -> list[MyRegulator]:
    """In tenant_session(): row-level security returns only this university's regulators and their content."""
    rows = list(
        await session.execute(
            select(UniversityRegulator, Regulator).join(Regulator, Regulator.id == UniversityRegulator.regulator_id)
        )
    )
    ids = [regulator.id for _, regulator in rows]
    documents, templates = await _documents(session, ids), await _templates(session, ids)
    return [
        MyRegulator(
            code=regulator.code,
            name=regulator.name,
            region=regulator.region,
            scope=regulator.scope,
            website=regulator.website,
            is_primary=link.is_primary,
            documents=[document_out(d) for d in documents.get(regulator.id, [])],
            frameworks=[template_out(t) for t in templates.get(regulator.id, [])],
        )
        for link, regulator in sorted(rows, key=lambda row: (not row[0].is_primary, row[1].name))
    ]


# --- Operator (app.cli, schema owner) ---


async def seed_catalogue(session: AsyncSession, regulators: list[RegulatorIn]) -> int:
    """Adds regulators that are missing; never changes ones the Super Admin may have edited."""
    existing = set((await session.execute(select(Regulator.code))).scalars())
    added = 0
    for body in regulators:
        if body.code in existing:
            continue
        session.add(
            Regulator(
                code=body.code,
                name=body.name,
                region=body.region,
                scope=body.scope,
                website=body.website,
                notes=body.notes,
            )
        )
        added += 1
    await session.flush()
    return added


async def regulator_by_code(session: AsyncSession, code: str) -> Regulator:
    regulator = (await session.execute(select(Regulator).where(Regulator.code == code))).scalar_one_or_none()
    if regulator is None:
        raise ApiError(404, "regulator_not_found")
    return regulator


async def first_allocation(
    session: AsyncSession, actor: Actor, university_id: uuid.UUID, primary: str, extras: list[str]
) -> bool:
    """Allocates regulators to a university that has none yet, activates their newest framework versions, and
    hides frameworks imported before REG-1 that no allocated regulator provides. False when it already had some."""
    has_any = (
        await session.execute(select(UniversityRegulator).where(UniversityRegulator.university_id == university_id))
    ).first()
    if has_any:
        return False
    codes = [primary, *[code for code in extras if code != primary]]
    regulators = [await regulator_by_code(session, code) for code in codes]
    await set_allocation(
        session,
        actor,
        university_id,
        AllocationIn(
            primary_regulator_id=str(regulators[0].id), extra_regulator_ids=[str(r.id) for r in regulators[1:]]
        ),
    )
    for template in _newest(await _templates(session, [r.id for r in regulators])):
        await _activate(session, actor, university_id, template)
    legacy = (
        await session.execute(
            select(Framework).where(Framework.university_id == university_id, Framework.template_id.is_(None))
        )
    ).scalars()
    for framework in legacy:
        framework.active = False
        await session.execute(update(Criterion).where(Criterion.framework_id == framework.id).values(active=False))
    await session.flush()
    return True
