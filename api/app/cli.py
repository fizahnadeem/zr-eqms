"""Operator commands. Run inside the migrate container, which connects as the schema owner.

python -m app.cli seed-demo        the regulator catalogue with the sample frameworks, the five synthetic demo
                                   universities with their regulators, and the demo programme, KPIs, survey,
                                   audit, curriculum versions, questions and rubric (idempotent)
python -m app.cli seed-walkthrough  local testing only (refused unless PUBLIC_URL is localhost): in every demo
                                   university the sample programme, a college, and one user per role with
                                   scope, plus two more QA Directors (qa2, qa3) so a curriculum chain has
                                   three approvers besides its author (docs/LOCAL_TEST_GUIDE.md);
                                   prints the accounts and the survey link
python -m app.cli enqueue-smoke N  queue N demo AI jobs to prove the worker and provider end to end
python -m app.cli add-user EMAIL NAME ROLE [--university demo]
python -m app.cli import-framework FILE.json --regulator CODE      add one framework version to a regulator
python -m app.cli add-platform-admin EMAIL NAME [--reset-code]      a zircomium Super Admin (prints the
                                   authenticator set-up key once; REG-1)
python -m app.cli import-program FILE.json [--university demo]     import a programme with its outcomes (OBE-1)
python -m app.cli delete-university SLUG --confirm SLUG   erase a whole university: rows and files (EVD-3)
python -m app.cli mail-test (--check | --to ADDRESS)       check the email settings, or send one test email
python -m app.cli send-alert SUBJECT < body.txt           email the operator (ALERT_EMAIL); used by the monitor
python -m app.cli send-expiry-reminders [--days 30]      email uploaders whose evidence expires soon (daily timer)
python -m app.cli send-access-reminders                   email people whose access ends soon (daily timer)
python -m app.cli send-action-reminders                   email owners of corrective actions due within 7 days
python -m app.cli send-sso-secret-reminders               email the Super Admins 30 and 7 days before a
                                   university's single sign-on client secret ends (daily timer; AUTH-3)
python -m app.cli set-access-end SLUG (--on YYYY-MM-DD | --none)  last day anyone of the university can sign in
python -m app.cli approve-real-data SLUG FILE.json        record the written approval for real data (phase 9)
python -m app.cli revoke-real-data SLUG --reason TEXT     withdraw it; the university is synthetic-only again
python -m app.cli pilot-status SLUG                       data mode, approval in force and access end
python -m app.cli encrypt-secrets                         encrypt secrets still stored plain (migrate runs it; O-7)
python -m app.cli rotate-encryption-key                   re-encrypt every secret with SECRET_ENCRYPTION_KEY,
                                   reading old values with SECRET_ENCRYPTION_KEY_PREVIOUS (OPERATIONS.md)
python -m app.cli check-secrets [--database NAME]         every stored secret decrypts with the configured key
                                   (test-restore.sh runs it against the restored copy)

delete-university needs the schema owner and the files volume: run it in the migrate container with
-v eqms_evidence-files:/data/files (the full volume name; deploy/vm/OPERATIONS.md). mail-test and send-alert need no
database, and
send-expiry-reminders and send-access-reminders work as eqms_app one university at a time: run those in the api
container, which has the email settings. The pilot commands run in the migrate container (schema owner).
"""

import argparse
import asyncio
import json
import os
import secrets
import shutil
import smtplib
import sys
import uuid
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

from sqlalchemy import select, text

from app.adapters.notifier import Message, deliver
from app.adapters.smtp import SmtpConfigError, SmtpNotifier
from app.core import encryption, totp
from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.security import normalize_email
from app.db.session import auth_session, dispose_engine, platform_session, system_session
from app.models import (
    BankQuestion,
    Clo,
    Committee,
    CommitteeMember,
    Course,
    CurriculumStep,
    CurriculumVersion,
    Decision,
    Kpi,
    KpiValue,
    Meeting,
    MeetingAction,
    Policy,
    PolicyVersion,
    Program,
    QualityAudit,
    Rubric,
    Survey,
    Vendor,
)
from app.routers.deps import build_notifier
from app.schemas.frameworks import FrameworkImport
from app.schemas.outcomes import ProgramImport
from app.schemas.pilot import ApprovalIn
from app.schemas.quality import SurveyIn
from app.schemas.regulators import RegulatorIn
from app.services import audit, emails
from app.services import auth as auth_service
from app.services import outcomes as outcomes_service
from app.services import pilot as pilot_service
from app.services import regulators as regulators_service
from app.services import secrets as secrets_service
from app.services import sso as sso_service
from app.services.access import default_reviewer_end, send_access_reminders
from app.services.actor import Actor
from app.services.reminders import send_action_reminders, send_expiry_reminders

DEMO_SLUG = "demo"
# Synthetic tenant, matching the frontend's sample data (rule 3.2.1).
DEMO_NAME = "Al Noor University (sample)"
SAMPLE_FRAMEWORKS = Path(__file__).parent / "seed" / "frameworks.json"
# The regulator catalogue, which sample framework belongs to which regulator, and the demo universities (REG-1).
SEED_REGULATORS = Path(__file__).parent / "seed" / "regulators.json"
OPERATOR = Actor(None, "operator")
# Same file as samples/outcomes/program.json (frontend/tests/unit/outcomes.spec.ts checks they match).
SAMPLE_PROGRAM = Path(__file__).parent / "seed" / "sample-program.json"
# Synthetic KPI library, survey and audit (phase 8).
SAMPLE_QUALITY = Path(__file__).parent / "seed" / "sample-quality.json"
# Synthetic curriculum versions, questions and a rubric for the demo programme (phase 10, ACD-1).
SAMPLE_ACADEMICS = Path(__file__).parent / "seed" / "sample-academics.json"
SAMPLE_GOVERNANCE = Path(__file__).parent / "seed" / "sample-governance.json"


async def _university_id(slug: str) -> uuid.UUID:
    async with system_session() as session:
        university_id: uuid.UUID = (
            await session.execute(text("SELECT id FROM universities WHERE slug = :slug"), {"slug": slug})
        ).scalar_one()
    return university_id


async def _import_template(regulator_code: str, body: FrameworkImport) -> bool:
    try:
        async with system_session() as session:
            regulator = await regulators_service.regulator_by_code(session, regulator_code)
            await regulators_service.import_template(session, OPERATOR, regulator.id, body)
    except ApiError as error:
        if error.code == "framework_version_exists":
            return False
        raise
    return True


async def seed_regulators() -> dict[str, object]:
    """Catalogue, sample framework versions and the demo universities' first allocation (REG-1)."""
    seed = json.loads(await asyncio.to_thread(SEED_REGULATORS.read_text, encoding="utf-8"))
    async with system_session() as session:
        added = await regulators_service.seed_catalogue(
            session, [RegulatorIn.model_validate(item) for item in seed["regulators"]]
        )
    samples = json.loads(await asyncio.to_thread(SAMPLE_FRAMEWORKS.read_text, encoding="utf-8"))
    imported = 0
    for item in samples["frameworks"]:
        imported += await _import_template(seed["sampleFrameworks"][item["code"]], FrameworkImport.model_validate(item))
    allocated = []
    for university in seed["universities"]:
        async with system_session() as session:
            # The plan is set only when the seed creates the university, so console changes survive a restart.
            await session.execute(
                text(
                    "INSERT INTO universities (name, slug, plan) VALUES (:name, :slug, :plan) "
                    "ON CONFLICT (slug) DO NOTHING"
                ),
                {"name": university["name"], "slug": university["slug"], "plan": university["plan"]},
            )
        university_id = await _university_id(university["slug"])
        async with system_session() as session:
            if await regulators_service.first_allocation(
                session, OPERATOR, university_id, university["primary"], university["extras"]
            ):
                allocated.append(university["slug"])
    return {"regulatorsAdded": added, "frameworkVersionsImported": imported, "allocated": allocated}


async def seed_demo() -> None:
    async with system_session() as session:
        # Enterprise: the demo university shows every module (the other demo universities are on smaller plans).
        await session.execute(
            text(
                "INSERT INTO universities (name, slug, plan) VALUES (:name, :slug, 'enterprise') "
                "ON CONFLICT (slug) DO NOTHING"
            ),
            {"name": DEMO_NAME, "slug": DEMO_SLUG},
        )
    regulators = await seed_regulators()
    university_id = await _university_id(DEMO_SLUG)
    program = await asyncio.to_thread(SAMPLE_PROGRAM.read_text, encoding="utf-8")
    programs = await _import_program(university_id, ProgramImport.model_validate_json(program))
    quality = await _seed_quality(university_id)
    academics = await _seed_academics(university_id)
    governance = await _seed_governance(university_id)
    print(
        json.dumps(
            {
                "seeded": DEMO_SLUG,
                "regulators": regulators,
                "programsImported": programs,
                "quality": quality,
                "academics": academics,
                "governance": governance,
            }
        )
    )


async def _seed_governance(university_id: uuid.UUID) -> bool:
    """Adds the sample committees, meetings, policies, decisions and vendors once: skipped when the university has
    any committee. Dates are relative to today, so review and overdue states stay meaningful. The public page is
    left switched off (an administrator turns it on)."""
    sample = json.loads(await asyncio.to_thread(SAMPLE_GOVERNANCE.read_text, encoding="utf-8"))
    now = utcnow()
    today = now.date()
    label = "Sample data"

    def day(offset: int | None) -> date | None:
        return None if offset is None else today + timedelta(days=offset)

    async with system_session() as session:
        found = await session.execute(
            text("SELECT 1 FROM committees WHERE university_id = :u LIMIT 1"), {"u": university_id}
        )
        if found.first():
            return False
        committees: dict[str, Committee] = {}
        for item in sample["committees"]:
            committee = Committee(
                university_id=university_id,
                name=item["name"],
                purpose=item["purpose"],
                cadence=item["cadence"],
                status="active",
                chair_title=item["chairTitle"],
                published=item["published"],
                published_by_label=label if item["published"] else None,
                published_at=now if item["published"] else None,
            )
            session.add(committee)
            await session.flush()
            committees[committee.name] = committee
            for position, member in enumerate(item["members"]):
                session.add(
                    CommitteeMember(
                        university_id=university_id,
                        committee_id=committee.id,
                        name=member["name"],
                        member_role=member["role"],
                        position=position,
                    )
                )
        meetings: dict[str, Meeting] = {}
        for item in sample["meetings"]:
            meeting = Meeting(
                university_id=university_id,
                committee_id=committees[item["committee"]].id,
                held_on=day(item["heldOn"]),
                attendees=item["attendees"],
                minutes=item["minutes"],
                minutes_status="approved" if item["approved"] else "draft",
                created_by_label=label,
                updated_at=now,
                approved_by_label=label if item["approved"] else None,
                approved_at=now if item["approved"] else None,
            )
            session.add(meeting)
            await session.flush()
            meetings[item["committee"]] = meeting
            for action in item["actions"]:
                session.add(
                    MeetingAction(
                        university_id=university_id,
                        meeting_id=meeting.id,
                        description=action["description"],
                        owner_name=action["owner"],
                        due_on=day(action["dueOn"]),
                        status="done" if action["done"] else "todo",
                        done_by_label=label if action["done"] else None,
                        done_at=now if action["done"] else None,
                    )
                )
        for number, item in enumerate(sample["policies"], start=1):
            policy = Policy(
                university_id=university_id,
                code=f"POL-{number:03d}",
                title=item["title"],
                owner_name=item["owner"],
                category=item["category"],
                published=item["published"],
                published_by_label=label if item["published"] else None,
                published_at=now if item["published"] else None,
                created_by_label=label,
            )
            session.add(policy)
            await session.flush()
            session.add(
                PolicyVersion(
                    university_id=university_id,
                    policy_id=policy.id,
                    version=item["version"],
                    summary=item["summary"],
                    review_due=day(item["reviewDue"]),
                    status="approved" if item["approved"] else "draft",
                    drafted_by_label=label,
                    approved_by_label=label if item["approved"] else None,
                    approved_at=now if item["approved"] else None,
                )
            )
        for number, item in enumerate(sample["decisions"], start=1):
            session.add(
                Decision(
                    university_id=university_id,
                    code=f"D-{number:03d}",
                    committee_id=committees[item["committee"]].id,
                    meeting_id=meetings[item["committee"]].id if item["meeting"] else None,
                    decided_on=day(item["decidedOn"]),
                    summary=item["summary"],
                    rationale=item["rationale"],
                    recorded_by_label=label,
                    updated_at=now,
                )
            )
        for item in sample["vendors"]:
            session.add(
                Vendor(
                    university_id=university_id,
                    name=item["name"],
                    service=item["service"],
                    owner_name=item["owner"],
                    risk=item["risk"],
                    due_diligence=item["dueDiligence"],
                    due_diligence_on=day(item["dueDiligenceOn"]),
                    contract_end=day(item["contractEnd"]),
                    next_review=day(item["nextReview"]),
                    notes=item["notes"],
                    updated_at=now,
                )
            )
    return True


async def _seed_academics(university_id: uuid.UUID) -> bool:
    """Adds the sample curriculum, questions and rubric once: skipped when the university has any curriculum."""
    sample = json.loads(await asyncio.to_thread(SAMPLE_ACADEMICS.read_text, encoding="utf-8"))
    now = utcnow()
    label = "Sample data"
    async with system_session() as session:
        found = await session.execute(
            text("SELECT 1 FROM curriculum_versions WHERE university_id = :u LIMIT 1"), {"u": university_id}
        )
        program = await session.scalar(
            select(Program).where(Program.university_id == university_id, Program.code == sample["program"])
        )
        if found.first() or program is None:
            return False
        courses = {c.code: c for c in await session.scalars(select(Course).where(Course.program_id == program.id))}
        clos = {
            (course.code, clo.code): clo
            for course in courses.values()
            for clo in await session.scalars(select(Clo).where(Clo.course_id == course.id))
        }
        for item in sample["curriculum"]:
            version = CurriculumVersion(
                university_id=university_id,
                program_id=program.id,
                version=item["version"],
                effective_from=date.fromisoformat(item["effectiveFrom"]),
                changes=item["changes"],
                status="approved" if item["approved"] else "draft",
                created_by_label=label,
                created_at=now,
                submitted_at=now if item["approved"] else None,
                approved_at=now if item["approved"] else None,
            )
            session.add(version)
            await session.flush()
            for position, name in enumerate(item["steps"]):
                session.add(
                    CurriculumStep(
                        university_id=university_id,
                        version_id=version.id,
                        position=position,
                        name=name,
                        done_by_label=label if item["approved"] else None,
                        done_at=now if item["approved"] else None,
                    )
                )
        for item in sample["questions"]:
            clo = clos[(item["course"], item["clo"])]
            done = item["status"] in ("reviewed", "approved")
            session.add(
                BankQuestion(
                    university_id=university_id,
                    course_id=clo.course_id,
                    clo_id=clo.id,
                    text=item["text"],
                    bloom=item["bloom"],
                    marks=item["marks"],
                    status=item["status"],
                    author_label=label,
                    reviewed_by_label=label if done else None,
                    approved_by_label=label if item["status"] == "approved" else None,
                    created_at=now,
                    updated_at=now,
                )
            )
        for item in sample["rubrics"]:
            course = courses[item["course"]]
            session.add(
                Rubric(
                    university_id=university_id,
                    course_id=course.id,
                    title=item["title"],
                    criteria=[
                        {
                            "name": c["name"],
                            "weight": c["weight"],
                            "cloId": str(clos[(course.code, c["clo"])].id) if c["clo"] else None,
                            "description": c["description"],
                        }
                        for c in item["criteria"]
                    ],
                    updated_by_label=label,
                    updated_at=now,
                )
            )
    return True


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


async def import_framework_file(path: str, regulator: str) -> None:
    content = await asyncio.to_thread(Path(path).read_text, encoding="utf-8")
    body = FrameworkImport.model_validate_json(content)
    imported = await _import_template(regulator, body)
    print(json.dumps({"imported": imported, "regulator": regulator, "code": body.code, "version": body.version}))


async def add_platform_admin(email: str, name: str, reset_code: bool) -> None:
    """A Super Admin. The authenticator key is printed once, to this terminal only: add it to an authenticator app
    (or open the otpauth link on the phone), then keep no other copy."""
    normalized = normalize_email(email)
    if normalized is None:
        raise SystemExit("not a valid email address")
    secret = totp.new_secret()
    try:
        ring = encryption.keyring(get_settings())
    except encryption.EncryptionKeyMissing as error:
        raise SystemExit(f"refused: {error} (deploy/vm/OPERATIONS.md, Encryption key)") from None
    async with system_session() as session:
        existing = (
            await session.execute(text("SELECT id FROM platform_admins WHERE email = :e"), {"e": normalized})
        ).scalar_one_or_none()
        if existing is not None and not reset_code:
            raise SystemExit("already a Super Admin; add --reset-code to issue a new authenticator key")
        admin_id = existing or uuid.uuid4()
        # Encrypted at rest (O-7), bound to the admin's id; the plain key is only ever printed below.
        stored = ring.encrypt(secret, "totp", str(admin_id))
        if existing is not None:
            await session.execute(
                text("UPDATE platform_admins SET totp_secret = :s, last_totp_step = NULL WHERE id = :id"),
                {"s": stored, "id": existing},
            )
        else:
            await session.execute(
                text("INSERT INTO platform_admins (id, email, name, totp_secret) VALUES (:id, :e, :n, :s)"),
                {"id": admin_id, "e": normalized, "n": name.strip(), "s": stored},
            )
    print(json.dumps({"superAdmin": normalized, "codeReset": existing is not None}))
    print(f"Authenticator key (shown once): {secret}", file=sys.stderr)
    print(f"Or open on the phone: {totp.provisioning_uri(secret, normalized)}", file=sys.stderr)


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
        if not isinstance(notifier, SmtpNotifier):
            print("NOTIFIER=outbox: messages go to the outbox file, nothing is emailed")
            return
        # A real connection: TLS with a verified certificate and a login, then quit without sending.
        try:
            notifier.verify()
        except smtplib.SMTPAuthenticationError:
            raise SystemExit("login refused: check SMTP_USER and SMTP_PASSWORD") from None
        except (OSError, smtplib.SMTPException, SmtpConfigError) as error:
            raise SystemExit(f"connection failed: {type(error).__name__}") from None
        print("connection ok: TLS and login succeeded, nothing sent")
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
            {
                "universities": run.universities,
                "documents": run.documents,
                "emails": run.emails,
                "skipped": run.skipped,
                "optedOut": run.opted_out,
            }
        )
    )


async def action_reminders() -> None:
    settings = get_settings()
    run = await send_action_reminders(build_notifier(settings), utcnow().date(), settings.public_url)
    print(
        json.dumps(
            {
                "universities": run.universities,
                "actions": run.documents,
                "emails": run.emails,
                "skipped": run.skipped,
                "optedOut": run.opted_out,
            }
        )
    )


async def purge_sign_ins() -> None:
    """Phase 11, daily: expired sign-in links and sessions, university and Super Admin, a day after they end."""
    async with auth_session() as session:
        counts = await auth_service.purge_expired(session, utcnow())
    print(json.dumps(counts))


async def moodle_sync() -> None:
    """Phase 11, slice 10, nightly: every linked course of every connected Moodle site. Counts and error codes only."""
    from app.services import moodle

    run = await moodle.nightly()
    print(
        json.dumps(
            {
                "universities": run.universities,
                "courses": run.courses,
                "synced": run.synced,
                "locked": run.locked,
                "failed": run.failed,
                "errors": run.errors,
            }
        )
    )


async def access_reminders() -> None:
    settings = get_settings()
    run = await send_access_reminders(
        build_notifier(settings), utcnow(), settings.access_reminder_days, settings.public_url
    )
    print(json.dumps({"universities": run.universities, "emails": run.emails}))


async def sso_secret_reminders() -> None:
    """Counts only. Super Admin addresses come from the sign-in role; the set-ups from a console session."""
    settings = get_settings()
    async with platform_session() as session:
        due = await sso_service.due_secret_reminders(session, utcnow().date())
    if due:
        async with auth_session() as session:
            admins = list(
                (await session.execute(text("SELECT email FROM platform_admins WHERE status = 'active'"))).scalars()
            )
        notifier = build_notifier(settings)
        console = f"{settings.public_url}/platform/universities"
        for reminder in due:
            for email in admins:
                deliver(
                    notifier,
                    emails.sso_secret_expiring(
                        email, reminder.university, reminder.expires_on.isoformat(), reminder.days_left, console
                    ),
                )
    print(json.dumps({"due": len(due)}))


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


def _keyring_or_exit() -> encryption.Keyring:
    try:
        return encryption.keyring(get_settings())
    except encryption.EncryptionKeyMissing as error:
        raise SystemExit(f"refused: {error} (deploy/vm/OPERATIONS.md, Encryption key)") from None


async def secrets_command(command: str, database: str | None) -> None:
    """encrypt-secrets, rotate-encryption-key and check-secrets. Prints counts only, never a value."""
    if database:
        if not database.replace("_", "").isalnum():
            raise SystemExit("not a database name")
        url = get_settings().database_url
        os.environ["DATABASE_URL"] = url.rsplit("/", 1)[0] + "/" + database
        get_settings.cache_clear()
    async with system_session() as session:
        has_plain = (
            await session.execute(text("SELECT count(*) FROM platform_admins WHERE totp_secret NOT LIKE 'enc1:%'"))
        ).scalar_one()
        if command == "encrypt-secrets" and has_plain == 0:
            print(json.dumps({"rewritten": 0}))
            return
        ring = _keyring_or_exit()
        if command == "check-secrets":
            report = await secrets_service.check(session, ring)
            print(json.dumps(report.as_dict()))
            if not report.ok:
                raise SystemExit("FAILED: some secrets do not decrypt with the configured key, or are still plain")
            return
        report = await secrets_service.rotate(session, ring)
        if report.unreadable:
            raise SystemExit(f"refused: {report.unreadable} secrets do not decrypt with the configured keys")
        if command == "rotate-encryption-key":
            await audit.record(
                session,
                "encryptionKeyRotated",
                university_id=None,
                actor_id=None,
                actor_label="operator",
                target_type="encryptionKey",
                target_id=ring.current_id,
                details={"values": report.values, "rewritten": report.rewritten},
            )
    print(json.dumps(report.as_dict()))


# Local walkthrough (phase 11, slice 8): one account per role in each demo university, with scope.
WALKTHROUGH_ROLES: tuple[tuple[str, str, str], ...] = (
    ("admin", Role.UNIVERSITY_ADMIN.value, "University Admin"),
    ("qa", Role.QA_DIRECTOR.value, "QA Director"),
    ("dean", Role.DEAN.value, "Dean"),
    ("coordinator", Role.PROGRAM_COORDINATOR.value, "Programme Coordinator"),
    ("faculty", Role.FACULTY.value, "Faculty"),
    ("reviewer", Role.EXTERNAL_REVIEWER.value, "External Reviewer"),
)
# QA review: a curriculum version needs three approvers who are not its author, one step each. Two more QA
# Directors per university, so the default three-step chain can be approved whoever drafts it.
WALKTHROUGH_APPROVERS: tuple[tuple[str, str, str], ...] = (
    ("qa2", Role.QA_DIRECTOR.value, "QA Director (second approver)"),
    ("qa3", Role.QA_DIRECTOR.value, "QA Director (third approver)"),
)
WALKTHROUGH_COLLEGE = ("COC", "College of Computing (sample)")
WALKTHROUGH_COURSE = "CS101"


def walkthrough_email(key: str, slug: str) -> str:
    return f"{key}@{slug}.example.edu"


async def seed_walkthrough() -> None:
    """Synthetic accounts for testing every role on a workstation. Refused on any real site: the accounts are
    predictable, so they exist only where PUBLIC_URL is localhost."""
    settings = get_settings()
    if not settings.is_local or settings.real_data_allowed:
        raise SystemExit("refused: seed-walkthrough is for a local stack only (PUBLIC_URL on localhost)")
    seed = json.loads(await asyncio.to_thread(SEED_REGULATORS.read_text, encoding="utf-8"))
    program_body = ProgramImport.model_validate_json(
        await asyncio.to_thread(SAMPLE_PROGRAM.read_text, encoding="utf-8")
    )
    today = utcnow().date()
    report: list[dict[str, object]] = []
    for university in seed["universities"]:
        slug = university["slug"]
        university_id = await _university_id(slug)
        await _import_program(university_id, program_body)
        async with system_session() as session:
            params = {"u": university_id, "code": WALKTHROUGH_COLLEGE[0], "name": WALKTHROUGH_COLLEGE[1]}
            await session.execute(
                text(
                    "INSERT INTO colleges (university_id, code, name) "
                    "SELECT :u, CAST(:code AS varchar), CAST(:name AS varchar) WHERE NOT EXISTS "
                    "(SELECT 1 FROM colleges WHERE university_id = :u AND lower(code) = lower(CAST(:code AS varchar)))"
                ),
                params,
            )
            college_id = await session.scalar(
                text("SELECT id FROM colleges WHERE university_id = :u AND lower(code) = lower(:code)"), params
            )
            program_id = await session.scalar(
                text("SELECT id FROM programs WHERE university_id = :u AND code = :code"),
                {"u": university_id, "code": program_body.code},
            )
            await session.execute(
                text("UPDATE programs SET college_id = :c WHERE id = :p AND college_id IS NULL"),
                {"c": college_id, "p": program_id},
            )
            short = university["name"].split(" (")[0]
            accounts = []
            for key, role, label in WALKTHROUGH_ROLES + WALKTHROUGH_APPROVERS:
                email = walkthrough_email(key, slug)
                name = f"Sample {label}, {short}"
                ends = default_reviewer_end(today, settings) if role == Role.EXTERNAL_REVIEWER.value else None
                user_id = (
                    await session.execute(
                        text(
                            "INSERT INTO users (university_id, email, name, role, access_expires_at) "
                            "VALUES (:u, :email, :name, :role, :ends) ON CONFLICT (email) DO NOTHING RETURNING id"
                        ),
                        {"u": university_id, "email": email, "name": name, "role": role, "ends": ends},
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
                user_id = await session.scalar(
                    text("SELECT id FROM users WHERE email = :email AND university_id = :u"),
                    {"email": email, "u": university_id},
                )
                if user_id is None:
                    continue  # the address belongs to another university: leave it alone
                if role == Role.DEAN.value:
                    await session.execute(
                        text("UPDATE users SET college_id = :c WHERE id = :id AND college_id IS NULL"),
                        {"c": college_id, "id": user_id},
                    )
                elif role == Role.PROGRAM_COORDINATOR.value:
                    await session.execute(
                        text(
                            "INSERT INTO user_programs (university_id, user_id, program_id) VALUES (:u, :id, :p) "
                            "ON CONFLICT DO NOTHING"
                        ),
                        {"u": university_id, "id": user_id, "p": program_id},
                    )
                elif role == Role.FACULTY.value:
                    await session.execute(
                        text(
                            "UPDATE courses SET instructor_id = :id, instructor = :name "
                            "WHERE program_id = :p AND code = :code AND instructor_id IS NULL"
                        ),
                        {"id": user_id, "name": name, "p": program_id, "code": WALKTHROUGH_COURSE},
                    )
                accounts.append({"email": email, "role": role})
        report.append({"university": slug, "plan": university["plan"], "accounts": accounts})
    async with system_session() as session:
        token = await session.scalar(
            text(
                "SELECT s.token FROM surveys s JOIN universities u ON u.id = s.university_id "
                "WHERE u.slug = :slug AND s.status = 'open' ORDER BY s.created_at LIMIT 1"
            ),
            {"slug": DEMO_SLUG},
        )
    survey = f"{settings.public_url}/respond/{token}" if token else None
    print(json.dumps({"universities": report, "surveyLink": survey}, indent=2))


async def main() -> None:
    parser = argparse.ArgumentParser(prog="app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("seed-demo")
    commands.add_parser("seed-walkthrough")
    smoke = commands.add_parser("enqueue-smoke")
    smoke.add_argument("count", type=int, nargs="?", default=10)
    user = commands.add_parser("add-user")
    user.add_argument("email")
    user.add_argument("name")
    user.add_argument("role", choices=[role.value for role in Role])
    user.add_argument("--university", default=DEMO_SLUG)
    framework = commands.add_parser("import-framework")
    framework.add_argument("file")
    framework.add_argument("--regulator", required=True)
    platform_admin = commands.add_parser("add-platform-admin")
    platform_admin.add_argument("email")
    platform_admin.add_argument("name")
    platform_admin.add_argument("--reset-code", action="store_true")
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
    commands.add_parser("send-action-reminders")
    commands.add_parser("send-sso-secret-reminders")
    commands.add_parser("purge-sign-ins")
    commands.add_parser("moodle-sync")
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
    commands.add_parser("encrypt-secrets")
    commands.add_parser("rotate-encryption-key")
    check_secrets = commands.add_parser("check-secrets")
    check_secrets.add_argument("--database")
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
        elif args.command == "seed-walkthrough":
            await seed_walkthrough()
        elif args.command == "add-user":
            await add_user(args.email, args.name, args.role, args.university)
        elif args.command == "import-framework":
            await import_framework_file(args.file, args.regulator)
        elif args.command == "add-platform-admin":
            await add_platform_admin(args.email, args.name, args.reset_code)
        elif args.command == "import-program":
            await import_program_file(args.file, args.university)
        elif args.command == "delete-university":
            await delete_university(args.slug, args.confirm)
        elif args.command == "send-expiry-reminders":
            await expiry_reminders(max(1, min(args.days, 90)))
        elif args.command == "send-access-reminders":
            await access_reminders()
        elif args.command == "send-action-reminders":
            await action_reminders()
        elif args.command == "purge-sign-ins":
            await purge_sign_ins()
        elif args.command == "moodle-sync":
            await moodle_sync()
        elif args.command == "send-sso-secret-reminders":
            await sso_secret_reminders()
        elif args.command in ("approve-real-data", "revoke-real-data", "set-access-end", "pilot-status"):
            await pilot_command(args)
        elif args.command in ("encrypt-secrets", "rotate-encryption-key", "check-secrets"):
            await secrets_command(args.command, getattr(args, "database", None))
        else:
            await enqueue_smoke(max(1, min(args.count, 100)))
    finally:
        await dispose_engine()


if __name__ == "__main__":
    asyncio.run(main())
