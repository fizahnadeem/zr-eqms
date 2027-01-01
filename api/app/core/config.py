"""Settings read from the environment. Secrets live only in the root-owned .env on the VM (rule 3.2.2)."""

import ipaddress
from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    # eqms_app: university-scoped business data. Row-level security applies.
    database_url: str = Field(description="SQLAlchemy URL, postgresql+psycopg://user:pass@host/db")
    # eqms_auth: sign-in, sessions and user lookups across universities. Nothing else.
    auth_database_url: str | None = None
    # Shared with the web container. The API refuses any request without it (rule 3.4).
    proxy_secret: SecretStr = Field(min_length=32)
    database_pool_size: int = Field(default=5, ge=1, le=20)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    # Sign-in (AUTH-1). Links work once and expire; sessions have idle and absolute limits.
    public_url: str = "https://eqms.localhost"
    login_link_minutes: int = Field(default=15, ge=5, le=60)
    session_idle_minutes: int = Field(default=60, ge=5)
    session_max_hours: int = Field(default=12, ge=1, le=72)
    # False only for plain-HTTP local runs; the cookie then loses its __Host- prefix.
    session_cookie_secure: bool = True
    rate_limit_window_seconds: int = 900
    rate_limit_per_ip: int = 20
    rate_limit_per_email: int = 5

    # Evidence files (EVD-1): on the VM disk outside the web root, shared read-only with the worker.
    files_root: Path = Path("/data/files")
    # Where universities write to report an issue or ask for a regulator change (REG-1, owner decision).
    support_email: str = "info@zircomium.com"
    max_upload_mb: int = Field(default=20, ge=1, le=100)

    # Email. "outbox" writes JSON lines to a local file (development only); "smtp" sends for real.
    notifier: Literal["outbox", "smtp"] = "outbox"
    outbox_path: Path = Path("/data/outbox/outbox.jsonl")
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_security: Literal["starttls", "ssl"] = "starttls"
    smtp_user: str = ""
    smtp_password: SecretStr = SecretStr("")
    mail_from: str = ""
    # Operator alerts from the monitor (deploy/vm/monitor). Empty: alerts go only to the system journal.
    alert_email: str = ""

    # Days a backup is kept (deploy/vm/backup, BACKUP_RETENTION_DAYS). Erased data leaves every backup this many
    # days after deletion; the promise to users is 7 (EVD-3), so it must stay at 7 or less.
    backup_retention_days: int = Field(default=3, ge=1, le=7)

    # Local testing only: one-click sign-in as any user, with no email (DEV_SIGN_IN=true in deploy/vm/.env).
    dev_sign_in: bool = False
    # The address Caddy publishes its ports on (deploy/vm/docker-compose.yml). 127.0.0.1 answers this computer only;
    # the VM sets 0.0.0.0. DEV_SIGN_IN needs a loopback bind, and the API refuses to start with it on any other.
    caddy_bind_address: str = "127.0.0.1"

    # Time-limited access (phase 9). External reviewers always have an end date: this many days when none is given,
    # and never more than the maximum. Everyone gets a reminder email this many days before their access ends.
    reviewer_access_default_days: int = Field(default=30, ge=1, le=90)
    reviewer_access_max_days: int = Field(default=90, ge=1, le=365)
    access_reminder_days: int = Field(default=7, ge=1, le=30)

    # Secrets encrypted at rest (O-7, AUTH-3): 32 random bytes in base64 (openssl rand -base64 32), in the
    # root-owned .env only. The previous key is set only while rotating (python -m app.cli rotate-encryption-key).
    secret_encryption_key: SecretStr | None = None
    secret_encryption_key_previous: SecretStr | None = None

    # Single sign-on (AUTH-3). SSO sessions keep the idle limit but end sooner: someone removed at the identity
    # provider keeps access for at most this long, unless suspended in EQMS (which ends access at once).
    sso_session_max_hours: int = Field(default=8, ge=1, le=12)
    # Local Dex test stack only (deploy/test/sso): hosts the SSO client may reach on private addresses, and the
    # test CA that signed their certificate. Ignored unless PUBLIC_URL is *.localhost and NOTIFIER=outbox.
    sso_test_hosts: str = ""
    sso_test_ca_file: Path | None = None

    # Moodle connector: the course role short names whose members count as students (marks and activity). Teachers,
    # assistants and managers are never counted. Moodle's default student role is "student".
    moodle_student_roles: str = "student"

    @property
    def moodle_student_role_set(self) -> frozenset[str]:
        return frozenset(r.strip().lower() for r in self.moodle_student_roles.split(",") if r.strip())

    # Legal gate (requirements 1.6, phase 9). False: this installation holds synthetic data only, and no
    # university can be approved for real data. True only on an installation that passed the legal and residency
    # review; the API then refuses to start unless the settings below are those of a real site.
    real_data_allowed: bool = False

    @property
    def is_local(self) -> bool:
        host = urlsplit(self.public_url).hostname or ""
        return host == "localhost" or host.endswith(".localhost")

    @property
    def dev_sign_in_enabled(self) -> bool:
        """Never on a real site: needs the flag, a *.localhost address, the email outbox and Caddy bound to
        the loopback address (security review: the bind, not the caller's address, keeps the LAN out)."""
        return self.dev_sign_in and self.is_local and self.notifier == "outbox" and self.loopback_bind

    @property
    def loopback_bind(self) -> bool:
        try:
            return ipaddress.ip_address(self.caddy_bind_address.strip()).is_loopback
        except ValueError:
            return False

    @property
    def sso_test_hosts_enabled(self) -> frozenset[str]:
        """The Dex test exception (deploy/test/sso): never on a real site, like DEV_SIGN_IN."""
        if not (self.is_local and self.notifier == "outbox"):
            return frozenset()
        return frozenset(host.strip().lower() for host in self.sso_test_hosts.split(",") if host.strip())

    def real_data_problems(self) -> list[str]:
        """Why this installation may not hold real data even though REAL_DATA_ALLOWED is set. Empty: none."""
        if not self.real_data_allowed:
            return []
        checks = {
            "ENVIRONMENT must be production": self.environment == "production",
            "PUBLIC_URL must be an https address that is not localhost": self.public_url.startswith("https://")
            and not self.is_local,
            "NOTIFIER must be smtp": self.notifier == "smtp",
            "DEV_SIGN_IN must be off": not self.dev_sign_in,
            "SESSION_COOKIE_SECURE must be on": self.session_cookie_secure,
            "LOG_LEVEL must not be DEBUG": self.log_level != "DEBUG",
            "SECRET_ENCRYPTION_KEY must be set": bool(
                self.secret_encryption_key and self.secret_encryption_key.get_secret_value()
            ),
            "SSO_TEST_HOSTS must be empty": not self.sso_test_hosts.strip(),
        }
        return [problem for problem, ok in checks.items() if not ok]


@lru_cache
def get_settings() -> Settings:
    return Settings()
