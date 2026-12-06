"""Operator commands. Run inside the migrate container, which connects as the schema owner.

python -m app.cli seed-demo        create the synthetic demo university, its sample frameworks, programme, KPIs,
                                   survey and audit (idempotent)
python -m app.cli enqueue-smoke N  queue N demo AI jobs to prove the worker and provider end to end
python -m app.cli add-user EMAIL NAME ROLE [--university demo]
python -m app.cli import-framework FILE.json [--university demo]   import one framework version (ACC-1)
python -m app.cli import-program FILE.json [--university demo]     import a programme with its outcomes (OBE-1)
python -m app.cli delete-university SLUG --confirm SLUG   erase a whole university: rows and files (EVD-3)
python -m app.cli mail-test (--check | --to ADDRESS)       check the email settings, or send one test email
python -m app.cli send-alert SUBJECT < body.txt           email the operator (ALERT_EMAIL); used by the monitor
python -m app.cli send-expiry-reminders [--days 30]      email uploaders whose evidence expires soon (daily timer)
python -m app.cli send-access-reminders                   email people whose access ends soon (daily timer)
python -m app.cli set-access-end SLUG (--on YYYY-MM-DD | --none)  last day anyone of the university can sign in
python -m app.cli approve-real-data SLUG FILE.json        record the written approval for real data (phase 9)
python -m app.cli revoke-real-data SLUG --reason TEXT     withdraw it; the university is synthetic-only again
python -m app.cli pilot-status SLUG                       data mode, approval in force and access end

delete-university needs the schema owner and the files volume: run it in the migrate container with
-v eqms_evidence-files:/data/files (the full volume name; deploy/vm/OPERATIONS.md). mail-test and send-alert need no
database, and
send-expiry-reminders and send-access-reminders work as eqms_app one university at a time: run those in the api
container, which has the email settings. The pilot commands run in the migrate container (schema owner).
"""

import argparse
import asyncio
import json
import secrets
import shutil
import sys
import uuid
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

from sqlalchemy import text

from app.adapters.notifier import Message
from app.adapters.smtp import SmtpConfigError
from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.security import normalize_email
from app.db.session import dispose_engine, system_session
from app.models import Kpi, KpiValue, QualityAudit, Survey
from app.routers.deps import build_notifier
from app.schemas.frameworks import FrameworkImport
from app.schemas.outcomes import ProgramImport
from app.schemas.pilot import ApprovalIn
from app.schemas.quality import SurveyIn
from app.services import audit, emails
from app.services import frameworks as frameworks_service
from app.services import outcomes as outcomes_service
from app.services import pilot as pilot_service
from app.services.access import default_reviewer_end, send_access_reminders
from app.services.reminders import send_expiry_reminders

DEMO_SLUG = "demo"
# Synthetic tenant, matching the frontend's sample data (rule 3.2.1).
DEMO_NAME = "Al Noor University (sample)"
SAMPLE_FRAMEWORKS = Path(__file__).parent / "seed" / "frameworks.json"
# Same file as samples/outcomes/program.json (frontend/tests/unit/outcomes.spec.ts checks they match).
SAMPLE_PROGRAM = Path(__file__).parent / "seed" / "sample-program.json"
# Synthetic KPI library, survey and audit (phase 8).
SAMPLE_QUALITY = Path(__file__).parent / "seed" / "sample-quality.json"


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
    program = await asyncio.to_thread(SAMPLE_PROGRAM.read_text, encoding="utf-8")
    programs = await _import_program(university_id, ProgramImport.model_validate_json(program))
    quality = await _seed_quality(university_id)
    print(
        json.dumps(
            {"seeded": DEMO_SLUG, "frameworksImported": imported, "programsImported": programs, "quality": quality}
        )
    )


async def _seed_quality(university_id: uuid.UUID) -> bool:
    """Adds the sample KPIs, survey and audit once: skipped when the university already has any KPI."""
    sample = json.loads(await asyncio.to_thread(SAMPLE_QUALITY.read_text, encoding="utf-8"))
    now = utcnow()
    async with system_session() as session:
        found = await session.execute(text("SELECT 1 FROM kpis WHERE university_id = :u LIMIT 1"), {"u": university_id})
        if found.first():
            return False
        for position, item in enumerate(sample["kpis"], start=1):
            kpi = Kpi(
                university_id=university_id,
                code=item["code"],
                name=item["name"],
                category=item["category"],
                unit=item["unit"],
                direction=item["direction"],
                target=Decimal(str(item["target"])),
                frequency=item["frequency"],
                owner_role=item["ownerRole"],
                position=position,
                created_at=now,
            )
            session.add(kpi)
            await session.flush()
            for order, (period, value) in enumerate(item["values"], start=1):
                session.add(
                    KpiValue(
                        university_id=university_id,
                        kpi_id=kpi.id,
                        period=period,
                        value=Decimal(str(value)),
                        note="",
                        recorded_by_label="Sample data",
                        recorded_at=now,
                        position=order,
                    )
                )
        for item in sample["surveys"]:
            body = SurveyIn.model_validate(item)
            session.add(
                Survey(
                    university_id=university_id,
                    token=secrets.token_urlsafe(18),
                    title=body.title.model_dump(),
                    audience=body.audience,
                    status=item["status"],
                    questions=[question.model_dump(mode="json", by_alias=True) for question in body.questions],
                    created_at=now,
                )
            )
        for item in sample["audits"]:
            session.add(
                QualityAudit(
                    university_id=university_id,
                    title=item["title"],
                    scope=item["scope"],
                    kind=item["kind"],
                    planned_on=now.date() + timedelta(days=item["daysAhead"]),
                    lead_name=item["leadName"],
                    status="planned",
                    created_at=now,
                )
            )
    return True


async def _import_program(university_id: uuid.UUID, body: ProgramImport) -> int:
    try:
        async with system_session() as session:
            await outcomes_service.import_program(session, university_id, None, body)
    except ApiError as error:
        if error.code == "program_exists":
            return 0
        raise
    return 1


async def import_program_file(path: str, university: str) -> None:
    content = await asyncio.to_thread(Path(path).read_text, encoding="utf-8")
    body = ProgramImport.model_validate_json(content)
    imported = await _import_program(await _university_id(university), body)
    print(json.dumps({"imported": bool(imported), "code": body.code}))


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
    # Refuses unknown roles; external reviewers are always time-limited (phase 9).
    ends = default_reviewer_end(utcnow().date(), get_settings()) if Role(role) == Role.EXTERNAL_REVIEWER else None
    async with system_session() as session:
        university_id = (
            await session.execute(text("SELECT id FROM universities WHERE slug = :slug"), {"slug": university})
        ).scalar_one()
        user_id = (
            await session.execute(
                text(
                    "INSERT INTO users (university_id, email, name, role, access_expires_at) "
                    "VALUES (:u, :email, :name, :role, :ends) ON CONFLICT (email) DO NOTHING RETURNING id"
                ),
                {"u": university_id, "email": normalized, "name": name, "role": role, "ends": ends},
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


TENANT_COUNTS = ("users", "documents", "document_versions", "chunks", "verdicts", "audit_log")


async def delete_university(slug: str, confirm: str) -> None:
    """Erases one university: every tenant row by cascade, then its folder of files. Audited as a platform event
    (no university, no names). Backups still hold it until they expire (3 days), or run backup.sh --purge-all."""
    if confirm != slug:
        raise SystemExit("refused: --confirm must repeat the university's slug exactly")
    async with system_session() as session:
        university_id = (
            await session.execute(text("SELECT id FROM universities WHERE slug = :slug"), {"slug": slug})
        ).scalar_one_or_none()
        if university_id is None:
            raise SystemExit(f"no university with slug {slug!r}")
        counts = {
            table: (
                await session.execute(
                    # Table names come from the constant above, never from input.
                    text(f"SELECT count(*) FROM {table} WHERE university_id = :u"),  # noqa: S608
                    {"u": university_id},
                )
            ).scalar_one()
            for table in TENANT_COUNTS
        }
        await session.execute(text("DELETE FROM universities WHERE id = :u"), {"u": university_id})
        await audit.record(
            session,
            "universityDeleted",
            university_id=None,
            actor_id=None,
            actor_label="operator",
            target_type="university",
            target_id=str(university_id),
            details=counts,
        )
    folder = get_settings().files_root / str(university_id)
    files = sum(1 for path in folder.rglob("*") if path.is_file()) if folder.exists() else 0
    await asyncio.to_thread(shutil.rmtree, folder, True)
    print(json.dumps({"deleted": str(university_id), "files": files, **counts}))
    print("Backups still hold this university until they expire. For immediate removal: backup.sh --purge-all")


def mail_test(check: bool, to: str | None) -> None:
    """Never prints the password or the message body."""
    settings = get_settings()
    print(
        f"notifier={settings.notifier} host={settings.smtp_host or '-'} port={settings.smtp_port} "
        f"security={settings.smtp_security} from={settings.mail_from or '-'}"
    )
    try:
        notifier = build_notifier(settings)
    except SmtpConfigError as error:
        raise SystemExit(f"settings incomplete: {error}") from None
    if check or to is None:
        print("settings ok" if settings.notifier == "smtp" else "NOTIFIER=outbox: messages go to the outbox file")
        return
    reference = uuid.uuid4().hex[:8]
    body = f"Test message {reference} from EQMS. If it reached your inbox, email delivery works."
    notifier.send(Message(to=to, subject=f"EQMS test {reference}", body=body, kind="mail_test"))
    print(f"handed off: reference {reference}; check the inbox (and the spam folder)")


def send_alert(subject: str, body: str) -> None:
    settings = get_settings()
    if not settings.alert_email:
        print("ALERT_EMAIL not set: alert not emailed")
        return
    build_notifier(settings).send(emails.alert(settings.alert_email, subject[:120], body[:4000]))
    print("alert handed off")


async def expiry_reminders(days: int) -> None:
    settings = get_settings()
    run = await send_expiry_reminders(build_notifier(settings), utcnow().date(), days, settings.public_url)
    print(
        json.dumps(
            {"universities": run.universities, "documents": run.documents, "emails": run.emails, "skipped": run.skipped}
        )
    )


async def access_reminders() -> None:
    settings = get_settings()
    run = await send_access_reminders(
        build_notifier(settings), utcnow(), settings.access_reminder_days, settings.public_url
    )
    print(json.dumps({"universities": run.universities, "emails": run.emails}))


async def pilot_command(args: argparse.Namespace) -> None:
    """approve-real-data, revoke-real-data, set-access-end and pilot-status. Prints identifiers and refs only."""
    settings, now = get_settings(), utcnow()
    try:
        async with system_session() as session:
            if args.command == "approve-real-data":
                raw = await asyncio.to_thread(Path(args.file).read_text, encoding="utf-8")
                body = ApprovalIn.model_validate_json(raw)
                await pilot_service.approve(session, settings, args.slug, body, now)
            elif args.command == "revoke-real-data":
                await pilot_service.revoke(session, args.slug, args.reason, now)
            elif args.command == "set-access-end":
                day = None if args.none else date.fromisoformat(args.on)
                await pilot_service.set_access_end(session, args.slug, day, now)
            university = await pilot_service.university_by_slug(session, args.slug)
            status = await pilot_service.status(session, settings, university.id)
    except pilot_service.GateError as error:
        raise SystemExit(f"refused: {error}") from None
    print(status.model_dump_json(by_alias=True, exclude={"approval": {"approved_by"}}))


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
    program = commands.add_parser("import-program")
    program.add_argument("file")
    program.add_argument("--university", default=DEMO_SLUG)
    erase = commands.add_parser("delete-university")
    erase.add_argument("slug")
    erase.add_argument("--confirm", required=True)
    mail = commands.add_parser("mail-test")
    target = mail.add_mutually_exclusive_group(required=True)
    target.add_argument("--check", action="store_true")
    target.add_argument("--to")
    alert = commands.add_parser("send-alert")
    alert.add_argument("subject")
    reminders = commands.add_parser("send-expiry-reminders")
    reminders.add_argument("--days", type=int, default=30)
    commands.add_parser("send-access-reminders")
    access_end = commands.add_parser("set-access-end")
    access_end.add_argument("slug")
    when = access_end.add_mutually_exclusive_group(required=True)
    when.add_argument("--on")
    when.add_argument("--none", action="store_true")
    approve = commands.add_parser("approve-real-data")
    approve.add_argument("slug")
    approve.add_argument("file")
    revoke = commands.add_parser("revoke-real-data")
    revoke.add_argument("slug")
    revoke.add_argument("--reason", required=True)
    pilot_status = commands.add_parser("pilot-status")
    pilot_status.add_argument("slug")
    args = parser.parse_args()
    if args.command == "mail-test":
        mail_test(args.check, args.to)
        return
    if args.command == "send-alert":
        send_alert(args.subject, sys.stdin.read())
        return
    try:
        if args.command == "seed-demo":
            await seed_demo()
        elif args.command == "add-user":
            await add_user(args.email, args.name, args.role, args.university)
        elif args.command == "import-framework":
            await import_framework_file(args.file, args.university)
        elif args.command == "import-program":
            await import_program_file(args.file, args.university)
        elif args.command == "delete-university":
            await delete_university(args.slug, args.confirm)
        elif args.command == "send-expiry-reminders":
            await expiry_reminders(max(1, min(args.days, 90)))
        elif args.command == "send-access-reminders":
            await access_reminders()
        elif args.command in ("approve-real-data", "revoke-real-data", "set-access-end", "pilot-status"):
            await pilot_command(args)
        else:
            await enqueue_smoke(max(1, min(args.count, 100)))
    finally:
        await dispose_engine()


if __name__ == "__main__":
    asyncio.run(main())
