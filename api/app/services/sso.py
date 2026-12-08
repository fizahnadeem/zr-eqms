"""Single sign-on with the university's identity provider (AUTH-3). Owner decisions, 2026-12-08:

* Set up by the Super Admin only, per university, Enterprise plan only. Modes off, optional and required; required
  only after one successful SSO sign-in there.
* Invite-only stays: SSO never creates an account or changes a role. An account is linked to the provider's stable
  id at its first SSO sign-in, and only when the provider says the email is verified; after that it is matched by
  that id alone. An email claim never moves a link to another account.
* Under required, External Reviewers, University Admins and QA Directors keep the emailed link (break-glass);
  everyone else must use SSO. The answer of the link form never changes, so it reveals no role.
* SSO sessions keep the 60-minute idle limit and end after SSO_SESSION_MAX_HOURS (8). Suspension and access expiry
  are checked at the callback and on every request, exactly as for the emailed link.

Sign-in runs as eqms_auth (auth_session()); the console as eqms_app with app.platform on (platform_session()); a
university's read-only view under its own row-level security. The code exchange happens between two short
transactions, so no database connection waits on the network. Audit details hold reason codes and counts only:
never an email, a claim, a token, the client id or the secret.
"""

import base64
import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from app.core import encryption
from app.core.config import Settings
from app.core.errors import ApiError
from app.core.permissions import Role
from app.core.plans import Feature, has_feature
from app.core.principal import Principal
from app.core.security import new_token, same_secret, token_hash
from app.models import SsoConfig, SsoDomain, SsoLogin, University, User, UserStatus
from app.schemas.sso import DiscoveredSso, SsoConfigIn, SsoConfigOut, SsoStateOut
from app.services import audit, oidc
from app.services.actor import Actor
from app.services.auth import IssuedSession, SessionPolicy, eligible, open_session

LOGIN_MINUTES = 10
BREAK_GLASS_ROLES = frozenset({Role.EXTERNAL_REVIEWER, Role.UNIVERSITY_ADMIN, Role.QA_DIRECTOR})
SECRET_WARNING_DAYS = (30, 7)


class SsoRefused(Exception):
    """A refused SSO sign-in. ``reason`` is shown as one of a few messages and audited; it names no person."""

    def __init__(self, reason: str, university_id: uuid.UUID | None = None) -> None:
        super().__init__(reason)
        self.reason = reason
        self.university_id = university_id


def callback_path() -> str:
    return "/api/v1/auth/sso/callback"


def redirect_uri(settings: Settings) -> str:
    return f"{settings.public_url.rstrip('/')}{callback_path()}"


def domain_of(email: str) -> str:
    return email.rsplit("@", 1)[-1]


def _provider(config: SsoConfig) -> oidc.Provider:
    return oidc.Provider(
        kind=config.provider,
        issuer=config.issuer,
        client_id=config.client_id,
        tenant=config.tenant,
        hosted_domain=config.hosted_domain,
        endpoints=oidc.Endpoints.from_json(config.endpoints),
    )


def _active(config: SsoConfig, university: University) -> bool:
    return config.mode != "off" and university.status == "active" and has_feature(university.plan, Feature.SSO)


async def _by_domain(session: AsyncSession, domain: str) -> tuple[SsoConfig, University] | None:
    row = (
        await session.execute(
            select(SsoConfig, University)
            .join(SsoDomain, SsoDomain.university_id == SsoConfig.university_id)
            .join(University, University.id == SsoConfig.university_id)
            .where(SsoDomain.domain == domain)
        )
    ).first()
    return (row[0], row[1]) if row else None


# --- Sign-in (eqms_auth) ---


async def discover(session: AsyncSession, email: str) -> DiscoveredSso | None:
    """By domain only: the same answer for every address of a configured domain, invited or not."""
    found = await _by_domain(session, domain_of(email))
    if found is None or not _active(*found):
        return None
    config, _ = found
    mode = "required" if config.mode == "required" else "optional"
    return DiscoveredSso(mode=mode, start_url=f"/api/v1/auth/sso/start?domain={domain_of(email)}")


async def link_allowed(session: AsyncSession, user: User, university: University) -> bool:
    """Whether the emailed link may be sent: always, except under required SSO for roles without break-glass."""
    if Role(user.role) in BREAK_GLASS_ROLES:
        return True
    config = (
        await session.execute(select(SsoConfig).where(SsoConfig.university_id == university.id))
    ).scalar_one_or_none()
    return config is None or config.mode != "required" or not _active(config, university)


def _challenge(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).decode("ascii").rstrip("=")


@dataclass(frozen=True)
class Started:
    url: str
    browser_token: str


async def start(session: AsyncSession, domain: str, now: datetime, settings: Settings) -> Started:
    found = await _by_domain(session, domain.strip().lower())
    if found is None or not _active(*found):
        raise SsoRefused("unavailable")
    config, university = found
    state, nonce, verifier, browser = new_token(), new_token(), secrets.token_urlsafe(64), new_token()
    session.add(
        SsoLogin(
            state_hash=token_hash(state),
            browser_hash=token_hash(browser),
            nonce_hash=token_hash(nonce),
            verifier=verifier,
            university_id=university.id,
            expires_at=now + timedelta(minutes=LOGIN_MINUTES),
        )
    )
    # Started sign-ins older than a day are no use to anyone.
    await session.execute(delete(SsoLogin).where(SsoLogin.expires_at < now - timedelta(days=1)))
    url = oidc.authorization_url(_provider(config), redirect_uri(settings), state, nonce, _challenge(verifier))
    return Started(url, browser)


@dataclass(frozen=True)
class Redeemed:
    university_id: uuid.UUID
    nonce_hash: str
    verifier: str
    provider: oidc.Provider
    client_secret: str


async def redeem(
    session: AsyncSession, state: str, browser_token: str | None, now: datetime, settings: Settings
) -> Redeemed | SsoRefused:
    """Claims the started sign-in once (atomic), from the browser that started it, and loads the set-up. Once the
    state is claimed, a refusal is returned rather than raised, so the claim commits: a state is spent by any
    attempt, including one from the wrong browser."""
    if not state or len(state) > 200:
        raise SsoRefused("state")
    row = (
        await session.execute(
            update(SsoLogin)
            .where(SsoLogin.state_hash == token_hash(state), SsoLogin.used_at.is_(None), SsoLogin.expires_at > now)
            .values(used_at=now)
            .returning(SsoLogin.browser_hash, SsoLogin.nonce_hash, SsoLogin.verifier, SsoLogin.university_id)
        )
    ).first()
    if row is None:
        raise SsoRefused("state")
    browser_hash, nonce_hash, verifier, university_id = row
    if not browser_token or not same_secret(token_hash(browser_token), browser_hash):
        return SsoRefused("state", university_id)
    found = (
        await session.execute(
            select(SsoConfig, University)
            .join(University, University.id == SsoConfig.university_id)
            .where(SsoConfig.university_id == university_id)
            .options(undefer(SsoConfig.client_secret_enc))  # eqms_auth only: it may read the secret
        )
    ).first()
    if found is None or not _active(found[0], found[1]):
        return SsoRefused("unavailable", university_id)
    config: SsoConfig = found[0]
    try:
        secret = encryption.keyring(settings).decrypt(config.client_secret_enc or "", "sso", str(university_id))
    except (encryption.EncryptionKeyMissing, encryption.SecretUnreadable):
        return SsoRefused("configuration", university_id)
    return Redeemed(university_id, nonce_hash, verifier, _provider(config), secret)


async def sign_in(
    session: AsyncSession,
    redeemed: Redeemed,
    claims: dict[str, Any],
    now: datetime,
    policy: SessionPolicy,
) -> IssuedSession:
    """Matches the account (linked id first; else a verified email of an invited account, which links it) and opens
    a session. Every refusal is audited with its reason only."""
    kind = redeemed.provider.kind
    subject = oidc.subject_of(claims, kind)
    university = await session.get(University, redeemed.university_id)
    if university is None:
        raise SsoRefused("unavailable")
    user = (
        await session.execute(select(User).where(User.university_id == university.id, User.sso_subject == subject))
    ).scalar_one_or_none()
    linked_now = False
    if user is not None:
        claimed = oidc.claimed_email(claims)
        if claimed is not None and claimed != user.email:
            # The provider now sends another address for this person: the link decides, never the email.
            await _audit_mismatch(session, university.id, "linked_subject")
    else:
        email = oidc.verified_email(claims, kind)
        if email is None:
            raise SsoRefused("unverified", university.id)
        domains = set(
            (await session.execute(select(SsoDomain.domain).where(SsoDomain.university_id == university.id))).scalars()
        )
        if domain_of(email) not in domains:
            raise SsoRefused("domain", university.id)
        user = (
            await session.execute(select(User).where(User.university_id == university.id, User.email == email))
        ).scalar_one_or_none()
        if user is None:
            raise SsoRefused("no_invitation", university.id)
        if user.sso_subject is not None:
            # Another provider account carries this address, but the account is linked to someone else's id
            # (audited with the refusal, which outlives this rolled-back transaction).
            raise SsoRefused("linked_elsewhere", university.id)
        linked_now = True
    if not eligible(user, university, now):
        raise SsoRefused("not_allowed", university.id)
    if linked_now:
        user.sso_subject = subject
    if user.status == UserStatus.INVITED:
        user.status = UserStatus.ACTIVE
    user.last_login_at = now
    await session.execute(update(SsoConfig).where(SsoConfig.university_id == university.id).values(last_success_at=now))
    issued = await open_session(session, user, university, now, policy, method="sso")
    await audit.record(
        session,
        "signedIn",
        university_id=university.id,
        actor_id=user.id,
        actor_label=user.name,
        target_type="user",
        target_id=str(user.id),
        details={"method": "sso", "linked": linked_now},
    )
    return issued


async def _audit_mismatch(session: AsyncSession, university_id: uuid.UUID, case: str) -> None:
    await audit.record(
        session,
        "ssoEmailMismatch",
        university_id=university_id,
        actor_id=None,
        actor_label="identity provider",
        target_type="university",
        target_id=str(university_id),
        details={"case": case},
    )


async def audit_refusal(session: AsyncSession, refused: SsoRefused) -> None:
    if refused.university_id is None:
        return
    if refused.reason == "linked_elsewhere":
        await _audit_mismatch(session, refused.university_id, "linked_elsewhere")
    await audit.record(
        session,
        "ssoSignInRefused",
        university_id=refused.university_id,
        actor_id=None,
        actor_label="identity provider",
        target_type="university",
        target_id=str(refused.university_id),
        details={"reason": refused.reason},
    )


# --- The console (Super Admin, platform_session) ---


def _expiring(config: SsoConfig, today: date) -> bool:
    return config.secret_expires_on is not None and config.secret_expires_on <= today + timedelta(
        days=SECRET_WARNING_DAYS[0]
    )


async def _domains(session: AsyncSession, university_id: uuid.UUID) -> list[str]:
    result = await session.execute(
        select(SsoDomain.domain).where(SsoDomain.university_id == university_id).order_by(SsoDomain.domain)
    )
    return list(result.scalars())


async def _config(session: AsyncSession, university_id: uuid.UUID) -> SsoConfig | None:
    return (
        await session.execute(select(SsoConfig).where(SsoConfig.university_id == university_id))
    ).scalar_one_or_none()


async def config_out(
    session: AsyncSession, university: University, settings: Settings, today: date
) -> SsoConfigOut | None:
    config = await _config(session, university.id)
    if config is None:
        return None
    return SsoConfigOut(
        provider=config.provider,
        tenant=config.tenant,
        hosted_domain=config.hosted_domain,
        issuer=config.issuer,
        client_id=config.client_id,
        secret_set=config.secret_set_at is not None,
        secret_set_at=config.secret_set_at,
        secret_expires_on=config.secret_expires_on,
        secret_expiring=_expiring(config, today),
        domains=await _domains(session, university.id),
        endpoint_hosts=sorted(oidc.Endpoints.from_json(config.endpoints).hosts),
        redirect_uri=redirect_uri(settings),
        mode=config.mode,
        last_success_at=config.last_success_at,
        plan_allows=has_feature(university.plan, Feature.SSO),
        updated_by=config.updated_by_label,
        updated_at=config.updated_at,
    )


def checked_issuer(body: SsoConfigIn) -> str:
    try:
        return oidc.issuer_for(body.provider, body.tenant, body.issuer)
    except oidc.ConfigInvalid as invalid:
        raise ApiError(422, invalid.code) from None


async def save(
    session: AsyncSession,
    university: University,
    body: SsoConfigIn,
    issuer: str,
    endpoints: oidc.Endpoints,
    actor: Actor,
    now: datetime,
    settings: Settings,
) -> None:
    """Creates or replaces the set-up. The mode is kept; a new secret is encrypted and bound to the university."""
    if body.provider == "google" and not body.hosted_domain:
        raise ApiError(422, "sso_hosted_domain_required")
    taken = (
        await session.execute(
            select(SsoDomain.domain).where(SsoDomain.domain.in_(body.domains), SsoDomain.university_id != university.id)
        )
    ).first()
    if taken is not None:
        raise ApiError(409, "sso_domain_taken")
    config = await _config(session, university.id)
    secret = body.client_secret.get_secret_value().strip() if body.client_secret else ""
    if config is None and not secret:
        raise ApiError(422, "sso_secret_required")
    sealed: str | None = None
    if secret:
        try:
            sealed = encryption.keyring(settings).encrypt(secret, "sso", str(university.id))
        except encryption.EncryptionKeyMissing:
            raise ApiError(503, "encryption_key_missing") from None
    fields: dict[str, Any] = {
        "provider": body.provider,
        "tenant": body.tenant.strip().lower() if body.provider == "entra" and body.tenant else None,
        "hosted_domain": body.hosted_domain if body.provider == "google" else None,
        "issuer": issuer,
        "client_id": body.client_id,
        "secret_expires_on": body.secret_expires_on,
        "endpoints": endpoints.as_json(),
        "updated_by_label": actor.label,
        "updated_at": now,
    }
    if sealed is not None:
        fields.update(client_secret_enc=sealed, secret_set_at=now, secret_reminded_days=None)
    if config is None:
        session.add(SsoConfig(university_id=university.id, mode="off", **fields))
    else:
        # Core update: eqms_app may write the secret column but never read it.
        await session.execute(update(SsoConfig).where(SsoConfig.id == config.id).values(**fields))
    await session.execute(delete(SsoDomain).where(SsoDomain.university_id == university.id))
    session.add_all(SsoDomain(domain=domain, university_id=university.id) for domain in body.domains)
    await session.flush()
    await audit.record(
        session,
        "ssoConfigured",
        university_id=university.id,
        actor_id=actor.id,
        actor_label=actor.label,
        target_type="university",
        target_id=university.slug,
        details={"provider": body.provider, "domains": len(body.domains), "created": config is None},
    )
    if sealed is not None:
        await audit.record(
            session,
            "ssoSecretChanged",
            university_id=university.id,
            actor_id=actor.id,
            actor_label=actor.label,
            target_type="university",
            target_id=university.slug,
            details={"expiresOn": body.secret_expires_on.isoformat() if body.secret_expires_on else None},
        )


async def set_mode(session: AsyncSession, university: University, mode: str, actor: Actor) -> None:
    config = await _config(session, university.id)
    if config is None:
        raise ApiError(404, "sso_not_configured")
    if mode != "off" and not has_feature(university.plan, Feature.SSO):
        raise ApiError(402, "plan_required")
    if mode == "required" and config.last_success_at is None:
        raise ApiError(409, "sso_not_proven")
    if mode == config.mode:
        return
    before = config.mode
    config.mode = mode
    await audit.record(
        session,
        "ssoModeChanged",
        university_id=university.id,
        actor_id=actor.id,
        actor_label=actor.label,
        target_type="university",
        target_id=university.slug,
        details={"from": before, "to": mode},
    )


async def remove(session: AsyncSession, university: University, actor: Actor) -> None:
    config = await _config(session, university.id)
    if config is None:
        raise ApiError(404, "sso_not_configured")
    await session.execute(delete(SsoDomain).where(SsoDomain.university_id == university.id))
    await session.execute(delete(SsoConfig).where(SsoConfig.id == config.id))
    await audit.record(
        session,
        "ssoRemoved",
        university_id=university.id,
        actor_id=actor.id,
        actor_label=actor.label,
        target_type="university",
        target_id=university.slug,
    )


# --- The university's administrators (tenant_session) ---


async def state(session: AsyncSession, university_id: uuid.UUID, settings: Settings) -> SsoStateOut:
    config = await _config(session, university_id)
    if config is None:
        return SsoStateOut(configured=False, support_email=settings.support_email)
    return SsoStateOut(
        configured=True,
        provider=config.provider,
        mode=config.mode,
        domains=await _domains(session, university_id),
        last_success_at=config.last_success_at,
        support_email=settings.support_email,
    )


async def clear_link(session: AsyncSession, actor: Principal, user_id: uuid.UUID) -> User:
    """Forgets a person's provider id, so their next SSO sign-in links again by verified email. Changes nothing
    else: not the mode, not any role, not their sessions."""
    user = await session.get(User, user_id)
    if user is None or user.university_id != actor.university_id:
        raise ApiError(404, "not_found")
    if user.sso_subject is None:
        raise ApiError(409, "sso_not_linked")
    user.sso_subject = None
    await audit.record(
        session,
        "ssoLinkCleared",
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type="user",
        target_id=str(user.id),
    )
    return user


# --- Client secret expiry (daily reminders timer, app.cli send-sso-secret-reminders) ---


@dataclass(frozen=True)
class SecretReminder:
    university: str
    expires_on: date
    days_left: int


async def due_secret_reminders(session: AsyncSession, today: date) -> list[SecretReminder]:
    """Set-ups whose client secret ends within 30 or 7 days and have not had that reminder; marks them."""
    due: list[SecretReminder] = []
    rows = await session.execute(
        select(SsoConfig, University)
        .join(University, University.id == SsoConfig.university_id)
        .where(SsoConfig.secret_expires_on.is_not(None))
    )
    for config, university in rows:
        if config.secret_expires_on is None:
            continue
        days_left = (config.secret_expires_on - today).days
        threshold = next((days for days in sorted(SECRET_WARNING_DAYS) if days_left <= days), None)
        if threshold is None or (config.secret_reminded_days is not None and config.secret_reminded_days <= threshold):
            continue
        config.secret_reminded_days = threshold
        due.append(SecretReminder(university.name, config.secret_expires_on, days_left))
    return due
