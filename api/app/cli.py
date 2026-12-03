"""Operator commands. Run inside the migrate container, which connects as the schema owner.

python -m app.cli seed-demo        create the synthetic demo university and its sample frameworks (idempotent)
python -m app.cli enqueue-smoke N  queue N demo AI jobs to prove the worker and provider end to end
python -m app.cli add-user EMAIL NAME ROLE [--university demo]
python -m app.cli import-framework FILE.json [--university demo]   import one framework version (ACC-1)
"""

import argparse
import asyncio
import json
import uuid
from pathlib import Path

from sqlalchemy import text

from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.security import normalize_email
from app.db.session import dispose_engine, system_session
from app.schemas.frameworks import FrameworkImport
from app.services import audit
from app.services import frameworks as frameworks_service

DEMO_SLUG = "demo"
# Synthetic tenant, matching the frontend's sample data (rule 3.2.1).
DEMO_NAME = "Al Noor University (sample)"
SAMPLE_FRAMEWORKS = Path(__file__).parent / "seed" / "frameworks.json"


async def _university_id(slug: str) -> uuid.UUID:
    async with system_session() as session:
        university_id: uuid.UUID = (
            await session.execute(text("SELECT id FROM universities WHERE slug = :slug"), {"slug": slug})
        ).scalar_one()
    return university_id


async def _import(university_id: uuid.UUID, body: FrameworkImport) -> bool:
    try:
        async with system_session() as session:
            await frameworks_service.import_framework(session, university_id, None, body)
    except ApiError as error:
        if error.code == "framework_version_exists":
            return False
        raise
    return True


async def seed_demo() -> None:
    async with system_session() as session:
        await session.execute(
            text("INSERT INTO universities (name, slug) VALUES (:name, :slug) ON CONFLICT (slug) DO NOTHING"),
            {"name": DEMO_NAME, "slug": DEMO_SLUG},
        )
    university_id = await _university_id(DEMO_SLUG)
    imported = 0
    samples = await asyncio.to_thread(SAMPLE_FRAMEWORKS.read_text, encoding="utf-8")
    for item in json.loads(samples)["frameworks"]:
        imported += await _import(university_id, FrameworkImport.model_validate(item))
    print(json.dumps({"seeded": DEMO_SLUG, "frameworksImported": imported}))


async def import_framework_file(path: str, university: str) -> None:
    content = await asyncio.to_thread(Path(path).read_text, encoding="utf-8")
    body = FrameworkImport.model_validate_json(content)
    imported = await _import(await _university_id(university), body)
    print(json.dumps({"imported": imported, "code": body.code, "version": body.version}))


async def enqueue_smoke(count: int) -> None:
    async with system_session() as session:
        university_id = (
            await session.execute(text("SELECT id FROM universities WHERE slug = :slug"), {"slug": DEMO_SLUG})
        ).scalar_one()
        for index in range(count):
            # Identifiers only: the worker holds the synthetic sample text itself.
            await session.execute(
                text("INSERT INTO jobs (university_id, kind, payload) VALUES (:university_id, 'llm_smoke', :payload)"),
                {"university_id": university_id, "payload": json.dumps({"sample": index % 3})},
            )
    print(json.dumps({"queued": count}))


async def add_user(email: str, name: str, role: str, university: str) -> None:
    normalized = normalize_email(email)
    if normalized is None:
        raise SystemExit("not a valid email address")
    Role(role)  # refuses unknown roles
    async with system_session() as session:
        university_id = (
            await session.execute(text("SELECT id FROM universities WHERE slug = :slug"), {"slug": university})
        ).scalar_one()
        user_id = (
            await session.execute(
                text(
                    "INSERT INTO users (university_id, email, name, role) VALUES (:u, :email, :name, :role) "
                    "ON CONFLICT (email) DO NOTHING RETURNING id"
                ),
                {"u": university_id, "email": normalized, "name": name, "role": role},
            )
        ).scalar_one_or_none()
        if user_id is not None:
            await audit.record(
                session,
                "userInvited",
                university_id=university_id,
                actor_id=None,
                actor_label="operator",
                target_type="user",
                target_id=str(user_id),
                details={"role": role},
            )
    print(json.dumps({"invited": user_id is not None}))


async def main() -> None:
    parser = argparse.ArgumentParser(prog="app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("seed-demo")
    smoke = commands.add_parser("enqueue-smoke")
    smoke.add_argument("count", type=int, nargs="?", default=10)
    user = commands.add_parser("add-user")
    user.add_argument("email")
    user.add_argument("name")
    user.add_argument("role", choices=[role.value for role in Role])
    user.add_argument("--university", default=DEMO_SLUG)
    framework = commands.add_parser("import-framework")
    framework.add_argument("file")
    framework.add_argument("--university", default=DEMO_SLUG)
    args = parser.parse_args()
    try:
        if args.command == "seed-demo":
            await seed_demo()
        elif args.command == "add-user":
            await add_user(args.email, args.name, args.role, args.university)
        elif args.command == "import-framework":
            await import_framework_file(args.file, args.university)
        else:
            await enqueue_smoke(max(1, min(args.count, 100)))
    finally:
        await dispose_engine()


if __name__ == "__main__":
    asyncio.run(main())
